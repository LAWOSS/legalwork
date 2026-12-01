# Zápis do L1 a L3: schvaľuje advokát, nie agent

Jadro stojí na tom, že **agent smie navrhnúť, človek schvaľuje**. Zápis do vrstvy
kancelárie (L1), do vrstvy práva (L3) a mazanie záznamu potrebujú schválenie
advokáta.

## Čo sa zmenilo 1. 12. 2026 (koord. #115)

Do 1. 12. 2026 CLI uznalo ako schválenie dve veci:

- meno v prepínači `--approve-as`,
- trvalé poverenie v `Office/okf.config` (`standing_authorization`, `expires_at`,
  `scope`, `reason`).

Obe sú text, ktorý vie vyrobiť ktokoľvek, kto spúšťa príkazy. CLI `okf-memory` je
pribalené v skille `/okf-pamat` a agent ho spúšťa sám. V režime bez kariet (YOLO)
si tak agent vedel zapísať poučenie do L1 s riadkom „schválil <ľubovoľné meno>“
alebo si najprv napísať poverenie do `okf.config`. Audit tvrdil schválenie
advokáta, ktoré nikdy nenastalo.

Odteraz:

- `okf-memory write … --approve-as …` skončí kódom 2 a nezapíše nič, ani do L2.
- `okf-memory write … --apply` pri zázname L1/L3 skončí kódom 1 a nezapíše nič.
  Bez `--apply` ukáže náhľad s vetou, že zápis vyžaduje schválenie advokáta.
- Trvalé poverenie v `okf.config` sa nepoužíva. `validate` pri ňom hlási
  `WARNING STANDING_AUTH_DISABLED` (pri nečitateľnom alebo neúplnom poverení
  `STANDING_AUTH_INVALID`). Ostatné nastavenia v `okf.config` (`client_path`,
  `lawyer_name`, prah mien) platia ďalej.
- Knižnica: `applyRecordWrite(dir, diff, undefined)` je zápis bez schválenia.
  Symbol `STANDING` a funkcia `standingApproval` zanikli. Schválenie (`Approval`)
  odovzdáva len hostiteľ v procese (`writeRecord(dir, text, { approval })`), a to
  iba keď ho získal od advokáta mimo dosahu agenta. Z argumentov CLI ani zo súboru
  nikdy nepochádza.

## Čo má agent robiť

V LAWOSS pošle záznam L1 alebo L3 nástrojom `lawoss_office_memory_write` (koord. #115, časť B).
Server pripraví náhľad, advokát ho uvidí na karte s vlastným povolením
`lawoss_office_memory_approve`, ktorá sa pýta vždy, aj v YOLO a nad `*` allow, a bez
voľby „povoliť pre chat“. Až po schválení server zapíše záznam do `Office/` praxe
z profilu a do histórie pridá „schválil <meno advokáta z profilu LAWOSS>“. Meno agent
nezadáva a nástroj ho ani neprijme. Zápis do iného `Office/` než kancelárie praxe,
iná vrstva a mazanie sa odmietnu.

Mimo LAWOSS návrh priprav bez `--apply`, ukáž advokátovi diff a nezapisuj ho iným
spôsobom (editorom, `node -e`, kópiou CLI).

## Čo ostáva otvorené

- **Priame úpravy súborov.** Kto má prístup k disku (aj agent v YOLO), môže súbory
  v `Office/memory/` upraviť editorom vrátane riadku „schválil“. Oprava zastavuje
  falošné schválenie cez oficiálne rozhranie, nie manipuláciu so súbormi.
- **Mazanie záznamu kancelárie** v appke nie je; CLI ho neposkytuje.

## Čo schválenie nikdy nevypína

| Brána | Prečo |
|---|---|
| Únik klientskych údajov do L3 | prameň s IČO klienta sa odmieta preto, že je to únik, nie pre chýbajúce schválenie |
| Atomicita Pravdy a Histórie | zmena Pravdy bez riadku histórie zostáva odmietnutá |
| Súbežný zápis nad starým stavom | `ConcurrentWriteError` platí ďalej |

## Odkazy

- Brána: [`src/write.ts`](src/write.ts) (`authorize`), [`src/cli.ts`](src/cli.ts) (`writeRecord`)
- Testy: [`tests/approve-as-forgery.test.ts`](tests/approve-as-forgery.test.ts),
  [`tests/standing-authorization.test.ts`](tests/standing-authorization.test.ts)
