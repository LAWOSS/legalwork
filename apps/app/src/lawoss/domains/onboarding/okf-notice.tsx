/** Oznámenie OKF so zoznamom súborov (R3); spoločné pre „Toto som našiel“, „Začať nanovo“ a formulár klienta. */
import type { FoundTextKey } from "./found-text";

type Text = (key: FoundTextKey, params?: Record<string, string | number>) => string;

// `.opencode/` so skillmi klienta pribudne tiež; test pred spustením alfy 12. 11. 2026 ho v zozname nenašiel.
// Zoznam musí sedieť s tým, čo šablóny klienta naozaj zapíšu (`lawoss/okf/src/templates.ts`, `core.ts`, `profile.ts`);
// skúška 30. 11. 2026 našla na disku päť súborov a osem priečinkov, ktoré tu chýbali. `matter.md` a `_STATUS.md`
// vznikajú až v priečinku prípadu.
export const OKF_FILES = ["AGENTS.md", "CLAUDE.md", "client.md", "index.md", "MEMORY.md", "VSTUPY.md", "KOMUNIKACNE-KANALY.md", "PRACOVNY-PROFIL.md",
  "memory/", "Spisy/", "00_Na_zatriedenie/", "01_Podklady/", "02_Resers/", "03_Drafty/", "04_Vystupy/", "05_Komunikacia/", ".opencode/", "matter.md", "_STATUS.md"];

/** Veta oznámenia musí byť viditeľná pri každej odpovedi, ktorá ho berie na vedomie; zoznam súborov je zbalený. */
export function OkfNotice({ text }: { text: Text }) {
  return (
    <>
      <p className="text-muted-foreground">{text("okfNotice")}</p>
      <details className="text-sm">
        <summary className="cursor-pointer font-medium">{text("filesTitle")}</summary>
        <p className="mt-1">{OKF_FILES.join(", ")}</p>
        <p className="mt-1 text-muted-foreground">{text("filesHidden")}</p>
      </details>
    </>
  );
}
