import { expect, test } from "bun:test";
import { t } from "@/i18n";
import { scopeWindowTitle } from "../src/lawoss/domains/onboarding/window-title";

test("sprievodca nastaví titulok okna a pri odchode vráti predošlý (nie „Dnes“ počas nastavenia)", () => {
  const doc = { title: "Dnes" };
  const restore = scopeWindowTitle(doc, t("lawoss.shell.setup", "sk"));
  expect(doc.title).toBe("Prvé nastavenie");
  restore();
  expect(doc.title).toBe("Dnes");
  // Ak už titulok zmenila ďalšia stránka, obnovenie ho neprepíše.
  const again = scopeWindowTitle(doc, "Prvé nastavenie");
  doc.title = "Klient Novák · Prehľad";
  again();
  expect(doc.title).toBe("Klient Novák · Prehľad");
});
