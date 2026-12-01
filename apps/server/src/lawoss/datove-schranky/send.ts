/**
 * LAWOSS: odoslanie datovej zprávy. Dve nezávislé podmienky: schránka má zapnuté „Povolit odesílání“ a advokát
 * potvrdil presne túto zprávu v natívnom dialógu hostiteľa (`isds.send`). Karta enginu ani režim YOLO sem
 * nezasahujú: rozhodnutie vydáva len `HostDecisionPort` a viaže sa na hash príjemcu, veci a obsahu príloh.
 *
 * `CreateMessage` sa volá najviac raz. Keď odpoveď nepríde (sieť, nečitateľná odpoveď), zpráva mohla odísť:
 * výsledok to povie (`delivery: "unknown"`) a nič sa neopakuje.
 */
import { createHash, randomUUID } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { ApiError } from "../../errors.js";
import { isSensitiveWorkspacePath, resolveWorkspaceFilePath } from "../filesystem-boundary.js";
import type { HostDecisionPort, HostDecisionReceipt } from "../host-decision.js";
import { isdsApiError } from "./errors.js";
import {
  IsdsFailure, MAX_MESSAGE_BYTES, attachmentFormat, safeAttachmentName, type IsdsClient, type IsdsFailureDetail, type MessageId,
} from "./isds-runtime.js";
import { line, matterFolder, plain, resolveMatter, shownPath, writeCreateOnly, type Matter } from "./matter.js";
import {
  advance, sendBindingHash, type DataBoxAccount, type PreparedAttachment, type PreparedMessage, type SendBody, type SendFailure,
  type SendOutcome, type SendPhase, type SentRecord,
} from "./model.js";

export const SEND_ACTION = "isds.send";

const refused = (code: string, message: string, status = 400) => new ApiError(status, code, message);

async function readAttachment(root: string, child: string): Promise<Omit<PreparedAttachment, "sha256" | "bytes"> & { size: number }> {
  if (isSensitiveWorkspacePath(child)) throw refused("data_box_attachment_forbidden", "This file cannot be sent from the app.", 403);
  const path = await resolveWorkspaceFilePath(root, child).catch(() => {
    throw refused("data_box_attachment_outside", "Attachments must be files inside this client's folder.");
  });
  const info = await lstat(path).catch(() => null);
  if (!info?.isFile()) throw refused("data_box_attachment_missing", `The attachment ${basename(child)} is not a file.`, 404);
  const name = safeAttachmentName(basename(path));
  const format = attachmentFormat(name);
  if (!format) throw refused("data_box_attachment_format", `The file type of ${name} cannot be sent in a data message.`);
  if (info.size === 0) throw refused("data_box_attachment_empty", `The attachment ${name} is empty.`);
  return { name, path, mimeType: format.mimeType, size: info.size };
}

/** Reads the attachments from disk. Sizes are checked from metadata first, so an oversized set is never loaded. */
async function loadAttachments(root: string, children: readonly string[]): Promise<PreparedAttachment[]> {
  const files = [];
  for (const child of children) files.push(await readAttachment(root, child));
  if (new Set(files.map((file) => file.name.toLowerCase())).size !== files.length) throw refused("data_box_attachment_names", "Two attachments have the same file name.");
  if (files.reduce((sum, file) => sum + file.size, 0) > MAX_MESSAGE_BYTES) throw refused("data_box_too_large", "The attachments exceed the 20 MB limit of a data message.", 413);
  const loaded: PreparedAttachment[] = [];
  let total = 0;
  for (const file of files) {
    const bytes = await readFile(file.path);
    total += bytes.byteLength;
    if (total > MAX_MESSAGE_BYTES) throw refused("data_box_too_large", "The attachments exceed the 20 MB limit of a data message.", 413);
    loaded.push({ name: file.name, path: file.path, mimeType: file.mimeType, bytes, sha256: createHash("sha256").update(bytes).digest("hex") });
  }
  return loaded;
}

async function recipientName(client: IsdsClient, body: SendBody): Promise<string | null> {
  const found = (await client.findDataBox({ dbId: body.prijemce })).find((box) => box.id === body.prijemce);
  if (!found) throw refused("data_box_recipient_not_found", "The recipient's data box was not found.", 404);
  return found.name;
}

const kilobytes = (bytes: number) => `${Math.max(1, Math.round(bytes / 1024))} kB`;

/** The native dialog. Every value passes `plain`, so no field can add a line or reorder the text around it. */
export function decisionText(account: DataBoxAccount, message: PreparedMessage): { summary: string; description: string } {
  const total = message.attachments.reduce((sum, file) => sum + file.bytes.byteLength, 0);
  const refs = message.references;
  const optional = (label: string, value: string | null) => value ? [`${label}: ${plain(value)}`] : [];
  return {
    summary: `Odeslat datovou zprávu ze schránky „${plain(account.label)}“ (${account.ownDbId}) do schránky ${message.recipient} – ${plain(message.recipientName)}`,
    description: [
      `Věc: ${plain(message.annotation)}`,
      ...(account.environment === "test" ? ["Prostředí: testovací (czebox)"] : []),
      ...optional("Naše č. j.", refs.senderRefNumber),
      ...optional("Naše sp. zn.", refs.senderIdent),
      ...optional("Vaše č. j.", refs.recipientRefNumber),
      ...optional("Vaše sp. zn.", refs.recipientIdent),
      ...optional("K rukám", refs.toHands),
      `Do vlastních rukou: ${message.flags.personalDelivery ? "ano" : "ne"}`,
      `Přílohy (${message.attachments.length}, celkem ${kilobytes(total)}): ${message.attachments.map((file) => plain(file.name)).join(", ")}`,
      "Odeslání nelze vzít zpět.",
    ].join("\n"),
  };
}

function sentNote(account: DataBoxAccount, message: PreparedMessage, id: MessageId, at: Date, signedCopy: string | null): string {
  const refs = message.references;
  const optional = (label: string, value: string | null) => value ? [`- **${label}:** ${line(value)}`] : [];
  return [
    "---", "type: data-box-message", `dm_id: ${JSON.stringify(id)}`, "direction: sent", "---", "",
    `# Odeslaná datová zpráva ${id}`, "",
    `- **Odesláno:** ${at.toISOString()}`,
    `- **Ze schránky:** ${line(account.label)} (${account.ownDbId})${account.environment === "test" ? ", testovací prostředí" : ""}`,
    `- **Příjemce:** ${line(message.recipientName)} (${message.recipient})`,
    `- **Věc:** ${line(message.annotation)}`,
    ...optional("Naše číslo jednací", refs.senderRefNumber), ...optional("Naše spisová značka", refs.senderIdent),
    ...optional("Číslo jednací příjemce", refs.recipientRefNumber), ...optional("Spisová značka příjemce", refs.recipientIdent),
    ...optional("K rukám", refs.toHands),
    `- **Do vlastních rukou:** ${message.flags.personalDelivery ? "ano" : "ne"}`,
    "- **Schválení:** advokát potvrdil odeslání v nativním dialogu LAWOSS",
    "", "## Přílohy", "",
    ...message.attachments.map((file) => `- \`${file.name}\` — SHA-256 ${file.sha256}`),
    "", signedCopy ? `Podepsaná odeslaná zpráva: \`${signedCopy}\`.` : "Podepsanou odeslanou zprávu se nepodařilo stáhnout; je dostupná v datové schránce.", "",
  ].join("\n");
}

/** Best effort after a successful send: the message is out whether or not the note can be written. */
async function recordSent(input: { client: IsdsClient; account: DataBoxAccount; root: string; matter: Matter; message: PreparedMessage; id: MessageId; now: Date }): Promise<SentRecord> {
  const { matter, id } = input;
  try {
    const folder = await matterFolder(input.root, matter, matter.correspondence);
    const stem = `${input.account.environment === "test" ? "DS-TEST" : "DS"}-odeslano-${id}`;
    const zfo = await input.client.downloadSignedMessage(id, "sent").catch(() => null);
    if (zfo) await writeCreateOnly(join(folder, `${stem}.zfo`), zfo);
    await writeCreateOnly(join(folder, `${stem}.md`), sentNote(input.account, input.message, id, input.now, zfo ? `${stem}.zfo` : null));
    return { note: shownPath(matter, matter.correspondence, `${stem}.md`), signedCopy: zfo ? shownPath(matter, matter.correspondence, `${stem}.zfo`) : null, problem: null };
  } catch {
    return { note: null, signedCopy: null, problem: "The message was sent, but its record could not be saved in the case folder." };
  }
}

/** ISDS answered with a refusal: nothing was sent. No readable answer: it may have been. */
function failureOf(error: unknown): SendFailure {
  const detail: IsdsFailureDetail = error instanceof IsdsFailure ? error.detail : { kind: "network", message: "unknown error" };
  const answered = detail.kind === "auth" || detail.kind === "password_expired" || detail.kind === "not_found" || detail.kind === "isds" || detail.kind === "invalid_input";
  return { error: detail, delivery: answered ? "not_sent" : "unknown" };
}

export type SendDependencies = {
  host: HostDecisionPort;
  client: IsdsClient;
  account: DataBoxAccount;
  /** Re-read when the decision returns: the lawyer may have switched sending off while the dialog was open. */
  currentAccount: () => Promise<DataBoxAccount>;
  workspace: { id: string; path: string };
  now?: () => Date;
  signal?: AbortSignal;
};

export async function sendDataMessage(deps: SendDependencies, body: SendBody): Promise<SendOutcome> {
  const { account, client, workspace } = deps;
  if (!account.allowSend) throw refused("data_box_send_disabled", "Sending is switched off for this data box. The lawyer can allow it in Settings › Integrations.", 403);
  const matter = await resolveMatter(workspace.path, body.spis);
  const envelope = {
    accountId: account.id, recipient: body.prijemce, annotation: body.vec,
    references: {
      senderRefNumber: body.naseCisloJednaci ?? null, senderIdent: body.naseSpisovaZnacka ?? null,
      recipientRefNumber: body.vaseCisloJednaci ?? null, recipientIdent: body.vaseSpisovaZnacka ?? null, toHands: body.kRukam ?? null,
    },
    flags: { personalDelivery: body.doVlastnichRukou },
  };
  const message: PreparedMessage = { ...envelope, recipientName: await recipientName(client, body), attachments: await loadAttachments(workspace.path, body.prilohy) };
  const bindingHash = sendBindingHash(message);
  const trail: SendPhase[] = ["prepared"];

  advance(trail, "prepared", "awaiting_host_decision");
  const operationId = randomUUID();
  let receipt: HostDecisionReceipt;
  try {
    receipt = await deps.host.requestDecision({
      workspaceId: workspace.id, action: SEND_ACTION, operationId, bindingHash, ...decisionText(account, message),
      paths: message.attachments.map((file) => file.path),
      // A file that vanished or became unreadable while the dialog was open is a changed message, not an error.
      readCurrentBindingHash: () => loadAttachments(workspace.path, body.prilohy).then((attachments) => sendBindingHash({ ...envelope, attachments }), () => "changed"),
    }, deps.signal);
  } catch (error) {
    if (error instanceof ApiError && error.code === "host_decision_stale") { advance(trail, "awaiting_host_decision", "stale"); return { trail, phase: "stale" }; }
    if (error instanceof ApiError && error.code === "host_decision_unavailable") { advance(trail, "awaiting_host_decision", "denied"); return { trail, phase: "denied", reason: "unavailable" }; }
    throw error;
  }
  const allowed = receipt.decision === "allow" && receipt.actorRef === "native-host"
    && await deps.host.validateReceipt(receipt, { workspaceId: workspace.id, operationId, action: SEND_ACTION, bindingHash })
    && (await deps.currentAccount()).allowSend;
  if (!allowed) { advance(trail, "awaiting_host_decision", "denied"); return { trail, phase: "denied", reason: "denied" }; }

  advance(trail, "awaiting_host_decision", "sending");
  let id: MessageId;
  try {
    id = await client.createMessage({
      recipient: message.recipient, annotation: message.annotation,
      files: message.attachments.map((file) => ({ name: file.name, mimeType: file.mimeType, bytes: file.bytes })),
      ...(envelope.references.senderRefNumber ? { senderRefNumber: envelope.references.senderRefNumber } : {}),
      ...(envelope.references.senderIdent ? { senderIdent: envelope.references.senderIdent } : {}),
      ...(envelope.references.recipientRefNumber ? { recipientRefNumber: envelope.references.recipientRefNumber } : {}),
      ...(envelope.references.recipientIdent ? { recipientIdent: envelope.references.recipientIdent } : {}),
      ...(envelope.references.toHands ? { toHands: envelope.references.toHands } : {}),
      personalDelivery: message.flags.personalDelivery,
    });
  } catch (error) {
    advance(trail, "sending", "failed");
    return { trail, phase: "failed", ...failureOf(error) };
  }
  advance(trail, "sending", "sent");
  const record = await recordSent({ client, account, root: workspace.path, matter, message, id, now: (deps.now ?? (() => new Date()))() });
  return { trail, phase: "sent", messageId: id, record };
}

/** The HTTP answer of each terminal phase, in one place. */
export function sendResponse(outcome: SendOutcome): { state: "sent"; messageId: MessageId; record: SentRecord } {
  switch (outcome.phase) {
    case "sent": return { state: "sent", messageId: outcome.messageId, record: outcome.record };
    case "stale": throw new ApiError(409, "host_decision_stale", "An attachment or the message changed while it was awaiting approval. Nothing was sent; review the current version.");
    case "denied": throw outcome.reason === "denied"
      ? new ApiError(403, "data_box_send_denied", "The lawyer did not approve sending this message. Nothing was sent.")
      : new ApiError(409, "host_decision_unavailable", "The approval dialog of the desktop app was not answered. Nothing was sent.");
    case "failed": throw isdsApiError(outcome.error, { delivery: outcome.delivery, ...(outcome.delivery === "unknown"
      ? { note: "The data box service did not confirm the message. It may have been sent: check Sent messages in the data box before sending again." } : {}) });
  }
}
