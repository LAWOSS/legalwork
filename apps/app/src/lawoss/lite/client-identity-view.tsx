/** @jsxImportSource react */
/**
 * Detaily klienta nad Prehľadom klienta: údaje z jeho karty (`client.md`), stav overenia v registri, ručné doplnenie
 * a jediná hlavná akcia „Overiť v registri“ (pripraví vetu v chate; register volá asistent a kartu mení po schválení).
 */
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Pencil, ShieldCheck } from "lucide-react";
import type { LegalworkServerClient } from "@/app/lib/legalwork-server";
import { homeRoute } from "@/react-app/shell/workspace-routes";
import { requestHomePrefill } from "./home-prefill";
import { IDENTITY_FIELDS, registryHint, validIdentityValue, writeClientIdentity, type ClientIdentity, type ClientType, type IdentityField } from "./client-identity";

type Text = (key: string, params?: Record<string, string | number>) => string;

const TYPE_KEY: Record<ClientType, string> = { po: "id_type_po", fo: "id_type_fo", "fo-podnikatel": "id_type_szco", iny: "id_type_other" };
const FIELD_KEY: Record<IdentityField, string> = { ico: "id_number", address: "id_address", acts_by: "id_acts_by", contact: "id_contact" };
const VERIFY_KEY = { sk: "id_verify_sk", cz: "id_verify_cz", other: "id_verify", unknown: "id_verify" } as const;

export function ClientIdentityView({ name, identity, card, client, workspaceId, text, formatDay }: {
  name: string; identity: ClientIdentity;
  /** Kde karta leží; bez nej (nenačítaná) sa dá len čítať. */
  card: { workspaceId: string; path: string } | null;
  client: Pick<LegalworkServerClient, "readWorkspaceFile" | "writeWorkspaceFile"> | null;
  workspaceId: string; text: Text; formatDay: (iso: string) => string;
}) {
  const navigate = useNavigate();
  const queries = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Partial<Record<IdentityField, string>>>({});
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const verified = identity.registry.verified;
  const day = identity.registry.retrievedAt?.slice(0, 10);
  const verify = () => {
    requestHomePrefill(text("id_verify_prompt", { name }));
    navigate(homeRoute(workspaceId));
  };
  const start = () => { setDraft({ ...identity.values }); setState("idle"); setEditing(true); };
  const invalid = IDENTITY_FIELDS.some((field) => !validIdentityValue(draft[field] ?? ""));
  const save = async () => {
    if (!card || !client || invalid) return;
    setState("saving");
    try {
      // Len polia, ktoré advokát naozaj zmenil: nedotknutý identifikátor sa neprepisuje a overenie neruší.
      const changed = IDENTITY_FIELDS.filter((field) => (draft[field] ?? "").trim() !== (identity.values[field] ?? ""));
      await writeClientIdentity(client, card.workspaceId, card.path, Object.fromEntries(changed.map((field) => [field, draft[field] ?? ""])));
      await queries.invalidateQueries({ queryKey: ["okf-overview"] });
      setEditing(false); setState("saved");
    } catch (failure) {
      console.warn("LAWOSS: client card was not saved", failure);
      setState("error");
    }
  };
  return <section className="lw-klient-id" aria-label={text("id_title")} data-lawoss-client-identity={verified ? "verified" : "unverified"}>
    <div className="lw-klient-id-top">
      <p className="lw-klient-id-chips">
        {identity.type ? <span className="lw-dnes-pill" data-lawoss-client-type={identity.type}>{text(TYPE_KEY[identity.type])}</span> : null}
        {identity.country ? <span className="lw-dnes-pill">{identity.country}</span> : null}
        {verified
          ? <span className="lw-dnes-pill" data-tone="green" title={identity.registry.source}><ShieldCheck aria-hidden size={12} />{day ? text("id_verified_on", { source: identity.registry.source ?? "", date: formatDay(day) }) : text("id_verified", { source: identity.registry.source ?? "" })}</span>
          : <span className="lw-dnes-pill" data-tone="amber" title={identity.registry.note}>{text("id_unverified")}</span>}
      </p>
      <div className="lw-klient-id-actions">
        {card && client && !editing ? <button type="button" className="lw-dnes-secondary" onClick={start} data-lawoss-client-identity-edit=""><Pencil aria-hidden size={13} />{text("id_edit")}</button> : null}
        {!editing ? <button type="button" className="lw-klient-id-verify" onClick={verify} data-lawoss-client-identity-verify="">{text(VERIFY_KEY[registryHint(identity)])}</button> : null}
      </div>
    </div>
    <dl className="lw-klient-id-grid">
      {IDENTITY_FIELDS.map((field) => <div key={field} data-field={field}>
        <dt>{text(FIELD_KEY[field])}</dt>
        <dd>{editing
          ? <input value={draft[field] ?? ""} maxLength={300} aria-label={text(FIELD_KEY[field])} aria-invalid={!validIdentityValue(draft[field] ?? "") || undefined}
              onChange={(event) => setDraft((current) => ({ ...current, [field]: event.target.value }))} />
          : identity.values[field] ?? <span className="lw-klient-id-empty">{text("id_missing")}</span>}</dd>
      </div>)}
    </dl>
    {editing ? <div className="lw-klient-id-edit">
      <button type="button" className="lw-klient-id-verify" disabled={state === "saving" || invalid} onClick={() => void save()}>{text("id_save")}</button>
      <button type="button" className="lw-dnes-secondary" disabled={state === "saving"} onClick={() => setEditing(false)}>{text("id_cancel")}</button>
      <span className="lw-klient-id-note">{text("id_edit_note")}</span>
    </div> : null}
    {state === "error" ? <p className="lw-status err" role="alert">{text("id_error")}</p> : null}
    {state === "saved" ? <p className="lw-status ok" role="status">{text("id_saved")}</p> : null}
  </section>;
}
