# Import marketplace z GitHubu

Otvoriť v LAWOSS: [Skills](legalwork://app/settings/workflows/skills), [Integrácie](legalwork://app/settings/extensions).

Okrem LAWOSS Marketplace môžete importovať aj iný marketplace vo formáte Claude, ktorý niekto zverejnil na GitHube. LAWOSS v ňom nemá prednastavenú žiadnu adresu. Adresu repozitára vám dá ten, kto marketplace spravuje.

## Import všetkých balíkov naraz

1. V **Skills** zvoľte **Importovať skills** a potom **Importovať z GitHubu**.
2. Vložte adresu repozitára. Ak máte použiť konkrétnu vetvu, pridajte ju za `/tree/`, napríklad `https://github.com/vlastnik/repozitar/tree/nazov-vetvy`.
3. Kliknite na **Skontrolujte pred importom**. LAWOSS stiahne jednu verziu repozitára a ukáže zoznam **Balíky v tomto marketplace**.
4. Zaškrtnite balíky, ktoré chcete. **Vybrať všetko** zaškrtne všetky. Kliknutím na názov balíka si zobrazíte jeho obsah a kontroly.
5. Kliknite na **Importovať vybrané (N)**. LAWOSS ukáže súhrn výberu. Ak niektoré balíky obsahujú časti, ktoré v LAWOSS nefungujú, potvrďte **Importovať len ich podporovaný obsah**.
6. Až tlačidlo **Importovať** balíky uloží. Každý balík sa pred uložením znova skontroluje.

Po dokončení vidíte pri každom balíku výsledok: **Importované**, **Už nainštalované**, **Neimportované** s dôvodom, alebo **Zlyhalo**. Chyba jedného balíka nezastaví ostatné. Import môžete kedykoľvek spustiť znova; balíky, ktoré už máte v rovnakej verzii, sa preskočia.

## Prihlásenie ku konektorom

Konektory z importovaných balíkov (MCP) zostanú vypnuté, kým sa k nim neprihlásite. V Integráciách nájdete konektor na karte **Nainštalované** a kliknite na **Prihlásiť sa**. Otvorí sa prihlasovacie okno poskytovateľa. Konektor používa váš vlastný účet u poskytovateľa; jeho podmienky a prípadné platené limity riešite s ním.

Známe konektory majú v LAWOSS čitateľný názov, napríklad **Salvia (SLV)** a **Sagasu**.

Súvisiace: [Integrácie](integracie.md), [Riešenie problémov](riesenie-problemov.md).
