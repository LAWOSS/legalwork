/**
 * LAWOSS: čo o nainštalovanom plugine zapísal server (`apps/server/src/lawoss/plugin-provenance.ts`):
 * repozitár, pripnutý SHA a verzia z `plugin.json`. Staršie inštalácie pôvod nemajú.
 * Porovnanie s katalógom je bez siete; pripravuje budúce aktualizácie z vydaní marketplace.
 */
import type { ImportedPlugin } from "../../../app/lib/extension-imports";
import type { MarketplaceEntry } from "./catalog";

export type InstalledProvenance = { repository: string; ref: string; version: string | null };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

export function installedProvenance(plugin: ImportedPlugin): InstalledProvenance | null {
  // `lawossProvenance` od upstream v0.2.11 (upstream `provenance` je iný tvar); staršie záznamy `provenance`.
  const current: unknown = Reflect.get(plugin, "lawossProvenance");
  const raw: unknown = isRecord(current) ? current : Reflect.get(plugin, "provenance");
  if (!isRecord(raw) || !isRecord(raw.source)) return null;
  const { owner, repo, ref } = raw.source;
  if (typeof owner !== "string" || typeof repo !== "string" || typeof ref !== "string") return null;
  return { repository: `${owner}/${repo}`, ref, version: typeof raw.version === "string" ? raw.version : null };
}

type ParsedSemver = {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
};

function parseSemver(version: string): ParsedSemver | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+.*)?$/.exec(version.trim());
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split(".") : [],
  };
}

function compareSemver(a: ParsedSemver, b: ParsedSemver): number {
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  if (a.patch !== b.patch) return a.patch - b.patch;
  if (!a.prerelease.length && !b.prerelease.length) return 0;
  if (!a.prerelease.length) return 1;
  if (!b.prerelease.length) return -1;
  const max = Math.max(a.prerelease.length, b.prerelease.length);
  for (let i = 0; i < max; i += 1) {
    const left = a.prerelease[i];
    const right = b.prerelease[i];
    if (left === undefined) return -1;
    if (right === undefined) return 1;
    const leftNum = /^\d+$/.test(left) ? Number(left) : null;
    const rightNum = /^\d+$/.test(right) ? Number(right) : null;
    if (leftNum !== null && rightNum !== null && leftNum !== rightNum) return leftNum - rightNum;
    if (leftNum !== null && rightNum === null) return -1;
    if (leftNum === null && rightNum !== null) return 1;
    if (left !== right) return left < right ? -1 : 1;
  }
  return 0;
}

/** `newer`: katalóg má prísne vyššiu verziu než nainštalovaná; `unknown`: bez zapísaného pôvodu alebo neporovnateľný formát. */
export function catalogUpdateState(entry: MarketplaceEntry, plugin: ImportedPlugin): "current" | "newer" | "unknown" {
  const installed = installedProvenance(plugin);
  if (!installed?.version || !entry.version) return "unknown";
  const parsedInstalled = parseSemver(installed.version);
  const parsedEntry = parseSemver(entry.version);
  if (parsedInstalled && parsedEntry) {
    return compareSemver(parsedEntry, parsedInstalled) > 0 ? "newer" : "current";
  }
  return installed.version === entry.version ? "current" : "unknown";
}
