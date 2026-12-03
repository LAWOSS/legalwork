/**
 * Pokyny OAuth z enginu sú anglické vety alebo krátky kód (živý test 30. 11. 2026). Krátky kód sa dá skopírovať;
 * veta ako „Complete authorization in your browser…“ kódom nie je, dialóg namiesto nej ukáže preložený text.
 */

/** Dĺžka, nad ktorú sa text s medzerou už nepovažuje za kód (napr. „1234 5678“ kódom ostáva). */
const CODE_MAX_WITH_SPACE = 20;

/** Krátky kód na skopírovanie, nie veta. */
export function isOauthCode(text: string): boolean {
  const value = text.trim();
  if (!value) return false;
  return !(/\s/.test(value) && value.length > CODE_MAX_WITH_SPACE);
}

/** Známe anglické vety enginu; kľúč prekladu sa vyberie podľa nich, ostatné pokyny ostanú ako sú. */
const KNOWN_PROMPTS: readonly { pattern: RegExp; key: "providers.paste_code_here" }[] = [
  { pattern: /^paste the authorization code here:?$/i, key: "providers.paste_code_here" },
];

/** Kľúč prekladu pre známu vetu pokynu, inak `null` (text sa ukáže tak, ako ho poslal poskytovateľ). */
export function knownOauthPrompt(text: string): "providers.paste_code_here" | null {
  const value = text.trim();
  return KNOWN_PROMPTS.find((prompt) => prompt.pattern.test(value))?.key ?? null;
}
