import { dedupeNames, safeAttachmentName } from "./attachments.js";
import { fail } from "./errors.js";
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

// ContentInfo → SignedData → encapContentInfo → eContent, read with a minimal BER walker. A general ASN.1
// parser (asn1js) speculatively decodes OCTET STRING contents as nested ASN.1, so its node count depends on
// the sender's payload and a 20 MB attachment can exceed any fixed node cap. The signature is not verified,
// so nothing else in the CMS structure is needed.
const SIGNED_DATA_OID = Uint8Array.of(0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x07, 0x02);
const MAX_DEPTH = 32;

type Tlv = { tag: number; constructed: boolean; start: number; end: number | null };

function notCms(): never {
  return fail({ kind: "not_cms" });
}

function readTlv(bytes: Uint8Array, pos: number, limit: number): Tlv {
  if (pos + 2 > limit) notCms();
  const tag = bytes[pos] ?? notCms();
  if ((tag & 0x1f) === 0x1f) notCms();
  const constructed = (tag & 0x20) !== 0;
  const first = bytes[pos + 1] ?? notCms();
  if (first === 0x80) {
    if (!constructed) notCms();
    return { tag, constructed, start: pos + 2, end: null };
  }
  if (first < 0x80) {
    const end = pos + 2 + first;
    return end > limit ? notCms() : { tag, constructed, start: pos + 2, end };
  }
  const count = first & 0x7f;
  if (count > 4 || pos + 2 + count > limit) notCms();
  let length = 0;
  for (let i = 0; i < count; i += 1) length = length * 256 + (bytes[pos + 2 + i] ?? notCms());
  const end = pos + 2 + count + length;
  return end > limit ? notCms() : { tag, constructed, start: pos + 2 + count, end };
}

/** Children of a constructed TLV and the position right after it (after the end-of-contents octets if indefinite). */
function children(bytes: Uint8Array, parent: Tlv, limit: number, depth: number): { items: Tlv[]; after: number } {
  if (depth > MAX_DEPTH || !parent.constructed) notCms();
  const items: Tlv[] = [];
  const stop = parent.end ?? limit;
  let pos = parent.start;
  for (;;) {
    if (parent.end === null && bytes[pos] === 0 && bytes[pos + 1] === 0) return { items, after: pos + 2 };
    if (pos === parent.end) return { items, after: pos };
    const child = readTlv(bytes, pos, stop);
    items.push(child);
    pos = child.end ?? children(bytes, child, stop, depth + 1).after;
  }
}

function sameBytes(bytes: Uint8Array, tlv: Tlv, expected: Uint8Array): boolean {
  return tlv.end !== null && tlv.end - tlv.start === expected.length && expected.every((byte, i) => bytes[tlv.start + i] === byte);
}

function octets(bytes: Uint8Array, tlv: Tlv, limit: number, depth: number, out: Uint8Array[]): void {
  if ((tlv.tag & 0xdf) !== 0x04) notCms();
  if (!tlv.constructed) {
    out.push(bytes.subarray(tlv.start, tlv.end ?? notCms()));
    return;
  }
  for (const part of children(bytes, tlv, limit, depth).items) octets(bytes, part, tlv.end ?? limit, depth + 1, out);
}

function unwrapCms(bytes: Uint8Array): Uint8Array {
  const limit = bytes.byteLength;
  const contentInfo = readTlv(bytes, 0, limit);
  if (contentInfo.tag !== 0x30) notCms();
  const [type, wrapped] = children(bytes, contentInfo, limit, 0).items;
  if (!type || type.tag !== 0x06 || !sameBytes(bytes, type, SIGNED_DATA_OID) || !wrapped || wrapped.tag !== 0xa0) notCms();
  const [signedData] = children(bytes, wrapped, limit, 1).items;
  if (!signedData || signedData.tag !== 0x30) notCms();
  const encap = children(bytes, signedData, limit, 2).items[2];
  if (!encap || encap.tag !== 0x30) notCms();
  const explicit = children(bytes, encap, limit, 3).items[1];
  if (!explicit) return fail({ kind: "invalid_zfo", message: "SignedData has no encapsulated content" });
  if (explicit.tag !== 0xa0) notCms();
  const [content] = children(bytes, explicit, limit, 4).items;
  if (!content) return fail({ kind: "invalid_zfo", message: "SignedData has no encapsulated content" });
  const parts: Uint8Array[] = [];
  octets(bytes, content, limit, 5, parts);
  return parts.length === 1 ? (parts[0] ?? notCms()) : Buffer.concat(parts);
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
    decoded.push({ original, mimeType: field(node, "dmMimeType") ?? null, bytes: Buffer.from(encoded, "base64") });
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
