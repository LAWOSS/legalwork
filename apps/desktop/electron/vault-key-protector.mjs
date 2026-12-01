/**
 * Seals the server's vault keys with Electron safeStorage (macOS Keychain, Windows DPAPI, Linux libsecret),
 * so a copy of the profile directory, such as a backup, does not carry a usable key.
 * Returns undefined where safeStorage would store the key in plain text (Linux basic_text backend).
 * @param {Pick<typeof import('electron').safeStorage, 'isEncryptionAvailable' | 'encryptString' | 'decryptString' | 'getSelectedStorageBackend'>} safeStorage
 * @param {NodeJS.Platform} [platform]
 */
export function vaultKeyProtector(safeStorage, platform = process.platform) {
  if (!safeStorage.isEncryptionAvailable()) return undefined;
  if (platform === "linux" && safeStorage.getSelectedStorageBackend() === "basic_text") return undefined;
  return {
    encrypt: (plain) => safeStorage.encryptString(plain.toString("base64")),
    decrypt: (sealed) => Buffer.from(safeStorage.decryptString(sealed), "base64"),
  };
}
