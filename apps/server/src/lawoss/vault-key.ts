import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, unlink, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";

/** Wraps a vault key with an OS-held secret (Electron safeStorage: macOS Keychain, Windows DPAPI, libsecret). */
export type VaultKeyProtector = {
  encrypt(plain: Buffer): Buffer | Promise<Buffer>;
  decrypt(sealed: Buffer): Buffer | Promise<Buffer>;
};

export class VaultKeyUnavailable extends Error {
  constructor(readonly reason: "missing" | "protector_missing" | "unreadable") {
    super(`Vault key ${reason}`);
    this.name = "VaultKeyUnavailable";
  }
}

let protector: VaultKeyProtector | undefined;
export function setVaultKeyProtector(next: VaultKeyProtector | undefined) { protector = next; }

const KEY_BYTES = 32;
const sealedFile = z.object({ version: z.literal(1), sealed: z.string().min(1) }).strict();
const absent = (error: unknown) => error instanceof Error && "code" in error && error.code === "ENOENT";
const plainKeyPath = (vaultPath: string) => `${vaultPath}.key`;
export const sealedKeyPath = (vaultPath: string) => `${vaultPath}.key.safe`;

async function readOptional(path: string) {
  try { return await readFile(path); } catch (error) { if (absent(error)) return undefined; throw error; }
}

async function writeAtomic(path: string, data: Buffer | string) {
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    await writeFile(temporary, data, { mode: 0o600 });
    await rename(temporary, path);
  } finally { await rm(temporary, { force: true }); }
}

async function unseal(active: VaultKeyProtector, raw: Buffer) {
  try {
    const parsed = sealedFile.parse(JSON.parse(raw.toString("utf8")));
    const key = await active.decrypt(Buffer.from(parsed.sealed, "base64"));
    if (key.length !== KEY_BYTES) throw new Error("length");
    return key;
  } catch { throw new VaultKeyUnavailable("unreadable"); }
}

async function seal(active: VaultKeyProtector, vaultPath: string, key: Buffer) {
  const sealed = await active.encrypt(key);
  if (!(await active.decrypt(sealed)).equals(key)) throw new VaultKeyUnavailable("unreadable");
  await writeAtomic(sealedKeyPath(vaultPath), JSON.stringify({ version: 1, sealed: sealed.toString("base64") }));
}

function open(data: Buffer, key: Buffer, aad: string) {
  const decipher = createDecipheriv("aes-256-gcm", key, data.subarray(0, 12));
  decipher.setAAD(Buffer.from(aad));
  decipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]);
}

function close(plain: Buffer, key: Buffer, aad: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(aad));
  const ciphertext = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]);
}

/**
 * Moves a vault from a plain key file to a protector-sealed key. The key is rotated, so a backup holding
 * the old plain key cannot open the vault written afterwards. Every step is safe to repeat after a crash:
 * the plain key is deleted only once the vault opens with the sealed key.
 */
async function migrate(active: VaultKeyProtector, vaultPath: string, aad: string, plain: Buffer) {
  const existing = await readOptional(sealedKeyPath(vaultPath));
  const next = existing === undefined ? randomBytes(KEY_BYTES) : await unseal(active, existing);
  if (existing === undefined) await seal(active, vaultPath, next);
  const data = await readOptional(vaultPath);
  if (data !== undefined) {
    let opensWithNext = true;
    try { open(data, next, aad); } catch { opensWithNext = false; }
    if (!opensWithNext) {
      let content: Buffer;
      try { content = open(data, plain, aad); } catch { throw new VaultKeyUnavailable("unreadable"); }
      await writeAtomic(vaultPath, close(content, next, aad));
    }
  }
  await unlink(plainKeyPath(vaultPath)).catch((error) => { if (!absent(error)) throw error; });
}

const migrations = new Map<string, Promise<void>>();

/** Completes a pending migration before the vault file is read, so readers never see a half-rotated vault. */
export async function settleVaultKey(vaultPath: string, aad: string) {
  const active = protector;
  if (active === undefined || process.env.LEGALWORK_ENCRYPTION_KEY) return;
  const pending = migrations.get(vaultPath);
  if (pending) return pending;
  const run = (async () => {
    const plain = await readOptional(plainKeyPath(vaultPath));
    if (plain !== undefined) await migrate(active, vaultPath, aad, plain);
  })();
  migrations.set(vaultPath, run);
  try { await run; } finally { migrations.delete(vaultPath); }
}

async function createOnce(path: string, data: Buffer | string) {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  try { await writeFile(path, data, { flag: "wx", mode: 0o600 }); }
  catch (error) { if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error; }
}

/** The 32-byte key of the vault at `vaultPath`. Throws VaultKeyUnavailable instead of replacing a key it cannot read. */
export async function vaultKey(vaultPath: string, aad: string, options: { create: boolean }): Promise<Buffer> {
  const fromEnvironment = process.env.LEGALWORK_ENCRYPTION_KEY;
  if (fromEnvironment) return createHash("sha256").update(fromEnvironment).digest();
  const active = protector;
  if (active === undefined) {
    if (await readOptional(sealedKeyPath(vaultPath)) !== undefined) throw new VaultKeyUnavailable("protector_missing");
    const plain = await readOptional(plainKeyPath(vaultPath));
    if (plain !== undefined) return plain;
    if (!options.create) throw new VaultKeyUnavailable("missing");
    await createOnce(plainKeyPath(vaultPath), randomBytes(KEY_BYTES));
    return readFile(plainKeyPath(vaultPath));
  }
  await settleVaultKey(vaultPath, aad);
  const sealed = await readOptional(sealedKeyPath(vaultPath));
  if (sealed !== undefined) return unseal(active, sealed);
  if (!options.create) throw new VaultKeyUnavailable("missing");
  const key = randomBytes(KEY_BYTES);
  const wrapped = await active.encrypt(key);
  await createOnce(sealedKeyPath(vaultPath), JSON.stringify({ version: 1, sealed: wrapped.toString("base64") }));
  return unseal(active, await readFile(sealedKeyPath(vaultPath)));
}
