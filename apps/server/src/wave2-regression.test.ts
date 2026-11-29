import { afterEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { GLOBAL_AI_GUIDANCE_ID, readAiBoundaries, writeAiBoundaries } from "./lawoss/ai-boundaries.js";
import { syntheticHostConfig } from "./lawoss/test-support/host-config.js";
import { writeRuntimeOpencodeConfig } from "./runtime-opencode-config-store.js";
import { openSqlite } from "./runtime-db.js";
import { createDiagnosticRedactor } from "./support-diagnostics.js";

const tempDirs: string[] = [];
afterEach(async () => {
  for (const dir of tempDirs.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
});

test("openSqlite configures busy_timeout = 5000 and WAL mode for file databases", async () => {
  const dir = await mkdtemp(join(tmpdir(), "lawoss-wave2-sqlite-"));
  tempDirs.push(dir);
  const db = await openSqlite(join(dir, "runtime.sqlite"));
  try {
    expect(db.get("PRAGMA busy_timeout")).toEqual({ timeout: 5000 });
    expect(db.get("PRAGMA journal_mode")).toEqual({ journal_mode: "wal" });
  } finally {
    db.close();
  }
});

test("writeAiBoundaries rejects disabling invalid persisted rows until repaired or re-enabled", async () => {
  const { root, config } = await syntheticHostConfig();
  tempDirs.push(root);
  await writeRuntimeOpencodeConfig(config, GLOBAL_AI_GUIDANCE_ID, (current) => ({
    ...current,
    aiBoundaries: { enforced: "broken" as unknown as boolean },
  }));
  expect(await readAiBoundaries(config)).toEqual({ enforced: true, locked: false, source: "invalid" });
  await expect(writeAiBoundaries(config, false)).rejects.toMatchObject({
    status: 409,
    code: "ai_boundaries_invalid",
  });
  expect(await writeAiBoundaries(config, true)).toEqual({ enforced: true, locked: false, source: "user" });
});

test("createDiagnosticRedactor redacts non-suffix secret keys while preserving token counters", () => {
  const redactor = createDiagnosticRedactor();
  const output = redactor.clean({
    passwordHash: "secret-hash-12345",
    secretHeader: "top-secret-header",
    tokens_input: 420,
    tokens_output: 99,
  }) as Record<string, unknown>;
  expect(output.passwordHash).toBe("<redacted>");
  expect(output.secretHeader).toBe("<redacted>");
  expect(output.tokens_input).toBe(420);
  expect(output.tokens_output).toBe(99);
});
