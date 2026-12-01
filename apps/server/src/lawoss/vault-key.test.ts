import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OAuthVault } from "../file-storage/oauth/vault.js";
import { OcrVault } from "../ocr/vault.js";
import { type VaultKeyProtector, sealedKeyPath, setVaultKeyProtector } from "./vault-key.js";

const entry = { parse: (value: unknown) => String(value), safeParse: (value: unknown) => ({ success: true as const, data: String(value) }) };

function keychain(secret = randomBytes(32)): VaultKeyProtector & { calls: number } {
  const state = { calls: 0 };
  return {
    get calls() { return state.calls; },
    encrypt(plain) {
      state.calls++;
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", secret, iv);
      const body = Buffer.concat([cipher.update(plain), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), body]);
    },
    decrypt(sealed) {
      state.calls++;
      const decipher = createDecipheriv("aes-256-gcm", secret, sealed.subarray(0, 12));
      decipher.setAuthTag(sealed.subarray(12, 28));
      return Buffer.concat([decipher.update(sealed.subarray(28)), decipher.final()]);
    },
  };
}

function opensWith(vaultPath: string, key: Buffer, aad: string) {
  const data = readFileSync(vaultPath);
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, data.subarray(0, 12));
    decipher.setAAD(Buffer.from(aad));
    decipher.setAuthTag(data.subarray(12, 28));
    Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]);
    return true;
  } catch { return false; }
}

let dir: string;
let vaultPath: string;
const savedEnvironmentKey = process.env.LEGALWORK_ENCRYPTION_KEY;
beforeEach(() => {
  delete process.env.LEGALWORK_ENCRYPTION_KEY;
  dir = mkdtempSync(join(tmpdir(), "vault-key-"));
  vaultPath = join(dir, "storage-oauth.vault");
});
afterEach(() => {
  setVaultKeyProtector(undefined);
  if (savedEnvironmentKey === undefined) delete process.env.LEGALWORK_ENCRYPTION_KEY; else process.env.LEGALWORK_ENCRYPTION_KEY = savedEnvironmentKey;
  rmSync(dir, { recursive: true, force: true });
});

describe("vault key without a protector", () => {
  test("keeps the plain key file next to the vault", async () => {
    await new OAuthVault(vaultPath).setEntry("box", entry, "secret");
    expect(existsSync(`${vaultPath}.key`)).toBe(true);
    expect(existsSync(sealedKeyPath(vaultPath))).toBe(false);
    expect(await new OAuthVault(vaultPath).getEntry("box", entry)).toBe("secret");
  });

  test("refuses to replace a sealed key it cannot open", async () => {
    setVaultKeyProtector(keychain());
    await new OAuthVault(vaultPath).setEntry("box", entry, "secret");
    setVaultKeyProtector(undefined);
    await expect(new OAuthVault(vaultPath).getEntry("box", entry)).rejects.toMatchObject({ code: "storage_signin_unreadable" });
    await expect(new OAuthVault(vaultPath).setEntry("other", entry, "x")).rejects.toMatchObject({ code: "storage_signin_unreadable" });
    expect(existsSync(`${vaultPath}.key`)).toBe(false);
  });
});

describe("vault key sealed by the OS key store", () => {
  test("a new vault never writes a plain key", async () => {
    setVaultKeyProtector(keychain());
    await new OAuthVault(vaultPath).setEntry("box", entry, "secret");
    expect(existsSync(`${vaultPath}.key`)).toBe(false);
    expect(await new OAuthVault(vaultPath).getEntry("box", entry)).toBe("secret");
  });

  test("migrates a plain key, rotates it and deletes the plain file", async () => {
    await new OAuthVault(vaultPath).setEntry("box", entry, "secret");
    const oldKey = readFileSync(`${vaultPath}.key`);
    setVaultKeyProtector(keychain());
    expect(await new OAuthVault(vaultPath).getEntry("box", entry)).toBe("secret");
    expect(existsSync(`${vaultPath}.key`)).toBe(false);
    expect(opensWith(vaultPath, oldKey, "legalwork-storage-oauth-v1")).toBe(false);
    expect(readFileSync(sealedKeyPath(vaultPath)).includes(oldKey.toString("base64"))).toBe(false);
  });

  test("finishes a migration interrupted after the sealed key was written", async () => {
    await new OAuthVault(vaultPath).setEntry("box", entry, "secret");
    const protector = keychain();
    const next = randomBytes(32);
    writeFileSync(sealedKeyPath(vaultPath), JSON.stringify({ version: 1, sealed: Buffer.from(await protector.encrypt(next)).toString("base64") }));
    setVaultKeyProtector(protector);
    expect(await new OAuthVault(vaultPath).getEntry("box", entry)).toBe("secret");
    expect(opensWith(vaultPath, next, "legalwork-storage-oauth-v1")).toBe(true);
    expect(existsSync(`${vaultPath}.key`)).toBe(false);
  });

  test("keeps the plain key when the vault opens with neither key", async () => {
    await new OAuthVault(vaultPath).setEntry("box", entry, "secret");
    writeFileSync(`${vaultPath}.key`, randomBytes(32));
    setVaultKeyProtector(keychain());
    await expect(new OAuthVault(vaultPath).getEntry("box", entry)).rejects.toMatchObject({ code: "storage_signin_unreadable" });
    expect(existsSync(`${vaultPath}.key`)).toBe(true);
  });

  test("concurrent readers during migration all see the entry", async () => {
    await new OAuthVault(vaultPath).setEntry("box", entry, "secret");
    setVaultKeyProtector(keychain());
    const vault = new OAuthVault(vaultPath);
    const values = await Promise.all(Array.from({ length: 12 }, () => vault.getEntry("box", entry)));
    expect(values.every((value) => value === "secret")).toBe(true);
  });

  test("a different OS key store cannot open the vault", async () => {
    setVaultKeyProtector(keychain());
    await new OAuthVault(vaultPath).setEntry("box", entry, "secret");
    setVaultKeyProtector(keychain());
    await expect(new OAuthVault(vaultPath).getEntry("box", entry)).rejects.toMatchObject({ code: "storage_signin_unreadable" });
  });

  test("the OCR vault migrates the same way", async () => {
    const ocrPath = join(dir, "keys.vault");
    await new OcrVault(ocrPath).set("mistral", "api-key");
    setVaultKeyProtector(keychain());
    expect(await new OcrVault(ocrPath).get("mistral")).toBe("api-key");
    expect(existsSync(`${ocrPath}.key`)).toBe(false);
    expect(existsSync(sealedKeyPath(ocrPath))).toBe(true);
  });

  test("LEGALWORK_ENCRYPTION_KEY still takes precedence", async () => {
    process.env.LEGALWORK_ENCRYPTION_KEY = "explicit";
    const protector = keychain();
    setVaultKeyProtector(protector);
    await new OAuthVault(vaultPath).setEntry("box", entry, "secret");
    expect(protector.calls).toBe(0);
    expect(existsSync(sealedKeyPath(vaultPath))).toBe(false);
  });
});
