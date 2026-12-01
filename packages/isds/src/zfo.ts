import * as asn1js from "asn1js";
import { ContentInfo, SignedData } from "pkijs";
import { dedupeNames, safeAttachmentName } from "./attachments.js";
import { fail } from "./errors.js";
import { MAX_RESPONSE_BYTES } from "./transport.js";
import { type DeliveryEvent, type MessageEnvelope, readEnvelope, readEvents } from "./model.js";
import { type XmlNode, childNode, childNodes, field, isNode, parseXml } from "./xml.js";

export type ZfoFile = {
  name: string;
  originalName: string | null;
  mimeType: string | null;
  bytes: Uint8Array;
};

export type ParsedZfo = {
  kind: "message" | "delivery_info";
  signatureVerified: false;
  envelope: MessageEnvelope;
  events: DeliveryEvent[];
  files: ZfoFile[];
  unreadableFiles: string[];
};

const SIGNED_DATA_OID = "1.2.840.113549.1.7.2";

// asn1js stops at 16 MiB and 10 000 nodes by default, below a 20 MB message (base64 inside the ZFO) or BER
// content split into small chunks. The transport already caps a response at MAX_RESPONSE_BYTES.
const BER_LIMITS = { maxContentLength: MAX_RESPONSE_BYTES, maxNodes: 1_000_000 };

function arrayBufferOf(bytes: Uint8Array): ArrayBuffer {
  return new Uint8Array(bytes).buffer;
}

function unwrapCms(bytes: Uint8Array): Uint8Array {
  const parsed = asn1js.fromBER(arrayBufferOf(bytes), BER_LIMITS);
  if (parsed.offset === -1) return fail({ kind: "not_cms" });
  let contentInfo: ContentInfo;
  let signedData: SignedData;
  try {
    contentInfo = new ContentInfo({ schema: parsed.result });
    if (contentInfo.contentType !== SIGNED_DATA_OID) return fail({ kind: "not_cms" });
    signedData = new SignedData({ schema: contentInfo.content });
  } catch {
    return fail({ kind: "not_cms" });
  }
  const content = signedData.encapContentInfo.eContent;
  if (content === undefined) {
    return fail({ kind: "invalid_zfo", message: "SignedData has no encapsulated content" });
  }
  return new Uint8Array(content.getValue());
}

function readFiles(containers: readonly (XmlNode | undefined)[]): Pick<ParsedZfo, "files" | "unreadableFiles"> {
  const nodes = containers.flatMap((container) => childNodes(childNode(container, "dmFiles"), "dmFile"));
  const decoded: { original: string | null; mimeType: string | null; bytes: Uint8Array }[] = [];
  const unreadableFiles: string[] = [];
  nodes.forEach((node, index) => {
    const original = field(node, "dmFileDescr") ?? null;
    const encoded = field(node, "dmEncodedContent");
    if (encoded === undefined || encoded === "") {
      unreadableFiles.push(safeAttachmentName(original, index));
      return;
    }
    decoded.push({ original, mimeType: field(node, "dmMimeType") ?? null, bytes: new Uint8Array(Buffer.from(encoded, "base64")) });
  });
  const names = dedupeNames(decoded.map((file, index) => safeAttachmentName(file.original, index)));
  const files = decoded.map((file, index) => ({
    name: names[index] ?? `attachment_${index}`,
    originalName: file.original,
    mimeType: file.mimeType,
    bytes: file.bytes,
  }));
  return { files, unreadableFiles };
}

export function parseZfo(bytes: Uint8Array): ParsedZfo {
  const xml = new TextDecoder("utf-8").decode(unwrapCms(bytes));
  const root = parseXml(xml);
  const response = Object.entries(root).find(([key, value]) => !key.startsWith("?") && isNode(value))?.[1];
  const responseNode = isNode(response) ? response : undefined;
  const returned = childNode(responseNode, "dmReturnedMessage");
  const delivery = childNode(responseNode, "dmDelivery");
  const holder = returned ?? delivery;
  const dm = childNode(holder, "dmDm");
  if (holder === undefined || dm === undefined) {
    return fail({ kind: "invalid_zfo", message: "Payload contains no dmDm" });
  }
  return {
    kind: returned === undefined ? "delivery_info" : "message",
    signatureVerified: false,
    envelope: readEnvelope([dm, holder]),
    events: readEvents(holder),
    ...readFiles([dm, holder]),
  };
}
