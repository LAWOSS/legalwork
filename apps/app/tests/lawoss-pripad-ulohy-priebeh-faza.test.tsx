// Stránka prípadu po živej skúške 30. 11. 2026: úlohy bez termínu v „Lehoty a úlohy“, os priebehu s udalosťami
// prípadu namiesto evidenčných poznámok a zápis fázy a ďalšieho kroku do ručnej časti `_STATUS.md`.
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import type { ReactElement } from "react";
import { LiteMatterView, type LiteCockpit } from "../src/lawoss/lite/pages/matter-page";
import { addDays, today } from "../src/lawoss/okf/read-model";
import { buildTimeline, deadlinesEmpty, matterAxis, matterRows, matterStage } from "../src/lawoss/lite/matter-dashboard-model";
import { caseStatusLanguage, newStatusFile, readStageValues, saveCaseStage, setManualUpdated, setStageLines, validStageValue, writeMatterStatus } from "../src/lawoss/lite/matter-status";
import type { MatterOverview } from "../../../lawoss/okf/read";
import type { CockpitEvent } from "../../../lawoss/okf/cockpit";
import { buildMatterViews, type MatterViews } from "../../../lawoss/okf/views";
import { readManualStatus } from "../../../lawoss/okf-pamat/src/manual-status.ts";
import { statusSkeleton, RenderConflictError } from "../../../lawoss/okf-pamat/src/render.ts";
import { newRecord } from "../../../lawoss/okf-pamat/src/index.ts";

const NOW = today();
const html = (node: ReactElement) => renderToStaticMarkup(<MemoryRouter>{node}</MemoryRouter>);
const base: MatterOverview = { path: "K/A", title: "Úhrada dodávok", deadlines: [], openTasks: [], counts: { records: 1, evidence: 0, subjects: 0 } };
const views = (deadlinesRecorded: boolean): MatterViews => ({ families: [], reasons: [], override: false, areas: [], strip: [], base: { family: "base", sections: [] }, blocks: [], conflicts: [], deadlinesRecorded });

/** Čo by z obsahu `_STATUS.md` ukázala dlaždica „Kde prípad stojí“ (rovnaká cesta ako appka). */
const stageOf = (content: string) => matterStage(buildMatterViews({ path: "K/A", records: [], manualStatus: readManualStatus(content, [], NOW) }, NOW), "fresh");

describe("lehoty a úlohy: úlohy bez termínu", () => {
  const task = (id: string, due?: string) => ({ id, title: `Úloha ${id}`, overdue: false, file: `K/A/memory/${id}.md`, ...(due ? { due } : {}) });

  test("otvorené úlohy bez termínu sú v zozname za datovanými, neplatný dátum ostáva navrchu", () => {
    const cockpit = { deadlines: { confirmed: [], candidates: [] }, tasks: [task("U1"), task("D1", addDays(NOW, 3)), task("U2"), { ...task("X", "31. 2."), invalid: true as const }] };
    const { rows, more } = matterRows(cockpit, [], NOW, 5);
    expect(rows.map((r) => r.kind === "task" ? r.task.id : "")).toEqual(["X", "D1", "U1", "U2"]);
    expect(more).toBe(0);
    expect(rows.find((r) => r.kind === "task" && r.task.id === "U1")).toMatchObject({ undated: true, daysLeft: null, tone: "neutral" });
    expect(rows.find((r) => r.kind === "task" && r.task.id === "X")).not.toHaveProperty("undated");
  });

  test("tri úlohy bez termínu (skúška 30. 11.): riadky s „no date“, žiadne „neevidované“", () => {
    const cockpit: LiteCockpit = { deadlines: { confirmed: [], candidates: [] }, tasks: [task("T1"), task("T2"), task("T3")], attention: [], facts: [], parties: [], events: [] };
    const out = html(<LiteMatterView matter={{ ...base, openTasks: cockpit.tasks.map(({ id, title }) => ({ id, title })) }} cockpit={cockpit} views={views(false)} busy={null} error={null} onAction={() => {}} />);
    const terms = out.match(/data-lawoss-matter-terms[^]*?<\/section>/)?.[0] ?? "";
    expect(terms.match(/data-undated=""/g)).toHaveLength(3);
    expect(terms).toContain("Úloha T1");
    expect(terms).toContain("no date");
    expect(terms).not.toContain("data-lawoss-deadlines");
  });

  test("„neevidované“ len bez lehôt aj bez úloh; úloha mimo okna dá „žiadne v 14 dňoch“", () => {
    expect(deadlinesEmpty("fresh", views(false))).toBe("unrecorded");
    expect(deadlinesEmpty("fresh", views(false), true)).toBe("empty");
    expect(deadlinesEmpty("failed", views(false), true)).toBe("not_loaded");
    const cockpit: LiteCockpit = { deadlines: { confirmed: [], candidates: [] }, tasks: [task("F", addDays(NOW, 40))], attention: [], facts: [], parties: [], events: [] };
    const out = html(<LiteMatterView matter={base} cockpit={cockpit} views={views(false)} busy={null} error={null} onAction={() => {}} />);
    const terms = out.match(/data-lawoss-matter-terms[^]*?<\/section>/)?.[0] ?? "";
    expect(terms).not.toContain('data-lawoss-deadlines="unrecorded"');
    expect(terms).toContain("No recorded deadlines in the next 14 days.");
  });
});

describe("os priebehu: udalosti prípadu pred evidenčnými poznámkami", () => {
  const ev = (days: number, text: string, kind?: string): CockpitEvent => ({ date: addDays(NOW, days), text, recordId: "M", file: "f", ...(kind ? { kind } : {}) });

  test("dnešné poznámky bez druhu neprevalcujú doručenie a objednávku; celý priebeh ostáva úplný", () => {
    const events = [
      ev(0, "Zaradené ako pracovný návrh 1"), ev(0, "Zaradené ako pracovný návrh 2"), ev(0, "Zaradené ako pracovný návrh 3"),
      ev(0, "Zaradené ako pracovný návrh 4"), ev(0, "Zaradené ako pracovný návrh 5"),
      ev(-640, "Objednávka", "request"), ev(-624, "Doručenie faktúry", "delivery"),
    ];
    const timeline = buildTimeline(events, [], NOW);
    const { entries, hidden } = matterAxis(timeline, events.length);
    const texts = entries.map((e) => (e.kind === "today" ? "DNES" : e.text));
    expect(texts.slice(0, 2)).toEqual(["Objednávka", "Doručenie faktúry"]);
    expect(texts).toHaveLength(5);
    expect(texts[4]).toBe("DNES");
    // Voľné miesta doplní najnovšia poznámka bez druhu; ostatné sú v „Celý priebeh“.
    expect(texts.slice(2, 4).every((t) => t.startsWith("Zaradené"))).toBe(true);
    expect(hidden).toBe(3);
    expect(timeline.filter((e) => e.kind === "event")).toHaveLength(7);
  });

  test("viac udalostí so známym druhom ako miest: najnovšie, chronologicky; neznámy druh je poznámka", () => {
    const events = [ev(-50, "Pojednávanie", "hearing"), ev(-40, "Rozhodnutie", "decision"), ev(-30, "Podanie", "filing"), ev(-20, "Hovor", "call"), ev(-10, "E-mail", "email"), ev(-1, "Čudné", "nezmysel"), ev(0, "Poznámka")];
    const { entries } = matterAxis(buildTimeline(events, [], NOW), events.length);
    expect(entries.map((e) => (e.kind === "today" ? "DNES" : e.text))).toEqual(["Rozhodnutie", "Podanie", "Hovor", "E-mail", "DNES"]);
  });
});

describe("kde prípad stojí: zápis do _STATUS.md", () => {
  test("dlaždica ponúkne úpravu (ceruzka) len so zápisom a čerstvým čítaním; zobrazenie ostáva bez vnorených blokov", () => {
    const cockpit: LiteCockpit = { deadlines: { confirmed: [], candidates: [] }, tasks: [], attention: [], facts: [], parties: [], events: [] };
    const tile = (out: string) => out.match(/data-lawoss-tile="stage"[^]*?<\/div>/)?.[0] ?? "";
    const save = async () => {};
    const editable = html(<LiteMatterView matter={base} cockpit={cockpit} views={views(true)} busy={null} error={null} onAction={() => {}} onSaveStage={save} />);
    expect(tile(editable)).toContain('data-lawoss-stage-edit=""');
    expect(tile(editable)).toContain('aria-label="Edit phase and next step"');
    expect(tile(editable)).toContain("phase not recorded");
    expect(tile(html(<LiteMatterView matter={base} cockpit={cockpit} views={views(true)} busy={null} error={null} onAction={() => {}} />))).not.toContain("data-lawoss-stage-edit");
    expect(tile(html(<LiteMatterView matter={base} cockpit={cockpit} views={views(true)} readState="failed" busy={null} error={null} onAction={() => {}} onSaveStage={save} />))).not.toContain("data-lawoss-stage-edit");
  });

  const values = { phase: "Čakáme na vyjadrenie žalovaného", nextStep: "Pripraviť repliku do 15. 12." };

  test("kostra novej veci: prepíšu sa len dva riadky, bloky s markermi ostanú, appka ich prečíta", () => {
    const skeleton = statusSkeleton("sk");
    const next = setStageLines(skeleton, values, "sk");
    expect(next).toContain(`> **Fáza:** ${values.phase}\n> **Ďalší krok:** ${values.nextStep}\n`);
    expect(next.replace(`> **Fáza:** ${values.phase}\n> **Ďalší krok:** ${values.nextStep}\n`, "> **Fáza:**\n> **Ďalší krok:**\n")).toBe(skeleton);
    expect(stageOf(next)).toMatchObject({ phase: values.phase, nextStep: values.nextStep });
    expect(readStageValues(next)).toEqual(values);
  });

  test("BOM, CRLF, česká šablóna s placeholderom a predpona riadku sa zachovajú; nič sa nezdvojí", () => {
    const content = "\uFEFF---\r\ntype: status\r\nmanual_updated: \"2026-11-01\"\r\n---\r\n\r\n# Status věci\r\n\r\n>  **Fáze:** _(jedna věta)_\r\n> **Další krok:** Podat odpor\r\n\r\n## Lhůty\r\n<!-- okf:render:deadlines:start -->\r\n> **Fáze:** v bloku\r\n<!-- okf:render:deadlines:end -->\r\nPoznámka bez konce řádku";
    const next = setStageLines(content, { phase: "Odpor podán", nextStep: "" }, "sk");
    expect(next).toBe(content.replace(">  **Fáze:** _(jedna věta)_\r\n> **Další krok:** Podat odpor\r\n", ">  **Fáze:** Odpor podán\r\n> **Další krok:**\r\n"));
    expect(readStageValues(next)).toEqual({ phase: "Odpor podán", nextStep: "" });
    expect(stageOf(next).phase).toBe("Odpor podán");
  });

  test("chýbajúci riadok pribudne vedľa druhého v jeho jazyku; bez oboch pod nadpis ručnej časti, nie do blokov", () => {
    const onlyNext = "# Status věci\n\n>**Další krok:** Zavolat klientovi\n\n## Lhůty\n<!-- okf:render:deadlines:start -->\nx\n<!-- okf:render:deadlines:end -->\n";
    expect(setStageLines(onlyNext, values, "sk")).toBe(onlyNext.replace(">**Další krok:** Zavolat klientovi\n", `>**Fáze:** ${values.phase}\n>**Další krok:** ${values.nextStep}\n`));
    const none = "---\ntype: status\n---\n\n# Status veci\nPoznámka advokáta.\n\n## Lehoty\n<!-- okf:render:deadlines:start -->\n> **Fáza:** z bloku\n<!-- okf:render:deadlines:end -->";
    const next = setStageLines(none, values, "cs");
    expect(next).toBe(none.replace("# Status veci\n", `# Status veci\n\n> **Fáze:** ${values.phase}\n> **Další krok:** ${values.nextStep}\n\n`));
    expect(stageOf(next)).toMatchObject({ phase: values.phase, nextStep: values.nextStep });
    const noHeading = "---\ntype: status\n---\n## Lehoty\n";
    expect(setStageLines(noHeading, values, "sk")).toBe(`---\ntype: status\n---\n\n> **Fáza:** ${values.phase}\n> **Ďalší krok:** ${values.nextStep}\n\n## Lehoty\n`);
  });

  test("BOM ostane na začiatku súboru aj pri vložení na prvý riadok", () => {
    expect(setStageLines("\uFEFFPoznámka\r\n", values, "sk")).toBe(`\uFEFF> **Fáza:** ${values.phase}\r\n> **Ďalší krok:** ${values.nextStep}\r\n\r\nPoznámka\r\n`);
    expect(setStageLines("\uFEFF> **Ďalší krok:** x\n", values, "sk")).toBe(`\uFEFF> **Fáza:** ${values.phase}\n> **Ďalší krok:** ${values.nextStep}\n`);
    expect(setStageLines("\uFEFF", values, "sk")).toBe(`\uFEFF> **Fáza:** ${values.phase}\n> **Ďalší krok:** ${values.nextStep}\n`);
  });

  test("manual_updated: dnešný dátum v hlavičke (prepísaný, doplnený alebo v novej hlavičke), ostatné bez zmeny", () => {
    expect(setManualUpdated("\uFEFF---\r\ntype: status\r\nmanual_updated: \"2026-01-02\"\r\n---\r\n# S\r\n", "2026-11-30")).toBe("\uFEFF---\r\ntype: status\r\nmanual_updated: \"2026-11-30\"\r\n---\r\n# S\r\n");
    expect(setManualUpdated("---\ntype: status\n---\n# S\n", "2026-11-30")).toBe("---\ntype: status\nmanual_updated: \"2026-11-30\"\n---\n# S\n");
    expect(setManualUpdated("# S\n", "2026-11-30")).toBe("---\nmanual_updated: \"2026-11-30\"\n---\n\n# S\n");
  });

  test("uloženie do súboru so starým manual_updated: čítanie stránky ho vidí ako aktuálny, bez príznaku a bez „na overenie“", async () => {
    const old = statusSkeleton("sk").replace('manual_updated: ""', 'manual_updated: "2025-01-01"');
    const yesterday = addDays(NOW, -1);
    const records = [newRecord({ id: "M-1", type: "matter", jurisdiction: "sk", title: "Vec", description: "", created: yesterday, updated: yesterday, truth: "Vec", timeline: [] })];
    const stale = readManualStatus(old, records, NOW);
    expect(stale.state).toBe("stale");
    const client = memoryClient(old);
    await writeMatterStatus(client, "ws", "K/A/_STATUS.md", { exists: true, values, original: { phase: "", nextStep: "" }, language: "sk", todayIso: NOW });
    const after = readManualStatus(client.content ?? "", records, NOW);
    expect(after).toMatchObject({ state: "dated", updated: NOW });
    const stage = matterStage(buildMatterViews({ path: "K/A", records: [], manualStatus: after }, NOW), "fresh");
    expect(stage).toEqual({ phase: values.phase, nextStep: values.nextStep });
  });

  test("nový súbor nemá stav „neznámy“", () => {
    expect(readManualStatus(newStatusFile(values, "sk", NOW), [], NOW)).toMatchObject({ state: "dated", updated: NOW });
  });

  test("neúplné markery: chyba ako pri čítaní, nič sa nezapíše", () => {
    expect(() => setStageLines("# S\n<!-- okf:render:deadlines:start -->\n> **Fáza:** x\n", values, "sk")).toThrow(RenderConflictError);
  });

  test("nový súbor len s dvoma riadkami v jazyku prípadu; jazyk z karty, inak z jurisdikcie", () => {
    expect(newStatusFile(values, "sk", NOW)).toBe(`---\nmanual_updated: "${NOW}"\n---\n\n> **Fáza:** ${values.phase}\n> **Ďalší krok:** ${values.nextStep}\n`);
    expect(newStatusFile(values, "cs", NOW)).toBe(`---\nmanual_updated: "${NOW}"\n---\n\n> **Fáze:** ${values.phase}\n> **Další krok:** ${values.nextStep}\n`);
    expect(stageOf(newStatusFile(values, "cs", NOW))).toMatchObject({ phase: values.phase, nextStep: values.nextStep });
    expect(caseStatusLanguage("cs", "sk")).toBe("cs");
    expect(caseStatusLanguage(undefined, "cz")).toBe("cs");
    expect(caseStatusLanguage(undefined, undefined)).toBe("sk");
  });

  test("overenie hodnoty: jeden riadok, najviac 350 znakov, bez riadiacich znakov", () => {
    expect(validStageValue("")).toBe(true);
    expect(validStageValue("a".repeat(350))).toBe(true);
    expect(validStageValue("a".repeat(351))).toBe(false);
    for (const bad of ["a\nb", "a\rb", "a\tb", "a\u2028b", "a\u0007b"]) expect(validStageValue(bad)).toBe(false);
  });

  function memoryClient(initial: string | null) {
    let content = initial;
    const writes: { content: string; expectedContent?: string | null; createOnly?: boolean }[] = [];
    return {
      get content() { return content; }, writes,
      readWorkspaceFile: async (_workspace: string, path: string) => {
        if (content === null) throw new Error("not_found");
        return { path, content, bytes: content.length, updatedAt: 0 };
      },
      writeWorkspaceFile: async (_workspace: string, payload: { path: string; content: string; expectedContent?: string | null; createOnly?: boolean }) => {
        if (payload.createOnly ? content !== null : payload.expectedContent !== content) throw new Error("conflict");
        writes.push(payload); content = payload.content;
        return { path: payload.path, bytes: content.length, updatedAt: 1 };
      },
    };
  }

  test("zápis: kontrola obsahu, odmietnutie zmeneného súboru, založenie nového len cez createOnly", async () => {
    const skeleton = statusSkeleton("sk");
    const client = memoryClient(skeleton);
    await writeMatterStatus(client, "ws", "K/A/_STATUS.md", { exists: true, values, original: { phase: "", nextStep: "" }, language: "sk", todayIso: NOW });
    expect(client.writes).toEqual([{ path: "K/A/_STATUS.md", content: setManualUpdated(setStageLines(skeleton, values, "sk"), NOW), expectedContent: skeleton }]);
    // Súbor medzitým ukazuje iné hodnoty, než videl advokát: nič sa nezapíše.
    await expect(writeMatterStatus(client, "ws", "K/A/_STATUS.md", { exists: true, values: { phase: "Iné", nextStep: "" }, original: { phase: "", nextStep: "" }, language: "sk", todayIso: NOW })).rejects.toThrow("case_changed");
    expect(client.writes).toHaveLength(1);
    await expect(writeMatterStatus(client, "ws", "K/A/_STATUS.md", { exists: true, values: { phase: "a\nb", nextStep: "" }, original: values, language: "sk", todayIso: NOW })).rejects.toThrow("invalid_stage");
    const fresh = memoryClient(null);
    await writeMatterStatus(fresh, "ws", "K/A/_STATUS.md", { exists: false, values, original: { phase: "", nextStep: "" }, language: "cs", todayIso: NOW });
    expect(fresh.writes).toEqual([{ path: "K/A/_STATUS.md", content: newStatusFile(values, "cs", NOW), createOnly: true }]);
  });

  test("saveCaseStage (volá ho stránka): existujúci súbor sa upraví, chýbajúci založí v jazyku prípadu, nečitateľný sa nezakladá", async () => {
    const shown = { phase: "", nextStep: "" };
    const skeleton = statusSkeleton("sk");
    const existing = memoryClient(skeleton);
    const input = { path: "A", records: [], manualStatus: readManualStatus(skeleton, [], NOW) };
    await saveCaseStage(existing, "ws", "K/A/_STATUS.md", { input, problems: [] }, values, shown, NOW);
    expect(existing.writes).toHaveLength(1);
    expect(existing.writes[0]).toMatchObject({ expectedContent: skeleton });
    expect(stageOf(existing.content ?? "")).toEqual({ phase: values.phase, nextStep: values.nextStep });

    const missing = memoryClient(null);
    await saveCaseStage(missing, "ws", "K/A/_STATUS.md", { input: { path: "A", records: [], cardFrontmatter: { jurisdiction: "cz" } }, problems: [] }, values, shown, NOW);
    expect(missing.writes).toEqual([{ path: "K/A/_STATUS.md", content: newStatusFile(values, "cs", NOW), createOnly: true }]);

    // Súbor existuje, ale čítanie ho nahlásilo ako chybný: nezakladá sa nanovo, zápis zlyhá pri jeho čítaní.
    const broken = memoryClient("# S\n<!-- okf:render:deadlines:start -->\n");
    await expect(saveCaseStage(broken, "ws", "K/A/_STATUS.md", { input: { path: "A", records: [] }, problems: [{ path: "A/_STATUS.md" }] }, values, shown, NOW)).rejects.toThrow(RenderConflictError);
    expect(broken.writes).toHaveLength(0);
  });
});
