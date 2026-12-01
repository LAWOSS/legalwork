/**
 * LAWOSS: hromadný import vybraných balíkov z jedného marketplace (plán RIHA Legal, časť B1).
 *
 * Zdroj sa načíta raz (jeden snapshot GitHubu namiesto stiahnutia pre každý balík). Každý balík potom
 * prejde tými istými krokmi ako jednotlivý náhľad a inštalácia: kontrola konektorov, požiadavky,
 * potvrdenie čiastočného importu, kontrola zmeny pred zápisom. Balík s rovnakým odtlačkom sa preskočí,
 * zlyhanie jedného balíka nezastaví ostatné.
 */
import type { PluginImportBulkRequest, PluginImportBulkResult } from "@legalwork/types/plugin-import";
import { z } from "zod";
import { ApiError } from "../errors.js";
import { parsePluginImportRequest, withPluginImportLock, type PluginImportPlan } from "../plugin-imports.js";
import { assertImportable, preparePluginImport, reviewedPluginImport } from "../plugin-import-checks.js";
import type { McpProbeOptions } from "../mcp-probe.js";

const MAX_ROOTS = 200;
const bulkSchema = z.object({ items: z.array(z.object({ root: z.string().max(4096), digest: z.string().min(1).max(128) })).min(1).max(MAX_ROOTS) });

export function parsePluginImportBulkRequest(value: unknown): PluginImportBulkRequest {
  const parsed = bulkSchema.safeParse(value);
  if (!parsed.success) throw new ApiError(400, "invalid_plugin_import", `Choose between 1 and ${MAX_ROOTS} packages to import.`);
  const request = parsePluginImportRequest(value);
  if (request.root !== undefined || request.digest !== undefined || request.validationId !== undefined) throw new ApiError(400, "invalid_plugin_import", "A bulk import selects packages by their roots only.");
  const items = [...new Map(parsed.data.items.map(item => [item.root, item])).values()];
  return { ...request, items };
}

type ImportTarget = Parameters<typeof preparePluginImport>[1];
export type BulkImportSteps = {
  target: (plan: PluginImportPlan) => Promise<ImportTarget>;
  install: (plan: PluginImportPlan) => Promise<void>;
  probe?: McpProbeOptions;
};

export async function installPluginImportsInOrder(plans: readonly PluginImportPlan[], items: PluginImportBulkRequest["items"], acknowledgePartial: boolean, steps: BulkImportSteps): Promise<PluginImportBulkResult[]> {
  const results: PluginImportBulkResult[] = [];
  for (const { root, digest } of items) {
    const plan = plans.find(item => item.preview.root === root);
    if (!plan) results.push({ root, name: root, status: "blocked", code: "plugin_root_missing", message: "This package is no longer listed in the source. Review the source again." });
    else if (plan.preview.digest !== digest) results.push({ root, name: plan.preview.displayName || plan.preview.name, status: "blocked", code: "plugin_preview_changed", message: "The package changed after you reviewed it. Review the source again before importing." });
    else results.push(await importOne(plan, acknowledgePartial, steps));
  }
  return results;
}

async function importOne(plan: PluginImportPlan, acknowledgePartial: boolean, steps: BulkImportSteps): Promise<PluginImportBulkResult> {
  const item = { root: plan.preview.root, name: plan.preview.displayName || plan.preview.name };
  try {
    const target = await steps.target(plan);
    if (sameInstallation(plan, target.installed?.provenance)) return { ...item, status: "skipped" };
    const prepared = await preparePluginImport(plan, target, steps.probe);
    const blocked = importBlock(prepared, acknowledgePartial);
    if (blocked) return { ...item, status: "blocked", ...blocked };
    await withPluginImportLock(async () => {
      const checked = reviewedPluginImport(plan, await steps.target(plan), prepared.preview.validationId);
      assertImportable(checked, acknowledgePartial);
      await steps.install(checked);
    });
    return { ...item, status: "installed" };
  } catch (error) {
    return { ...item, status: "failed", code: error instanceof ApiError ? error.code : "plugin_import_failed", message: error instanceof Error ? error.message : "The package could not be imported." };
  }
}

type Provenance = PluginImportPlan["preview"]["provenance"];
const conversion = (provenance: Provenance) => JSON.stringify([provenance?.asWorkflow ?? false, provenance?.convertPluginSkills ?? false, provenance?.workflowSkillPaths ?? null]);
function sameInstallation(plan: PluginImportPlan, installed: Provenance): boolean {
  return installed?.digest === plan.preview.digest && conversion(installed) === conversion(plan.preview.provenance);
}

function importBlock(plan: PluginImportPlan, acknowledgePartial: boolean): { code: string; message: string } | null {
  try { assertImportable(plan, acknowledgePartial); return null; }
  catch (error) { if (error instanceof ApiError) return { code: error.code, message: error.message }; throw error; }
}
