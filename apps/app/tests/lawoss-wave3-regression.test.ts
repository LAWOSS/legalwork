import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const source = (rel: string) => readFileSync(join(import.meta.dir, "..", rel), "utf8");

describe("Wave 3 P3 UI polish guards", () => {
  test("SpisPage waits for pending connection and scope before rendering NotFound", () => {
    const src = source("src/lawoss/domains/spis/spis-page.tsx");
    expect(src).toContain("const { scope, pending } = useOkfScope(connection, active);");
    expect(src).toContain('(!error && connection === null) || pending || (query.isPending && query.fetchStatus === "fetching")');
  });

  test("RecommendedBundlesPanel preserves manual checkbox toggles when defaultsKey updates asynchronously", () => {
    const src = source("src/lawoss/domains/marketplace/bundles-panel.tsx");
    expect(src).toContain("const touchedRef = useRef(false);");
    expect(src).toContain("if (!touchedRef.current)");
    expect(src).toContain("touchedRef.current = true;");
  });
});
