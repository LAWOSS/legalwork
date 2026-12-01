/**
 * Zápis fázy a ďalšieho kroku do ručnej časti `_STATUS.md` prípadu (dlaždica „Kde prípad stojí“). Mení len riadky
 * `> **Fáza:** …` a `> **Ďalší krok:** …`; bloky medzi markermi `<!-- okf:render:…:start/end -->`, hlavička, BOM,
 * konce riadkov a ostatný text ostávajú bajt po bajte. Rovnaký vzor ako `writeMatterTitle`: čerstvé čítanie,
 * kontrola, že súbor ukazuje to, čo videl advokát, a zápis s `expectedContent` (nový súbor s `createOnly`).
 */
import type { LegalworkServerClient } from "@/app/lib/legalwork-server";
import { manualStatusContent } from "../../../../../lawoss/okf-pamat/src/render.ts";
import { stripBom } from "../../../../../lawoss/okf-pamat/src/text-decode";
import { fold, MANUAL_STATUS_LABELS, manualLine } from "../../../../../lawoss/okf/views";
import type { MatterInput } from "../../../../../lawoss/okf/read";

type Client = Pick<LegalworkServerClient, "readWorkspaceFile" | "writeWorkspaceFile">;
type Field = keyof typeof MANUAL_STATUS_LABELS;
export type StageValues = { phase: string; nextStep: string };
/** Jazyk popisiek riadkov; `de` sa pozná len z existujúceho riadku „Nächster Schritt“. */
export type StatusLanguage = "sk" | "cs" | "en" | "de";

export const STAGE_VALUE_MAX = 350;
const LABELS: Record<StatusLanguage, Record<Field, string>> = {
  sk: { phase: "Fáza", next_step: "Ďalší krok" },
  cs: { phase: "Fáze", next_step: "Další krok" },
  en: { phase: "Phase", next_step: "Next step" },
  de: { phase: "Phase", next_step: "Nächster Schritt" },
};
const FIELDS: readonly Field[] = ["phase", "next_step"];
const LANGUAGES: readonly StatusLanguage[] = ["sk", "cs", "en", "de"];
const LINE = /^(\s*>?\s*)\*\*([^*:]+):\*\*/;

/** Jeden riadok, najviac 350 znakov, bez riadiacich znakov; prázdna hodnota zápis vyprázdni. */
export function validStageValue(value: string): boolean {
  return value.trim().length <= STAGE_VALUE_MAX && !/[\u0000-\u001f\u007f\u2028\u2029]/u.test(value);
}

/** Jazyk prípadu z karty (`language`), inak z jurisdikcie (`cz` → čeština); predvolená slovenčina. */
export function caseStatusLanguage(language: string | undefined, jurisdiction: string | undefined): StatusLanguage {
  const lang = language?.trim().toLowerCase();
  if (lang === "sk" || lang === "cs" || lang === "en") return lang;
  return jurisdiction?.trim().toLowerCase() === "cz" ? "cs" : "sk";
}

/** Hodnoty tak, ako ich ukazuje prehľad (`views.ts`): rovnaké čítanie ručnej časti, šablóna je prázdna hodnota. */
export function readStageValues(content: string): StageValues {
  const manual = manualStatusContent(stripBom(content));
  return { phase: manualLine(manual, MANUAL_STATUS_LABELS.phase) ?? "", nextStep: manualLine(manual, MANUAL_STATUS_LABELS.next_step) ?? "" };
}

const normalize = (label: string) => label.normalize("NFC").trim().toLocaleLowerCase("sk");
/** Rovnaké porovnanie popisky ako pri čítaní (`same` vo `views.ts`). */
const same = (a: string, b: string) => fold(a).replace(/[.,]/g, "") === fold(b).replace(/[.,]/g, "");
const fieldOf = (label: string): Field | undefined => FIELDS.find((field) => MANUAL_STATUS_LABELS[field].some((l) => same(l, label)));
/** Jazyk podľa presného tvaru popisky (bez diakritiky sa „Ďalší“ a „Další“ nerozlíšia). */
const languageOf = (field: Field, label: string): StatusLanguage | undefined => {
  const hits = LANGUAGES.filter((lang) => normalize(LABELS[lang][field]) === normalize(label));
  return hits.length === 1 ? hits[0] : hits.includes("en") && field === "phase" ? "en" : undefined;
};

type Found = { index: number; prefix: string; label: string };

/**
 * Nový obsah `_STATUS.md` s danými hodnotami. Prvý zodpovedajúci riadok mimo hlavičky a mimo blokov sa prepíše
 * (s jeho predponou a popiskou, presne ako ho číta prehľad); chýbajúci riadok pribudne vedľa druhého, inak pod nadpis
 * `#` ručnej časti, inak hneď za hlavičku. Neúplné markery: chyba (ako pri čítaní), nič sa nezapíše.
 */
export function setStageLines(content: string, values: StageValues, caseLanguage: StatusLanguage): string {
  manualStatusContent(stripBom(content)); // vyhodí RenderConflictError pri neúplných alebo duplicitných markeroch
  // BOM patrí na začiatok súboru, nie k prvému riadku: pri vložení na začiatok by sa inak ocitol uprostred.
  const bom = content.startsWith("\uFEFF") ? "\uFEFF" : "";
  const lines = content.slice(bom.length).match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const bare = (index: number) => (lines[index] ?? "").replace(/\r?\n$/, "");
  const eol = lines[0]?.endsWith("\r\n") ? "\r\n" : "\n";
  let body = 0;
  if (lines.length && bare(0).trimEnd() === "---") {
    const end = lines.findIndex((_, i) => i > 0 && bare(i).trimEnd() === "---");
    if (end > 0) body = end + 1;
  }
  const found: Partial<Record<Field, Found>> = {};
  let inside = false;
  let firstMarker = lines.length;
  let heading = -1;
  for (let i = body; i < lines.length; i++) {
    const text = bare(i);
    if (/<!--\s*okf:render:[^:]+:start\s*-->/.test(text)) { inside = true; firstMarker = Math.min(firstMarker, i); continue; }
    if (/<!--\s*okf:render:[^:]+:end\s*-->/.test(text)) { inside = false; continue; }
    if (inside) continue;
    if (heading < 0 && i < firstMarker && /^#\s/.test(text)) heading = i;
    const m = LINE.exec(text);
    const field = m ? fieldOf(m[2] ?? "") : undefined;
    if (m && field && !found[field]) found[field] = { index: i, prefix: m[1] ?? "", label: (m[2] ?? "").trim() };
  }
  const language = (found.phase && languageOf("phase", found.phase.label)) || (found.next_step && languageOf("next_step", found.next_step.label)) || caseLanguage;
  const lineFor = (field: Field, prefix: string, label: string, ending: string) => {
    const value = (field === "phase" ? values.phase : values.nextStep).trim();
    return `${prefix}**${label}:**${value ? ` ${value}` : ""}${ending}`;
  };
  const endingOf = (index: number) => /\r?\n$/.exec(lines[index] ?? "")?.[0] ?? "";
  for (const field of FIELDS) {
    const at = found[field];
    if (at) lines[at.index] = lineFor(field, at.prefix, at.label, endingOf(at.index));
  }
  const fresh = (field: Field, prefix: string) => lineFor(field, prefix, LABELS[language][field], eol);
  // Posledný riadok bez konca riadku: pred vložením pod neho ho treba ukončiť.
  const terminate = (index: number) => { if (index >= 0 && lines[index] !== undefined && !endingOf(index)) lines[index] += eol; };
  if (found.phase && !found.next_step) {
    terminate(found.phase.index);
    lines.splice(found.phase.index + 1, 0, fresh("next_step", found.phase.prefix));
  } else if (!found.phase && found.next_step) {
    lines.splice(found.next_step.index, 0, fresh("phase", found.next_step.prefix));
  } else if (!found.phase && !found.next_step) {
    const pair = [fresh("phase", "> "), fresh("next_step", "> ")];
    const after = heading >= 0 ? heading : body - 1;
    terminate(after);
    const next = lines[after + 1];
    const blankAfter = next === undefined || next.trim() === "";
    lines.splice(after + 1, 0, ...(after >= 0 ? [eol] : []), ...pair, ...(blankAfter ? [] : [eol]));
  }
  return bom + lines.join("");
}

/**
 * Advokát zapísal fázu a ďalší krok sám: `manual_updated` v hlavičke `_STATUS.md` dostane dnešný dátum, aby ručný
 * stav nebol „neznámy“ ani „starší než pamäť“ (`readManualStatus`). Existujúce pole sa prepíše, chýbajúce pribudne
 * pred koniec hlavičky; bez hlavičky sa pridá nová. Ostatný obsah, BOM a konce riadkov ostávajú.
 */
export function setManualUpdated(content: string, todayIso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(todayIso)) throw new Error("invalid_date");
  const bom = content.startsWith("\uFEFF") ? "\uFEFF" : "";
  const lines = content.slice(bom.length).match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const bare = (index: number) => (lines[index] ?? "").replace(/\r?\n$/, "");
  const eol = lines[0]?.endsWith("\r\n") ? "\r\n" : "\n";
  const field = `manual_updated: "${todayIso}"`;
  const end = lines.length && bare(0).trimEnd() === "---" ? lines.findIndex((_, i) => i > 0 && bare(i).trimEnd() === "---") : -1;
  if (end < 1) return `${bom}---${eol}${field}${eol}---${eol}${lines.length ? eol : ""}${lines.join("")}`;
  const hits = lines.slice(1, end).flatMap((line, i) => /^manual_updated[ \t]*:/.test(line) ? [i + 1] : []);
  if (hits.length > 1) throw new Error("invalid_status");
  const at = hits[0];
  if (at !== undefined) lines[at] = field + (/\r?\n$/.exec(lines[at] ?? "")?.[0] ?? eol);
  else lines.splice(end, 0, field + eol);
  return bom + lines.join("");
}

/** Nový `_STATUS.md`: hlavička s `manual_updated` a dva riadky v jazyku prípadu. */
export function newStatusFile(values: StageValues, language: StatusLanguage, todayIso: string): string {
  return setManualUpdated(setStageLines("", values, language), todayIso);
}

/**
 * Zapíše fázu a ďalší krok. `original`: hodnoty, ktoré advokát videl; ak súbor medzitým ukazuje iné, `case_changed`
 * a nič sa nezapíše. Bez súboru (`exists: false`) sa založí len s hlavičkou a týmito dvoma riadkami (`createOnly`).
 * V oboch prípadoch dostane `manual_updated` dnešný dátum (`todayIso`, miestny deň).
 */
export async function writeMatterStatus(client: Client, workspace: string, path: string, input: { exists: boolean; values: StageValues; original: StageValues; language: StatusLanguage; todayIso: string }): Promise<void> {
  const { values, original, language, todayIso } = input;
  if (!validStageValue(values.phase) || !validStageValue(values.nextStep)) throw new Error("invalid_stage");
  if (!input.exists) {
    await client.writeWorkspaceFile(workspace, { path, content: newStatusFile(values, language, todayIso), createOnly: true });
    return;
  }
  const { content } = await client.readWorkspaceFile(workspace, path);
  const current = readStageValues(content);
  if (current.phase !== original.phase.trim() || current.nextStep !== original.nextStep.trim()) throw new Error("case_changed");
  const lines = setStageLines(content, values, language);
  if (lines === content) return;
  await client.writeWorkspaceFile(workspace, { path, content: setManualUpdated(lines, todayIso), expectedContent: content });
}

/**
 * Uloženie z dlaždice nad čerstvým čítaním klienta (`revalidateScopeTarget`): súbor existuje, ak ho čítanie načítalo
 * alebo nahlásilo jeho chybu (vtedy sa nezakladá nanovo); jazyk popisiek z karty, inak z jurisdikcie prípadu.
 */
export async function saveCaseStage(client: Client, workspace: string, statusPath: string, read: { input: Pick<MatterInput, "path" | "manualStatus" | "records" | "cardFrontmatter">; problems: readonly { path: string }[] },
  values: StageValues, original: StageValues, todayIso: string): Promise<void> {
  const { input } = read;
  const localStatus = [input.path, "_STATUS.md"].filter(Boolean).join("/");
  const exists = Boolean(input.manualStatus) || read.problems.some((problem) => problem.path === localStatus);
  const jurisdiction = input.records.find((record) => record.type === "matter")?.jurisdiction ?? input.cardFrontmatter?.jurisdiction;
  await writeMatterStatus(client, workspace, statusPath, { exists, values, original, todayIso, language: caseStatusLanguage(input.cardFrontmatter?.language, jurisdiction) });
}
