import { afterEach, describe, expect, test } from "bun:test";
import { MARKETPLACE_CATALOG, MARKETPLACE_SNAPSHOT } from "../src/lawoss/domains/marketplace/catalog";
import { catalogUpdateState } from "../src/lawoss/domains/marketplace/installed-plugin";
import { alphaReportStore, closeAlphaReport, openAlphaReport } from "../src/lawoss/alpha-report/store";
import type { ImportedPlugin } from "../src/app/lib/extension-imports";

let detach: (() => void) | null = null;
afterEach(() => {
  closeAlphaReport(async () => undefined);
  detach?.();
  detach = null;
});

function importedPlugin(name: string, version: string): ImportedPlugin {
  return {
    id: name,
    name,
    pluginId: name,
    version,
    origin: "claude-plugin",
    source: { owner: "Omni-Legal-Products", repo: "lawoss-marketplace", ref: MARKETPLACE_SNAPSHOT.ref, dir: `plugins/${name}` },
    path: `/tmp/${name}`,
    components: { skills: [], commands: [], agents: [], hooks: [], mcp: [] },
    lawossProvenance: {
      source: { owner: "Omni-Legal-Products", repo: "lawoss-marketplace", ref: MARKETPLACE_SNAPSHOT.ref, dir: `plugins/${name}` },
      version,
    },
  } as unknown as ImportedPlugin;
}

describe("Wave 2 UI regressions", () => {
  test("catalogUpdateState uses semver ordering and never marks a newer local install as outdated", () => {
    const entry = { ...MARKETPLACE_CATALOG.find((item) => item.id === "orsr")!, version: "1.2.3" };
    expect(catalogUpdateState(entry, importedPlugin("orsr", "1.2.4"))).toBe("current");
    expect(catalogUpdateState(entry, importedPlugin("orsr", "1.2.3"))).toBe("current");
    expect(catalogUpdateState(entry, importedPlugin("orsr", "1.2.2"))).toBe("newer");
  });

  test("openAlphaReport discards session and clears opening lock if host unmounts mid-prepare", async () => {
    const discarded: number[] = [];
    let resolvePrepare!: (value: { id: number; screenshot: null; server: string }) => void;
    let webCount = 0;

    detach = alphaReportStore.attachHost();
    const pending = openAlphaReport({
      desktop: true,
      prepare: () => new Promise((resolve) => { resolvePrepare = resolve; }),
      openWeb: async () => { webCount += 1; },
      discard: async (id) => { discarded.push(id); },
    });

    detach();
    detach = null;
    resolvePrepare({ id: 77, screenshot: null, server: "lawoss.app" });

    expect(await pending).toBe("web");
    expect(webCount).toBe(1);
    expect(discarded).toEqual([77]);
    expect(alphaReportStore.snapshot()).toBeNull();

    // Opening again later does not remain stuck in "busy".
    detach = alphaReportStore.attachHost();
    expect(await openAlphaReport({
      desktop: true,
      prepare: async () => ({ id: 78, screenshot: null, server: "lawoss.app" }),
      openWeb: async () => undefined,
      discard: async (id) => { discarded.push(id); },
    })).toBe("window");
  });
});
