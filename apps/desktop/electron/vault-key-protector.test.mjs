import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { vaultKeyProtector } from "./vault-key-protector.mjs";

const fakeSafeStorage = ({ available = true, backend = "gnome_libsecret" } = {}) => ({
  isEncryptionAvailable: () => available,
  getSelectedStorageBackend: () => backend,
  encryptString: (text) => Buffer.from(`sealed:${Buffer.from(text).toString("hex")}`),
  decryptString: (buffer) => Buffer.from(buffer.toString().slice("sealed:".length), "hex").toString(),
});

test("round-trips a 32-byte key through safeStorage", async () => {
  const protector = vaultKeyProtector(fakeSafeStorage(), "darwin");
  const key = randomBytes(32);
  const sealed = await protector.encrypt(key);
  assert.equal(sealed.includes(key), false);
  assert.deepEqual(await protector.decrypt(sealed), key);
});

test("is absent when the OS key store is unavailable", () => {
  assert.equal(vaultKeyProtector(fakeSafeStorage({ available: false }), "darwin"), undefined);
});

test("is absent on Linux when safeStorage falls back to plain text", () => {
  assert.equal(vaultKeyProtector(fakeSafeStorage({ backend: "basic_text" }), "linux"), undefined);
  assert.notEqual(vaultKeyProtector(fakeSafeStorage(), "linux"), undefined);
});
