import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCli } from "../src/cli.ts";
import { newRecord } from "../src/index.ts";
import { serializeRecord } from "../src/record.ts";
import { documentLanguageFromCard, jurisdictionFromClientCard, readStore, syncProjections } from "../src/store.ts";

/** Karta zo starších buildov: bez jurisdikcie aj jazyka. */
const LEGACY_MATTER = `---\ntype: spis\nregistration_id: "abc123"\ntitle: "M001 Spor"\nsource: "M001 Spor/zmluva.pdf"\n---\n`;
const SK_CLIENT = `---\ntype: klient\ntitle: "SYN Tatran"\ncountry: "SK"\nlanguage: sk\n---\n`;

function client(card: string): string {
  const root = mkdtempSync(join(tmpdir(), "okf-client-fallback-"));
  const clientDir = join(root, "Klienti", "C001");
  mkdirSync(clientDir, { recursive: true });
  writeFileSync(join(clientDir, "client.md"), card);
  return clientDir;
}

function matter(clientDir: string, card = LEGACY_MATTER, ...path: string[]): string {
  const dir = join(clientDir, ...(path.length > 0 ? path : ["Spisy", "spis-m001"]));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "matter.md"), card);
  return dir;
}

test("a legacy case card without jurisdiction and language takes both from the client card", () => {
  const dir = matter(client(SK_CLIENT));
  assert.equal(readStore(dir).jurisdiction, "sk");
  assert.equal(documentLanguageFromCard(dir), "sk");
  const read = runCli(["read", dir]);
  assert.match(read.out, /Jurisdikcia: sk/);
  assert.doesNotMatch(read.out, /Jurisdikcia: cz/);
});

test("init, _STATUS.md and the memory index of a legacy SK case render in Slovak", () => {
  const dir = matter(client(SK_CLIENT));
  const init = runCli(["init", dir, "--apply"]);
  assert.equal(init.code, 0, init.out);
  assert.match(init.out, /jurisdikcia sk, zdroj: karta klienta/);
  const record = newRecord({ id: "D-001", type: "decision", jurisdiction: "sk",
    title: "Rozhodnutie", description: "Popis", created: "2026-09-22", updated: "2026-09-22",
    truth: "Obsah.", timeline: [{ date: "2026-09-22", kind: "decision", text: "Udalosť" }], deadlines: ["2026-10-01"] });
  writeFileSync(join(dir, "memory/D-001.md"), serializeRecord(record));
  syncProjections(dir);
  assert.match(readFileSync(join(dir, "_STATUS.md"), "utf8"), /## Lehoty/);
  assert.match(readFileSync(join(dir, "memory/index.md"), "utf8"), /Register pamäte/);
});

test("a named case folder directly under the client also falls back to the client card", () => {
  const dir = matter(client(SK_CLIENT), LEGACY_MATTER, "M001 Spor");
  assert.equal(readStore(dir).jurisdiction, "sk");
  assert.equal(documentLanguageFromCard(dir), "sk");
});

test("explicit values on the case card stay authoritative over the client card", () => {
  const dir = matter(client(SK_CLIENT), `---\ntype: spis\njurisdiction: cz\nlanguage: cs\n---\n`);
  assert.equal(readStore(dir).jurisdiction, "cz");
  assert.equal(documentLanguageFromCard(dir), "cs");
});

test("the client field jurisdiction wins over country; other countries are not a jurisdiction", () => {
  assert.equal(jurisdictionFromClientCard(matter(client(`---\ntype: klient\njurisdiction: cz\ncountry: "SK"\n---\n`))), "cz");
  assert.equal(jurisdictionFromClientCard(matter(client(`---\ntype: klient\ncountry: "cz"\n---\n`))), "cz");
  const foreign = matter(client(`---\ntype: klient\ncountry: "AT"\n---\n`));
  assert.equal(jurisdictionFromClientCard(foreign), undefined);
  assert.equal(readStore(foreign).jurisdiction, "cz");
  assert.equal(documentLanguageFromCard(foreign), undefined);
});

test("the client card is looked for only a bounded number of levels above the case", () => {
  const dir = matter(client(SK_CLIENT), LEGACY_MATTER, "a", "b", "c", "d");
  assert.equal(jurisdictionFromClientCard(dir), undefined);
  assert.equal(documentLanguageFromCard(dir), undefined);
});

test("a client card that is a symbolic link is not read", { skip: process.platform === "win32" }, () => {
  const outside = mkdtempSync(join(tmpdir(), "okf-client-outside-"));
  writeFileSync(join(outside, "client.md"), SK_CLIENT);
  const root = mkdtempSync(join(tmpdir(), "okf-client-link-"));
  const clientDir = join(root, "C001");
  mkdirSync(clientDir);
  symlinkSync(join(outside, "client.md"), join(clientDir, "client.md"));
  const dir = matter(clientDir);
  assert.throws(() => jurisdictionFromClientCard(dir), /Symbolický odkaz/);
  const store = readStore(dir);
  assert.equal(store.jurisdiction, "cz");
  assert.ok(store.problems.some((problem) => /Symbolický odkaz/.test(problem.message)));
});
