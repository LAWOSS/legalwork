# Import marketplace z GitHubu

Otevřít v LAWOSS: [Skills](legalwork://app/settings/workflows/skills), [Integrace](legalwork://app/settings/extensions).

Kromě LAWOSS Marketplace můžete importovat i jiný marketplace ve formátu Claude, který někdo zveřejnil na GitHubu. LAWOSS v něm žádnou adresu nemá přednastavenou. Adresu repozitáře vám dá ten, kdo marketplace spravuje.

## Import všech balíčků najednou

1. V **Skills** zvolte **Importovat skills** a potom **Importovat z GitHubu**.
2. Vložte adresu repozitáře. Pokud máte použít konkrétní větev, přidejte ji za `/tree/`, například `https://github.com/vlastnik/repozitar/tree/nazev-vetve`.
3. Klikněte na **Zkontrolujte před importem**. LAWOSS stáhne jednu verzi repozitáře a ukáže seznam **Balíčky v tomto marketplace**.
4. Zaškrtněte balíčky, které chcete. **Vybrat vše** zaškrtne všechny. Kliknutím na název balíčku si zobrazíte jeho obsah a kontroly.
5. Klikněte na **Importovat vybrané (N)**. LAWOSS ukáže souhrn výběru. Pokud některé balíčky obsahují části, které v LAWOSS nefungují, potvrďte **Importovat jen jejich podporovaný obsah**.
6. Teprve tlačítko **Importovat** balíčky uloží. Každý balíček se před uložením znovu zkontroluje.

Po dokončení vidíte u každého balíčku výsledek: **Importováno**, **Už nainstalováno**, **Neimportováno** s důvodem, nebo **Selhalo**. Chyba jednoho balíčku nezastaví ostatní. Import můžete kdykoli spustit znovu; balíčky, které už máte ve stejné verzi, se přeskočí.

## Přihlášení ke konektorům

Konektory z importovaných balíčků (MCP) zůstanou vypnuté, dokud se k nim nepřihlásíte. V Integracích najdete konektor na kartě **Nainstalované** a klikněte na **Přihlásit se**. Otevře se přihlašovací okno poskytovatele. Konektor používá váš vlastní účet u poskytovatele; jeho podmínky a případné placené limity řešíte s ním.

Známé konektory mají v LAWOSS čitelný název, například **Salvia (SLV)** a **Sagasu**.

Související: [Integrace](integracie.md), [Řešení problémů](riesenie-problemov.md).
