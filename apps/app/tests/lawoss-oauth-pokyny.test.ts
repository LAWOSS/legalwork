import { describe, expect, test } from "bun:test";
import { t } from "@/i18n";
import { isOauthCode, knownOauthPrompt } from "../src/lawoss/providers/oauth-instructions";

describe("pokyny OAuth: kód verzus veta (živý test 30. 11. 2026)", () => {
  test("krátky kód sa dá kopírovať, aj s medzerou", () => {
    expect(isOauthCode("ABCD-1234")).toBe(true);
    expect(isOauthCode("1234 5678")).toBe(true);
    expect(isOauthCode("x9Fq2")).toBe(true);
  });
  test("anglická veta enginu nie je kód; prázdny text tiež nie", () => {
    expect(isOauthCode("Complete authorization in your browser. This window will close automatically.")).toBe(false);
    expect(isOauthCode("   ")).toBe(false);
  });
  test("známa výzva na vloženie kódu je preložená vo všetkých štyroch jazykoch", () => {
    const key = knownOauthPrompt("Paste the authorization code here: ");
    expect(key).toBe("providers.paste_code_here");
    expect(knownOauthPrompt("Some other provider hint")).toBeNull();
    if (!key) return;
    expect(t(key, "sk")).toBe("Autorizačný kód z prehliadača vložte nižšie.");
    expect(t(key, "cs")).toBe("Autorizační kód z prohlížeče vložte níže.");
    for (const locale of ["en", "de"] as const) expect(t(key, locale)).not.toContain("here:");
    expect(t("providers.authorization_code_required", "sk")).toBe("Vložte autorizačný kód.");
    expect(t("providers.code_copied", "cs")).toBe("Zkopírováno");
  });
});
