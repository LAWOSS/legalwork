// LAWOSS: hromadný import balíkov z jedného marketplace (výber, potvrdenie, súhrn).
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { PluginImportBulkResult, PluginImportPreview } from "@legalwork/types/plugin-import";
import { bulkReducer, initialBulkState, PluginImportBulkView, type BulkAction, type BulkState } from "../src/lawoss/domains/marketplace/plugin-import-bulk";

const preview = (root: string, name: string, extra: Partial<PluginImportPreview> = {}): PluginImportPreview => ({
  id: root, name, version: "1.0.0", description: null, format: "claude", root, digest: root, fileCount: 1, bytes: 1, warnings: [], components: [{ type: "skill", name, installedName: `${name}-skill` }], ...extra,
});
const previews = [
  preview("plugins/zdroje-slv", "zdroje-slv", { components: [{ type: "mcp", name: "slv", installedName: "zdroje-slv-mcp" }] }),
  preview("plugins/spory", "spory"),
  preview("plugins/hooks", "hooks", { readiness: "partial" }),
];
const view = (state: BulkState) => renderToStaticMarkup(<PluginImportBulkView previews={previews} selectedRoot="plugins/spory" state={state} dispatch={() => undefined} onReview={() => undefined} onStart={() => undefined} onDone={() => undefined} />);
const run = (...actions: BulkAction[]) => actions.reduce(bulkReducer, initialBulkState);

test("the marketplace list has a checkbox per package and nothing can be imported before a selection", () => {
  const html = view(initialBulkState);
  expect(html.match(/role="checkbox"/g)).toHaveLength(3);
  expect(html).toContain("Select all");
  expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Import selected \(0\)<\/button>/);
  expect(run({ type: "confirm" }).phase.kind).toBe("select");
});

test("select all toggles every package and the import button counts them", () => {
  const all = run({ type: "toggle_all", roots: previews.map(item => item.root) });
  expect(all.chosen).toHaveLength(3);
  expect(view(all)).toContain("Import selected (3)");
  expect(view(all)).toContain("Clear selection");
  expect(bulkReducer(all, { type: "toggle_all", roots: previews.map(item => item.root) }).chosen).toHaveLength(0);
  expect(run({ type: "toggle", root: "plugins/spory", checked: true }, { type: "toggle", root: "plugins/spory", checked: true }).chosen).toEqual(["plugins/spory"]);
});

test("the confirmation lists the selection and requires acknowledging partial packages before anything installs", () => {
  const confirm = run({ type: "toggle_all", roots: previews.map(item => item.root) }, { type: "confirm" });
  const html = view(confirm);
  expect(html).toContain("Import selected packages (3)");
  expect(html).toContain("Hooks");
  expect(html).toContain("sign in");
  expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Import<\/button>/);
  expect(view(bulkReducer(confirm, { type: "acknowledge", checked: true }))).not.toMatch(/<button[^>]*disabled=""[^>]*>Import<\/button>/);
  expect(bulkReducer(initialBulkState, { type: "start" }).phase.kind).toBe("select");
});

test("the result summary counts each outcome and keeps the reason of a package that was not imported", () => {
  const results: PluginImportBulkResult[] = [
    { root: "plugins/zdroje-slv", name: "zdroje-slv", status: "installed" },
    { root: "plugins/spory", name: "spory", status: "skipped" },
    { root: "plugins/hooks", name: "hooks", status: "blocked", code: "partial_import_confirmation", message: "Review the omitted behavior." },
  ];
  const done = run({ type: "toggle_all", roots: previews.map(item => item.root) }, { type: "confirm" }, { type: "start" }, { type: "finish", results });
  const html = view(done);
  expect(html).toContain("Imported: 1 · Already installed: 1 · Not imported: 1 · Failed: 0");
  expect(html).toContain("Review the omitted behavior.");
  expect(html).toContain("New connectors stay off until you sign in");
  expect(bulkReducer(run({ type: "toggle", root: "plugins/spory", checked: true }, { type: "confirm" }, { type: "start" }), { type: "fail", error: "Denied" }).phase).toEqual({ kind: "confirm", error: "Denied" });
});
