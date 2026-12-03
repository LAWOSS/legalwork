/**
 * Trvalé poverenie v `Office/okf.config` sa od koord. #115 nepoužíva.
 *
 * Súbor vie zapísať aj agent (v YOLO bez karty), takže poverenie nie je
 * schválenie advokáta. Zápis do L1/L3 nekryje a `validate` to povie nahlas.
 * Schválenie odovzdáva len hostiteľ v procese (`writeRecord(…, { approval })`).
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCli, writeRecord } from "../src/cli.ts";
import { serializeRecord, parseRecord } from "../src/record.ts";
import type { Approval } from "../src/write.ts";
import {
  newRecord, planWrite, applyRecordWrite,
  MEMORY_DIR, OFFICE_DIR, CONFIG_FILE, LeakBlockedError, ApprovalRequiredError,
} from "../src/index.ts";
import type { OkfRecord } from "../src/record.ts";

const PLATNE = [
  "standing_authorization: JUDr. Vojtěch Říha, Ph.D.",
  "granted_at: 2026-09-02",
  "expires_at: 2026-12-31",
  "scope: [L1, L3]",
  "reason: agentné vedenie spisov v rozsahu odsúhlasenom na porade 2. 9. 2026",
].join("\n") + "\n";

/** Kancelária → klient → spis. Poverenie žije v kancelárii, zápis v spise. */
function kancelaria(config?: string): { root: string; spis: string } {
  const root = mkdtempSync(join(tmpdir(), "okf-poverenie-"));
  const spis = join(root, "Novák Jan", "3 - Soudni", "2026-09 vec");
  mkdirSync(join(spis, MEMORY_DIR), { recursive: true });
  mkdirSync(join(root, "Novák Jan", MEMORY_DIR), { recursive: true });
  writeFileSync(join(root, "Novák Jan", "klient.md"), "---\ntype: klient\n---\n");
  mkdirSync(join(root, OFFICE_DIR, MEMORY_DIR), { recursive: true });
  if (config !== undefined) writeFileSync(join(root, OFFICE_DIR, CONFIG_FILE), config);
  writeFileSync(join(spis, "_STATUS.md"), "# Status\n");
  return { root, spis };
}

function poucenie(over: Partial<OkfRecord> = {}): OkfRecord {
  return {
    ...newRecord({
      id: "L-001", type: "lesson", jurisdiction: "cz",
      title: "Príslušnosť overovať pred podaním", description: "poučenie do praxe",
      created: "2026-09-02", updated: "2026-09-02", truth: "Overiť sídlo pred podaním.",
      timeline: [{ date: "2026-09-02", text: "vzniklo z veci" }],
    }),
    ...over,
  };
}

function navrh(dir: string, r: OkfRecord): string {
  const path = join(dir, "navrh.md");
  writeFileSync(path, serializeRecord(r));
  return path;
}

const pocet = (dir: string) =>
  readdirSync(join(dir, MEMORY_DIR)).filter((f) => f.endsWith(".md")).length;

const HOST: Approval = { by: "JUDr. Vojtěch Říha, Ph.D.", at: "2026-12-01T10:00:00.000Z" };

// --- poverenie zápis nekryje ---------------------------------------------

test("bez konfigu CLI zapis do L1 odmietne", () => {
  const { spis } = kancelaria();
  const r = runCli(["write", spis, "--file", navrh(spis, poucenie()), "--reason", "x", "--apply"]);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /schválenie advokáta/);
  assert.equal(pocet(spis), 0);
});

test("#115: platne poverenie v okf.config zapis do L1 nepusti", () => {
  const { root, spis } = kancelaria(PLATNE);
  const r = runCli(["write", spis, "--file", navrh(spis, poucenie()), "--reason", "poučenie z veci", "--apply"]);
  assert.equal(r.code, 1, r.out);
  assert.doesNotMatch(r.out, /schválil/);
  assert.equal(pocet(join(root, OFFICE_DIR)), 0);
  assert.equal(pocet(spis), 0);
});

test("#115: dry-run pri poverení nehovorí, ze zapis kryje", () => {
  const { spis } = kancelaria(PLATNE);
  const r = runCli(["write", spis, "--file", navrh(spis, poucenie()), "--reason", "x"]);
  assert.equal(r.code, 0, r.out);
  assert.doesNotMatch(r.out, /trvalé poverenie/);
  assert.match(r.out, /Ukáž návrh advokátovi/);
  assert.equal(pocet(spis), 0, "náhľad nesmie nič zapísať");
});

test("#115: kniznica bez schvalenia L1 nezapise ani pri platnom poverení", () => {
  const { root, spis } = kancelaria(PLATNE);
  assert.throws(() => applyRecordWrite(join(root, OFFICE_DIR), planWrite(undefined, poucenie(), "x"), undefined), ApprovalRequiredError);
  assert.equal(pocet(spis), 0);
});

// --- schválenie hostiteľa v procese ------------------------------------------

test("hostitel so schvalenim zapise L1 do kancelarie a audit nesie jeho meno", () => {
  const { root, spis } = kancelaria();
  const r = writeRecord(spis, serializeRecord(poucenie()), { reason: "poučenie z veci Novák", apply: true, approval: HOST });
  assert.equal(r.code, 0, r.out);
  const office = join(root, OFFICE_DIR);
  assert.equal(pocet(office), 1);
  const subor = readdirSync(join(office, MEMORY_DIR)).find((f) => f.startsWith("L-001"));
  assert.ok(subor);
  const audit = parseRecord(readFileSync(join(office, MEMORY_DIR, subor), "utf8")).timeline.at(-1);
  assert.ok(audit);
  assert.match(audit.text, /schválil JUDr\. Vojtěch Říha, Ph\.D\./);
  assert.match(audit.text, /poučenie z veci Novák/);
});

test("mazanie bez schvalenia neprejde", () => {
  const { root, spis } = kancelaria();
  const office = join(root, OFFICE_DIR);
  const p = poucenie();
  assert.equal(writeRecord(spis, serializeRecord(p), { reason: "založenie", apply: true, approval: HOST }).code, 0);
  assert.equal(pocet(office), 1);
  const zapisany = readStoreRecord(office);
  assert.throws(() => applyRecordWrite(office, planWrite(zapisany, undefined, "duplicita"), undefined), ApprovalRequiredError);
  assert.equal(pocet(office), 1, "záznam nesmie zmiznúť");
});

// --- čo ani schválenie NESMIE vypnúť -----------------------------------------

test("schvalenie neotvara cestu klientskym udajom do L3", () => {
  const { spis } = kancelaria();
  const subjekt = newRecord({
    id: "S-001", type: "subject", jurisdiction: "cz",
    title: "Gh Real Estate s.r.o.", description: "protistrana",
    created: "2026-09-02", updated: "2026-09-02", truth: "t",
    timeline: [{ date: "2026-09-02", text: "overené" }],
    registry_id: "29139643",
  });
  writeFileSync(join(spis, MEMORY_DIR, "S-001-x.md"), serializeRecord(subjekt));

  const pramen = newRecord({
    id: "A-001", type: "authority", jurisdiction: "cz",
    title: "Právna veta", description: "prameň",
    created: "2026-09-02", updated: "2026-09-02",
    truth: "Vec spoločnosti s IČO 29139643.",
    timeline: [{ date: "2026-09-02", text: "z" }],
  });
  assert.throws(
    () => applyRecordWrite(spis, planWrite(undefined, pramen, "veta"), HOST),
    LeakBlockedError,
    "schválenie pokrýva zápis, nie únik údajov",
  );
});

test("schvalenie neoslabuje atomicitu Pravdy a Historie", () => {
  const { spis } = kancelaria();
  const p = poucenie();
  assert.equal(writeRecord(spis, serializeRecord(p), { reason: "založenie", apply: true, approval: HOST }).code, 0);

  const bezStopy = { ...p, truth: "Úplne inak." };
  const token = /Revision L-001: ([a-f0-9]{64})/.exec(runCli(["read", spis]).out)?.[1];
  assert.ok(token);
  const r = writeRecord(spis, serializeRecord(bezStopy), { reason: "obrat", apply: true, approval: HOST, expectedRevision: token });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /Historie|História/);
});

// --- validate povie, že poverenie neplatí ------------------------------------

test("#115: validate ohlasi, ze poverenie sa nepouziva", () => {
  const { spis } = kancelaria(PLATNE);
  const r = runCli(["validate", spis]);
  assert.match(r.out, /STANDING_AUTH_DISABLED/);
  assert.equal(r.code, 0, "je to varovanie, nie chyba");
});

test("bez poverenia validate nic nehlasi", () => {
  const { spis } = kancelaria();
  assert.doesNotMatch(runCli(["validate", spis]).out, /STANDING_AUTH/);
});

function readStoreRecord(office: string): OkfRecord {
  const subor = readdirSync(join(office, MEMORY_DIR)).find((f) => f.startsWith("L-001"));
  assert.ok(subor);
  return parseRecord(readFileSync(join(office, MEMORY_DIR, subor), "utf8"));
}
