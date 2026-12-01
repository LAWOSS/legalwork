/**
 * Testovací hostiteľ: `okf-memory write` so schválením odovzdaným v procese.
 *
 * Od koord. #115 CLI schválenie z argumentov ani z `okf.config` neprijme. Testy,
 * ktoré cez zápis do L1/L3 overujú iné brány (prameň, únik, smerovanie do
 * kancelárie, append-only), zapisujú preto ako hostiteľ: rovnaký `writeRecord`,
 * schválenie len tam, kde ho zápis naozaj vyžaduje. Nie je to súčasť CLI.
 */
import { readFileSync } from "node:fs";
import { runCli, writeRecord, type CliResult } from "../src/cli.ts";
import { decodeText } from "../src/text-decode.ts";
import type { Approval } from "../src/write.ts";

export const TEST_APPROVER = "JUDr. Vojtěch Říha, Ph.D.";

function flag(argv: readonly string[], name: string): string | undefined {
  const i = argv.indexOf(name);
  return i === -1 ? undefined : argv[i + 1];
}

/** Ako `runCli`, ale `write` ide cez hostiteľa so schválením `by` (predvolene `TEST_APPROVER`). */
export function runAsHost(argv: readonly string[], by: string = TEST_APPROVER): CliResult {
  const [cmd, dir] = argv;
  if (cmd !== "write" || dir === undefined) return runCli(argv);
  const file = flag(argv, "--file");
  const reason = flag(argv, "--reason");
  if (!file || !reason) return runCli(argv);
  const text = decodeText(readFileSync(file));
  const expectedRevision = flag(argv, "--if-revision");
  const apply = argv.includes("--apply");
  const nahlad = writeRecord(dir, text, { reason, expectedRevision, apply: false });
  const approval: Approval | undefined = nahlad.plan?.diff.requiresApproval
    ? { by, at: new Date().toISOString() }
    : undefined;
  const { code, out } = writeRecord(dir, text, { reason, expectedRevision, apply, approval });
  return { code, out };
}
