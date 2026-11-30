# Lokálne overenie macOS ARM64

Pri zrušenom jobe otvor jeho detail a skontroluj pridelený runner, vykonané kroky a ich logy. Prázdny runner a žiadne kroky znamenajú, že GitHub produkt na tejto platforme netestoval. Ak sa niektorý krok spustil, najprv vyhodnoť jeho log.

## Príprava Macu

Použi Apple Silicon s Tart 2.42.0, Softnet 0.26.0 a prihláseným GitHub CLI s právom spravovať vyhradenú skupinu runnerov. Z overenej kópie tohto postupu vykonaj jednorazovú inštaláciu sieťového pomocníka. Inštalátor skontroluje SHA-256 pred nastavením oprávnení. Heslo správcu zostáva na počítači.

```sh
sudo /bin/sh scripts/ci/local-mac/install-softnet.sh
tart pull ghcr.io/cirruslabs/macos-sequoia-base@sha256:8386ef670c04b38e57bd0e97fe2cde6bc0598e1bcfba0212ecba1814e659a6b1
```

Skupina organizácie `lawoss-macos-isolated` povoľuje len repozitár LAWOSS a konkrétne skontrolované workflow súbory. V zozname povolených workflow použi úplný názov `Omni-Legal-Products/lawoss/.github/workflows/<súbor>@<presná revízia workflow>`. Pre opakovane volané workflow rozhoduje súbor, v ktorom je priamo definovaný job. Schválenie zdrojového kódu aj definície jobu skontroluj pred vytvorením runnera. Pri zmene definície treba preveriť novú revíziu. Predvolené oprávnenia ostatných runnerov spravuj samostatne.

Po každej zmene povolených workflow načítaj späť **obe** nastavenia skupiny. GitHub pri úprave skupiny môže vyprázdniť výber repozitárov. Prvý príkaz má ukázať schválené revízie, druhý jediný repozitár `Omni-Legal-Products/lawoss`.

```sh
gh api "orgs/Omni-Legal-Products/actions/runner-groups/$GROUP_ID" --jq '{visibility,restricted_to_workflows,selected_workflows}'
gh api "orgs/Omni-Legal-Products/actions/runner-groups/$GROUP_ID/repositories" --jq '{total_count,selected:[.repositories[].full_name]}'
```

## Prvá skúška

Po zaradení workflow do predvolenej vetvy spusti ručný workflow `macos-local-probe.yml` so vstupom `revision` nastaveným na celú skontrolovanú SHA. Pre prvú skúšku pred zlúčením môže existujúci ručný workflow na samostatnej vetve zavolať tú istú definíciu cez `uses` s jej presnou SHA. V oboch prípadoch porovnaj definíciu a referenciu na GitHube. V schválenej lokálnej kópii spusti:

```sh
gh api "repos/Omni-Legal-Products/lawoss/actions/runs/$RUN_ID/jobs" --jq '.jobs[] | {id,name,status,labels}'
python3 scripts/ci/local-mac/one-job.py "$JOB_ID" "$REVIEWED_SHA"
```

Skript pre jeden čakajúci job vytvorí čistý klon macOS 15, skontroluje architektúru a izoláciu, overí hash runnera a vyžiada jednorazovú registráciu. GitHub CLI zostáva na hostiteľovi. Skript po ukončení odstráni VM a uvoľní registráciu. Pri výpadku napájania skontroluj `tart list` a zoznam runnerov skupiny. Odstráň iba klon a registráciu identifikovanú číslom ukončeného jobu.

## Povinné kontroly PR

Pri skúške 30. 11. 2026 na PR 634 runner so zhodným štítkom job z udalosti `pull_request` nedostal, hoci skupina povoľovala workflow na testovacej merge SHA. Pravdepodobná príčina: referencia workflow takého jobu je `refs/pull/<číslo>/merge` a zoznam povolených workflow prijíma len vetvy, tagy a SHA, ktoré na nich ležia. Povinné macOS kontroly sa preto púšťajú ručným behom toho istého workflow na vetve PR. Kontroly sa pripíšu k hlave vetvy pod pôvodnými názvami.

Ruleset `dev` vyžaduje z macOS len `legalwork-tests (macos-15)`. Na zlúčenie preto stačí `ci-tests.yml` a job `legalwork-tests`; balenie a runtime na macOS sú voliteľné.

1. Over vlastný repozitár na oboch stranách PR a aktuálnu hlavu vetvy. Vetva musí obsahovať celý aktuálny `dev`, inak hlava nezodpovedá testovaciemu merge commitu a skript job odmietne. Schváľ obsah testovaného stromu a samotné workflow. Hlavu zisti cez `gh api repos/Omni-Legal-Products/lawoss/pulls/$PR --jq .head.sha`.
2. Do povolených workflow skupiny pridaj `ci-tests.yml` s touto presnou SHA hlavy a načítaj späť obe nastavenia skupiny. Pre voliteľné balenie pridaj aj `ci-desktop-packaging.yml` a `sandbox-runtime.yml`.
3. Nastav premennú repozitára `LAWOSS_LOCAL_MAC_SHA` na tú istú SHA. Koordinuj hodnotu s inými operátormi.
4. Spusti ručný beh na vetve PR bez vstupov: `gh workflow run ci-tests.yml --ref $BRANCH`, pre voliteľné balenie aj `gh workflow run ci-desktop-packaging.yml --ref $BRANCH`. Výber sa týka jobu `legalwork-tests` a pri balení zostavenia sandbox runtime a `package-smoke` pre macOS ARM64. Skript prijme job len z workflow, ku ktorému jeho druh patrí. Ostatné joby bežia na hostovaných runneroch ako pri PR. Pokračuj len ak GitHub pri macOS jobe zobrazí štítok s testovanou SHA, číslom behu, pokusom a druhom jobu.
5. Spusti vyššie uvedený skript pre konkrétne ID jobu a SHA hlavy. Pri ďalšom jobe použi nový klon; `package-smoke` čaká na runtime, preto najprv obslúž job runtime. Zmena hlavy alebo posun `dev` vyžaduje nové overenie.
6. Po skončení odstráň premennú, ak stále obsahuje tvoju SHA, a zo skupiny vyber pridané položky. Bez zhodnej hodnoty workflow používa bežný GitHub runner.
7. Do výsledku uveď URL jobu, hlavu, pokus, priradený runner, vykonané kroky a výsledok. Zlúčenie vyžaduje úspech povinných kontrol na GitHube pri aktuálnej hlave PR. Pri zlyhaní produktu uchovaj prvý zlyhaný krok a oprav potvrdenú príčinu. Produkčné podpisovanie má vlastný postup.

Pri správe vykonávaj hostiteľský skript zo skontrolovanej kópie infraštruktúry. Kód kandidáta sa spúšťa v hosťovi. Klientske priečinky, hostiteľské prihlasovacie údaje a podpisové identity do VM nepatria.

Pri spustení cez `tart exec` hosť používa neinteraktívny shell. Príprava aj štart runnera preto nastavujú systémovú cestu vrátane `/sbin` a `/usr/sbin`. Ak v logu chýba `mount` alebo `route`, skontroluj verziu hostiteľského skriptu. Registrácia runnera nasleduje až po kontrole zdieľaných diskov, podpisových identít a sieťovej izolácie.
