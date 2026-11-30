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

Pri [skúške na PR 634](https://github.com/Omni-Legal-Products/lawoss/pull/634#issuecomment-7287716342) GitHub nepridelil job z udalosti `pull_request` pripravenému runneru. [GitHub pri vyhodnotení povinných kontrol](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks#checks-from-some-workflow-jobs-are-not-evaluated) prijíma udalosť `push`. Ručný `workflow_dispatch` na vetve PR slúži na diagnostiku. Ani úspešný ručný výsledok nesplní povinnú kontrolu.

1. V existujúcom PR z repozitára LAWOSS do jeho vetvy `dev` priprav nový commit v lokálnej vetve. Over celý strom, definície workflow, aktuálnosť voči `dev` a presný commit cez `git rev-parse HEAD`. Skoordinuj `LAWOSS_LOCAL_MAC_SHA` s ostatnými operátormi. Nastav ju na schválenú SHA **pred pushom na skutočnú vetvu PR** a ponechaj ju nastavenú až do ukončenia overenia. Pushni túto hlavu a over zhodu cez `gh api "repos/Omni-Legal-Products/lawoss/pulls/$PR" --jq .head.sha`. Pri bežnom PR bez tejto voľby vykonajú pôvodné workflow pôvodné testy. Pri bežnom pushi do `dev` sa balenie pri zmenách len v `docs/**` alebo `progress.txt` vynechá.
2. **Pred vytvorením technickej vetvy** na tejto hlave over rozhodnutie „Kontroly prevezme zamknutá vetva PR“ v oboch workflow. Na PR musí stav zlúčenia čakať na `legalwork-tests (ubuntu-latest)`, `legalwork-tests (macos-15)`, `Package and launch (ubuntu-latest)` a `Package and launch (windows-2022)`. Porovnaj zoznam povinných mien v `gh api repos/Omni-Legal-Products/lawoss/rules/branches/dev` s už vykázanými výsledkami `gh pr checks "$PR" --required --repo Omni-Legal-Products/lawoss --json name,event,state,link`. Pri týchto štyroch menách nesmie byť na novej hlave ani záznam `SKIPPED`. Pri preskočenej nerozbalenej matici GitHub už v LAWOSS uviedol mená [legalwork-tests](https://github.com/Omni-Legal-Products/lawoss/actions/runs/46091024423/job/140811754155) a [Package and launch s nerozbalenou šablónou](https://github.com/Omni-Legal-Products/lawoss/actions/runs/46509630528/job/142180881577). Kontrola `i18n-audit` patrí pôvodnému PR. Ak oba behy nezvolili rovnaký zdroj, pred vytvorením technickej vetvy prever ich hlavu a výsledky. Až po tejto kontrole vytvor z vlastného prihláseného účtu vetvu `ci/local-macos/pr-<číslo>/<40-znaková-SHA>` na tom istom commite.
3. Na GitHube zapni ochranu tejto konkrétnej vetvy s `lock_branch` a `enforce_admins`. Nechaj vypnuté mazanie a force push. Z dôveryhodnej kópie spusti `python3 scripts/ci/local-mac/one-job.py --check-branch "$BRANCH" "$REVIEWED_SHA"`. Overí aktuálny PR, základ, ochranu a výslednú SHA zamknutej vetvy. Až po úspechu pridaj do skupiny položky pre potrebné súbory na **úplnej referencii tejto jednej vetvy** `Omni-Legal-Products/lawoss/.github/workflows/<súbor>@refs/heads/$BRANCH`. Pre `tests` ide o `ci-tests.yml`, pre `runtime` o `sandbox-runtime.yml` a pre `package`, `ram` a `isir` o `ci-desktop-packaging.yml`. Zachovaj predchádzajúce schválené položky a over výber jediného repozitára podľa postupu vyššie. [GitHub dokumentuje väzbu na workflow, v ktorom je job definovaný.](https://docs.github.com/en/enterprise-cloud@latest/actions/how-tos/manage-runners/self-hosted-runners/manage-access#changing-which-workflows-can-access-a-runner-group)
4. V behoch z udalosti `push` over `head_branch`, `head_sha`, presný názov jobu, jeho ID, pokus a štítok. Ten istý účet, ktorý vytvoril vetvu, spustí `python3 scripts/ci/local-mac/one-job.py "$JOB_ID" "$REVIEWED_SHA"` osobitne pre každý job. Skript opakuje kontrolu tesne pred registráciou nového runnera. Po macOS runtime obslúž osobitne balenie, `RAM budget 2 GB (macos-15)` a `Native ISIR (macos-15, nepovinné)`. Balenie na Linuxe a Windows čaká tiež na dokončenie celej matice runtime. Povinný macOS job je `legalwork-tests (macos-15)`. RAM musí prejsť. Native ISIR si zachováva režim `continue-on-error`. Ich izolované runnery sa používajú iba pri vytvorení schválenej technickej vetvy. Prípadná kompilácia enginu pri prázdnej cache používa hostovaný runner.
5. Na PR spusti `gh pr checks "$PR" --required --repo Omni-Legal-Products/lawoss`. Over aktuálnu hlavu, všetky povinné mená, ich výsledky aj odkazy na skutočné joby. Pri lokálnych joboch porovnaj identitu runnera, platformu a vykonané kroky. Samotné zelené joby na technickej vetve nedokazujú, že ich GitHub priradil k otvorenému PR. Ak požadovaný výsledok pri PR chýba, overenie zostáva otvorené. Pri zmene hlavy PR alebo základu over aktuálny stav znova.
6. Zo skupiny odstráň iba položky tejto jednorazovej vetvy. Načítaj späť obidve nastavenia skupiny a skontroluj odstránenie referencie. Potom odstráň premennú, ak stále obsahuje tvoju SHA a už ju nepoužíva ďalší operátor. Až po odstránení referencie zo skupiny odomkni a zmaž túto konkrétnu vetvu. Udalosť zmazania nespúšťa zostavenie ani balenie.

Pre samostatnú diagnostiku zostáva dostupný `gh workflow run ci-tests.yml --ref "$PR_BRANCH"` bez vstupov alebo rovnaké ručné spustenie `ci-desktop-packaging.yml`. Vyžaduje overený workflow, presnú schválenú SHA, otvorený PR z danej vetvy a pôvodné obmedzenia skupiny. Pri práci s výsledkom uveď udalosť, URL jobu, pokus, runner a výsledok kontrol.

Pri správe vykonávaj hostiteľský skript zo skontrolovanej kópie infraštruktúry. Kód kandidáta sa spúšťa v hosťovi. Klientske priečinky, hostiteľské prihlasovacie údaje a podpisové identity do VM nepatria.

Pri spustení cez `tart exec` hosť používa neinteraktívny shell. Príprava aj štart runnera preto nastavujú systémovú cestu vrátane `/sbin` a `/usr/sbin`. Ak v logu chýba `mount` alebo `route`, skontroluj verziu hostiteľského skriptu. Registrácia runnera nasleduje až po kontrole zdieľaných diskov, podpisových identít a sieťovej izolácie.
