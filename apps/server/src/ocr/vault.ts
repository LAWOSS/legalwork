import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";
import { ApiError } from "../errors.js";
import { VaultKeyUnavailable, settleVaultKey, vaultKey } from "../lawoss/vault-key.js";

const credential = z.string().min(1);
const records = z.record(z.string(), credential);
const locks = new Map<string, Promise<unknown>>();
export async function vaultLock<T>(key: string, operation: () => Promise<T>): Promise<T> {
  const pending = (locks.get(key) ?? Promise.resolve()).catch(() => undefined).then(operation);
  locks.set(key, pending);
  try { return await pending; } finally { if (locks.get(key) === pending) locks.delete(key); }
}
const AAD = "legalwork-ocr-secrets-v1";
const absent = (error: unknown) => error instanceof Error && "code" in error && error.code === "ENOENT";
export class OcrVault {
  /** `label` names the keys in the message when the file cannot be opened. */
  constructor(readonly path: string, private readonly label = "OCR") {}
  // 🟡 LAWOSS: kľúč trezoru zapečatený v Kľúčenke (lawoss/vault-key.ts)
  private keyFailure = (error: unknown): never => { throw error instanceof VaultKeyUnavailable ? this.unreadable() : error; };
  private unreadable() { return new ApiError(500, "ocr_keys_unreadable", `Saved ${this.label} keys could not be opened. Restore the app encryption key before reconnecting.`); }
  private async key() { return vaultKey(this.path, AAD, { create: true }).catch(this.keyFailure); }
  private async all(): Promise<z.infer<typeof records>> {
    await settleVaultKey(this.path, AAD).catch(this.keyFailure); // 🟡 LAWOSS
    let data: Buffer;
    try { data = await readFile(this.path); } catch (error) { if (absent(error)) return {}; throw error; }
    try {
      const decipher = createDecipheriv("aes-256-gcm", await this.key(), data.subarray(0, 12));
      decipher.setAAD(Buffer.from(AAD));
      decipher.setAuthTag(data.subarray(12, 28));
      return records.parse(JSON.parse(Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString()));
    } catch {
      throw this.unreadable();
    }
  }
  async get(id: string) { return (await this.all())[id]; }
  async set(id: string, value?: string) {
    return vaultLock(this.path, async () => {
      const all = await this.all();
      if (value) all[id] = value; else delete all[id];
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", await this.key(), iv);
      cipher.setAAD(Buffer.from(AAD));
      const ciphertext = Buffer.concat([cipher.update(JSON.stringify(all)), cipher.final()]);
      const temporary = `${this.path}.${randomUUID()}.tmp`;
      await writeFile(temporary, Buffer.concat([iv, cipher.getAuthTag(), ciphertext]), { mode: 0o600 });
      await rename(temporary, this.path);
    });
  }
}
