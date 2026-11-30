/**
 * Detaily klienta v Prehľade (skúška 30. 11. 2026): panel „Detaily klienta“ ukazoval polia prípadu a kartu klienta
 * nečítal. Tu sú čisté funkcie nad hlavičkou `client.md`: čo sa ukáže, čo sa dá ručne doplniť a ako sa zmena zapíše
 * bez prepísania ostatných polí. Overenie v registri robí asistent v chate; karta nesie jeho výsledok.
 */
import type { LegalworkServerClient } from "@/app/lib/legalwork-server";
import { parseFrontmatter } from "../../../../../lawoss/okf/src/frontmatter";

/** Polia, ktoré advokát vidí a môže doplniť ručne. `ico` je pri právnickej osobe IČO, inak iný identifikátor. */
export const IDENTITY_FIELDS = ["ico", "address", "acts_by", "contact"] as const;
export type IdentityField = (typeof IDENTITY_FIELDS)[number];
export const CLIENT_TYPES = ["po", "fo", "fo-podnikatel", "iny"] as const;
export type ClientType = (typeof CLIENT_TYPES)[number];

export type ClientIdentity = {
  type?: ClientType;
  /** Krajina registrácie alebo identifikátora (`country`), veľkými písmenami; určuje, ktorý register sa použije. */
  country?: string;
  values: Readonly<Partial<Record<IdentityField, string>>>;
  /** `verified` len s uvedeným zdrojom; všetko ostatné je neoverené. */
  registry: { verified: boolean; source?: string; retrievedAt?: string; note?: string };
};

const clean = (value: string | undefined): string | undefined => {
  const text = value?.trim();
  return text ? text : undefined;
};

export function clientIdentity(fields: Readonly<Record<string, string>>): ClientIdentity {
  const type = CLIENT_TYPES.find((candidate) => candidate === clean(fields.client_type));
  const source = clean(fields.registry_source);
  const values: Partial<Record<IdentityField, string>> = {};
  // Starší tvar karty: IČO v `ico`, iný identifikátor (rodné číslo sa sem nepíše) v `identifier`.
  const ico = clean(fields.ico) ?? clean(fields.identifier);
  if (ico) values.ico = ico;
  for (const field of ["address", "acts_by", "contact"] as const) {
    const value = clean(fields[field]);
    if (value) values[field] = value;
  }
  const country = clean(fields.country)?.toUpperCase();
  return {
    ...(type ? { type } : {}), ...(country ? { country } : {}), values,
    registry: {
      verified: clean(fields.registry_status) === "verified" && Boolean(source),
      ...(source ? { source } : {}),
      ...(clean(fields.registry_retrieved_at) ? { retrievedAt: clean(fields.registry_retrieved_at) } : {}),
      ...(clean(fields.registry_note) ? { note: clean(fields.registry_note) } : {}),
    },
  };
}

/** Jeden riadok bez riadiacich znakov; prázdna hodnota pole vyprázdni. */
export function validIdentityValue(value: string): boolean {
  return value.trim().length <= 300 && !/[\u0000-\u001f\u007f\u2028\u2029]/u.test(value);
}

type Client = Pick<LegalworkServerClient, "readWorkspaceFile" | "writeWorkspaceFile">;

/**
 * Zapíše ručne zadané polia do hlavičky karty klienta. Ostatné polia, telo, BOM aj konce riadkov ostanú bajt po bajte;
 * ak sa karta medzitým zmenila, server zápis odmietne (`expectedContent`). Ručná zmena identifikačného údaja zruší
 * príznak overenia: register potvrdil pôvodnú hodnotu, nie novú.
 */
export async function writeClientIdentity(client: Client, workspace: string, path: string, changes: Readonly<Partial<Record<IdentityField | "client_type" | "country", string>>>) {
  const entries = Object.entries(changes).filter((entry): entry is [string, string] => typeof entry[1] === "string");
  if (!entries.length) return;
  if (entries.some(([, value]) => !validIdentityValue(value))) throw new Error("invalid_value");
  const { content } = await client.readWorkspaceFile(workspace, path);
  const before = parseFrontmatter(content);
  if (!before) throw new Error("invalid_card");
  const lines = content.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const eol = lines[0]?.endsWith("\r\n") ? "\r\n" : "\n";
  let end = lines.findIndex((line, index) => index > 0 && line.trimEnd() === "---" && line.startsWith("---"));
  if (end < 1) throw new Error("invalid_card");
  const set = (key: string, value: string) => {
    const line = `${key}: ${JSON.stringify(value.trim())}${eol}`;
    const indexes = lines.slice(1, end).flatMap((field, index) => new RegExp(`^${key}[ \\t]*:`).test(field) ? [index + 1] : []);
    if (indexes.length > 1) throw new Error("invalid_card");
    const index = indexes[0];
    if (index === undefined) { lines.splice(end, 0, line); end += 1; return; }
    // Viacriadková hodnota YAML (odsadený riadok pod poľom) sa neprepisuje naslepo.
    const next = lines[index + 1];
    if (index + 1 < end && next !== undefined && /^\s+\S/.test(next)) throw new Error("invalid_card");
    lines[index] = line;
  };
  let identifying = false;
  for (const [field, value] of entries) {
    // Identifikátor fyzickej osoby alebo zahraničného klienta žije v `identifier`; `ico` ostáva prázdne a neprepisuje sa ním.
    const key = field === "ico" && !before.ico?.trim() && before.identifier?.trim() ? "identifier" : field;
    const stored = before[key]?.trim() ?? "";
    if (stored === value.trim()) continue;
    set(key, value);
    if (field === "ico" || field === "address" || field === "acts_by" || field === "client_type" || field === "country") identifying = true;
  }
  if (identifying && before.registry_status?.trim() === "verified") set("registry_status", "unverified");
  const next = lines.join("");
  if (next === content) return;
  await client.writeWorkspaceFile(workspace, { path, content: next, expectedContent: content });
}

/** Register podľa krajiny klienta; bez krajiny rozhoduje právny poriadok kancelárie (asistent sa pri nejasnosti spýta). */
export function registryHint(identity: ClientIdentity): "sk" | "cz" | "other" | "unknown" {
  if (identity.country === "SK") return "sk";
  if (identity.country === "CZ") return "cz";
  return identity.country ? "other" : "unknown";
}
