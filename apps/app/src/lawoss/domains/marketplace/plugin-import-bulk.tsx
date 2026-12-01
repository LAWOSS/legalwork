/**
 * LAWOSS: výber a hromadný import balíkov z jedného marketplace v natívnom dialógu importu (PATCHES.md).
 * Nič sa neinštaluje pred potvrdením; súhrn sa ukáže pred importom aj po ňom.
 */
import { useId, useReducer } from "react";
import { Loader2 } from "lucide-react";
import type { PluginImportBulkResult, PluginImportPreview } from "@legalwork/types/plugin-import";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { t } from "@/i18n";
import { pluginImportName } from "@/react-app/domains/settings/pages/plugin-import-presentation";

type Phase = { kind: "select" } | { kind: "confirm"; error?: string } | { kind: "running" } | { kind: "done"; results: PluginImportBulkResult[] };
export type BulkState = { chosen: readonly string[]; acknowledged: boolean; phase: Phase };
export type BulkAction =
  | { type: "toggle"; root: string; checked: boolean }
  | { type: "toggle_all"; roots: readonly string[] }
  | { type: "confirm" }
  | { type: "back" }
  | { type: "acknowledge"; checked: boolean }
  | { type: "start" }
  | { type: "finish"; results: PluginImportBulkResult[] }
  | { type: "fail"; error: string }
  | { type: "reset" };

export const initialBulkState: BulkState = { chosen: [], acknowledged: false, phase: { kind: "select" } };

export function bulkReducer(state: BulkState, action: BulkAction): BulkState {
  switch (action.type) {
    case "toggle": return { ...state, chosen: action.checked ? [...new Set([...state.chosen, action.root])] : state.chosen.filter(root => root !== action.root) };
    case "toggle_all": return { ...state, chosen: action.roots.every(root => state.chosen.includes(root)) ? [] : [...action.roots] };
    case "confirm": return state.chosen.length ? { ...state, acknowledged: false, phase: { kind: "confirm" } } : state;
    case "back": return { ...state, phase: { kind: "select" } };
    case "acknowledge": return { ...state, acknowledged: action.checked };
    case "start": return state.phase.kind === "confirm" ? { ...state, phase: { kind: "running" } } : state;
    case "finish": return { ...state, phase: { kind: "done", results: action.results } };
    case "fail": return { ...state, phase: { kind: "confirm", error: action.error } };
    case "reset": return initialBulkState;
  }
}

const STATUS_LABELS = {
  installed: "lawoss.integrations.bulk_status_installed",
  skipped: "lawoss.integrations.bulk_status_skipped",
  blocked: "lawoss.integrations.bulk_status_blocked",
  failed: "lawoss.integrations.bulk_status_failed",
} satisfies Record<PluginImportBulkResult["status"], string>;

const hasConnector = (preview: PluginImportPreview) => Boolean(preview.connectors?.length) || preview.components.some(item => item.type === "mcp");

/** The dialog owns the state so a single-package review, which replaces the list with a spinner, keeps the selection. */
export const usePluginImportBulk = () => useReducer(bulkReducer, initialBulkState);

type BulkProps = {
  state: BulkState;
  dispatch: (action: BulkAction) => void;
  previews: readonly PluginImportPreview[];
  selectedRoot: string;
  disabled?: boolean;
  onReview: (root: string) => void;
  onInstall: (roots: string[], acknowledgePartial: boolean) => Promise<PluginImportBulkResult[]>;
  onDone: (results: PluginImportBulkResult[]) => void;
};

export function PluginImportBulk(props: BulkProps) {
  const { state, dispatch } = props;
  const start = async () => {
    const picked = props.previews.filter(item => state.chosen.includes(item.root));
    dispatch({ type: "start" });
    try { dispatch({ type: "finish", results: await props.onInstall(picked.map(item => item.root), picked.some(item => item.readiness === "partial") && state.acknowledged) }); }
    catch (cause) { dispatch({ type: "fail", error: cause instanceof Error ? cause.message : t("extensions.import_failed") }); }
  };
  return <PluginImportBulkView {...props} onStart={() => void start()} />;
}

export function PluginImportBulkView(props: Omit<BulkProps, "onInstall"> & { onStart: () => void }) {
  const id = useId();
  const { state, dispatch } = props;
  const phase = state.phase;
  const picked = props.previews.filter(item => state.chosen.includes(item.root));
  const partial = picked.filter(item => item.readiness === "partial");
  const allChosen = props.previews.length > 0 && props.previews.every(item => state.chosen.includes(item.root));

  if (phase.kind === "running") return <div className="flex min-h-40 flex-col items-center justify-center gap-3 text-center" role="status" aria-live="polite">
    <Loader2 className="size-6 animate-spin text-muted-foreground motion-reduce:animate-none" />
    <p className="font-medium">{t("lawoss.integrations.bulk_running", { count: picked.length })}</p>
    <p className="max-w-xs text-sm text-muted-foreground">{t("lawoss.integrations.bulk_running_detail")}</p>
  </div>;

  if (phase.kind === "done") {
    const count = (status: PluginImportBulkResult["status"]) => phase.results.filter(item => item.status === status).length;
    const connectors = phase.results.some(item => item.status === "installed" && picked.some(preview => preview.root === item.root && hasConnector(preview)));
    return <section className="space-y-3" aria-labelledby={`${id}-done`}>
      <h3 id={`${id}-done`} className="font-medium">{t("lawoss.integrations.bulk_done_title")}</h3>
      <p role="status" className="text-sm text-muted-foreground">{t("lawoss.integrations.bulk_summary", { installed: count("installed"), skipped: count("skipped"), blocked: count("blocked"), failed: count("failed") })}</p>
      <ul className="max-h-72 divide-y divide-border overflow-y-auto rounded-xl border border-border">
        {phase.results.map(item => <li key={item.root} className="space-y-0.5 px-4 py-2 text-sm">
          <div className="flex items-center justify-between gap-3"><span className="min-w-0 break-words">{pluginImportName(item)}</span><span className="shrink-0 text-xs text-muted-foreground">{t(STATUS_LABELS[item.status])}</span></div>
          {item.message && (item.status === "blocked" || item.status === "failed") ? <p className="text-xs leading-relaxed text-muted-foreground">{item.message}</p> : null}
        </li>)}
      </ul>
      {connectors ? <p className="text-sm text-muted-foreground">{t("lawoss.integrations.bulk_sign_in")}</p> : null}
      <div className="flex justify-end"><Button onClick={() => props.onDone(phase.results)}>{t("lawoss.integrations.bulk_done")}</Button></div>
    </section>;
  }

  if (phase.kind === "confirm") return <section className="space-y-3" aria-labelledby={`${id}-confirm`}>
    <h3 id={`${id}-confirm`} className="font-medium">{t("lawoss.integrations.bulk_confirm_title", { count: picked.length })}</h3>
    <p className="text-sm leading-relaxed text-muted-foreground">{t("lawoss.integrations.bulk_confirm_detail")}</p>
    <ul className="max-h-48 space-y-1 overflow-y-auto rounded-xl border border-border px-4 py-2 text-sm">{picked.map(item => <li key={item.root} className="break-words">{pluginImportName(item)}</li>)}</ul>
    {partial.length ? <div className="space-y-2 rounded-xl border border-border p-3 text-sm">
      <p className="text-muted-foreground">{t("lawoss.integrations.bulk_partial", { names: partial.map(item => pluginImportName(item)).join(", ") })}</p>
      <label className="flex items-start gap-2"><Checkbox checked={state.acknowledged} onCheckedChange={checked => dispatch({ type: "acknowledge", checked: checked === true })} className="mt-0.5" />{t("lawoss.integrations.bulk_accept_partial")}</label>
    </div> : null}
    {picked.some(hasConnector) ? <p className="text-sm text-muted-foreground">{t("lawoss.integrations.bulk_sign_in")}</p> : null}
    {phase.error ? <div role="alert" className="rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2 text-sm text-destructive">{phase.error}</div> : null}
    <div className="flex justify-between gap-2">
      <Button variant="ghost" onClick={() => dispatch({ type: "back" })}>{t("common.back")}</Button>
      <Button disabled={partial.length > 0 && !state.acknowledged} onClick={props.onStart}>{t("lawoss.integrations.bulk_confirm")}</Button>
    </div>
  </section>;

  return <section className="space-y-2" aria-labelledby={`${id}-list`}>
    <div className="flex items-center justify-between gap-2">
      <h3 id={`${id}-list`} className="text-sm text-muted-foreground">{t("lawoss.integrations.bulk_list")}</h3>
      <Button variant="ghost" size="xs" disabled={props.disabled} onClick={() => dispatch({ type: "toggle_all", roots: props.previews.map(item => item.root) })}>{t(allChosen ? "lawoss.integrations.bulk_clear" : "lawoss.integrations.bulk_select_all")}</Button>
    </div>
    <ul className="max-h-64 overflow-y-auto rounded-xl border border-border px-2 py-1">
      {props.previews.map(item => <li key={item.root} className="flex items-center gap-2 rounded-lg px-2 py-1">
        <Checkbox aria-label={pluginImportName(item)} checked={state.chosen.includes(item.root)} disabled={props.disabled} onCheckedChange={checked => dispatch({ type: "toggle", root: item.root, checked: checked === true })} />
        <Button variant={props.selectedRoot === item.root ? "secondary" : "ghost"} size="sm" className="h-auto min-w-0 flex-1 justify-start whitespace-normal break-words py-1.5 text-start font-normal" aria-pressed={props.selectedRoot === item.root} aria-label={t("lawoss.integrations.bulk_review", { name: pluginImportName(item) })} disabled={props.disabled} onClick={() => props.onReview(item.root)}>{pluginImportName(item)}</Button>
      </li>)}
    </ul>
    <div className="flex justify-end">
      <Button size="sm" disabled={props.disabled || picked.length === 0} onClick={() => dispatch({ type: "confirm" })}>{t("lawoss.integrations.bulk_import", { count: picked.length })}</Button>
    </div>
  </section>;
}
