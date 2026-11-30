/** @jsxImportSource react */
import { useEffect, useId, useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AI_GUIDANCE_VERSION, type AiGovernanceView } from "@legalwork/types/ai-governance";
import { t, type Language } from "@/i18n";
import { createLegalworkServerClient } from "@/app/lib/legalwork-server";
import { publishAiBoundaries, useAiBoundaries } from "./boundaries-store";
import { publicAiErrorMessage } from "./public-ai-error";
import { resolveLegalworkConnection, type ResolvedLegalworkConnection } from "@/react-app/shell/legalwork-connection";
import { useUiMode } from "@/lawoss/lite/ui-mode";

const copy: Record<Language, {title: string; remote: string; reading: string; profile: string; action: string; blocked: string; bounded: string; acknowledge: string; saved: string; failed: string; jurisdiction: string}> = {
  cs: {
    bounded: "Vybrané dokumenty případu lze AI poslat jen ve zvláštním režimu: sami vyberete profil případu, který už byl posouzen pro tento účet a model. Před každým odesláním aplikace zkontroluje složku, dokumenty a celý obsah, který má odejít. Nový profil (právní posouzení) zde vytvořit nelze; bez něj pracujte ručně. Zkoušku s vymyšlenými údaji na adrese tohoto počítače (například 127.0.0.1) je třeba zvlášť potvrdit v okně aplikace a nedává oprávnění pracovat s údaji klientů.",
    title: "AI a chráněné údaje",
    remote: "AI na vzdáleném serveru dostane obsah i údaje z něj odvozené, takže opustí tento počítač. Ani označení „místní model“, ani adresa localhost samy o sobě nezaručují, že se údaje zpracují jen v tomto počítači.",
    reading: "Tlačítko „Rozumím“ jen zaznamená, že jste si tento text přečetli. Nenahrazuje souhlas klienta, zpracovatelskou smlouvu (DPA) ani posouzení konkrétní služby.",
    profile: "Chcete-li AI používat s chráněnými údaji, je třeba posoudit konkrétní účet, účel, druhy údajů a právní řády, které se uplatní. Přihlášení ani placené předplatné toto posouzení nenahrazují.",
    action: "Odeslání, podání nebo podpis vždy schvalujete zvlášť, u každého úkonu samostatně.",
    blocked: "Při zapnutých hranicích AI jsou zablokované: běžný chat, u kterého není ověřeno, jaké podklady AI dostane, rozpoznávání textu (OCR) na vzdáleném serveru, SystemOne a živý hlasový režim. Blokace platí i pro AI na adrese tohoto počítače (localhost). Níže můžete AI zvlášť vyzkoušet na veřejném textu, bez přístupu k údajům klientů. Ověření, zda model a pravidla kanceláře tyto hranice dodrží, ještě není dokončeno. Model si nastavit můžete a pokračovat lze i bez něj; ruční práce a soubory zůstávají dostupné.",
    jurisdiction: "Jurisdikce informace", acknowledge: "Rozumím", saved: "Přečtení zaznamenáno. Povolení AI tím nevzniká.", failed: "Přečtení se nepodařilo zaznamenat na tomto zařízení.",
  },
  sk: {
    bounded: "Vybrané dokumenty prípadu možno AI poslať len v osobitnom režime: sami vyberiete profil prípadu, ktorý už bol posúdený pre tento účet a model. Pred každým odoslaním aplikácia skontroluje priečinok, dokumenty a celý obsah, ktorý má odísť. Nový profil (právne posúdenie) tu vytvoriť nemožno; bez neho pracujte ručne. Skúšku s vymyslenými údajmi na adrese tohto počítača (napríklad 127.0.0.1) treba osobitne potvrdiť v okne aplikácie a nedáva povolenie pracovať s údajmi klientov.",
    title: "AI a chránené údaje",
    remote: "AI na vzdialenom serveri dostane obsah aj údaje z neho odvodené, takže tie opustia tento počítač. Ani označenie „miestny model“, ani adresa localhost samy osebe nezaručujú, že sa údaje spracujú len v tomto počítači.",
    reading: "Tlačidlo „Rozumiem“ len zaznamená, že ste si tento text prečítali. Nenahrádza súhlas klienta, zmluvu so sprostredkovateľom (DPA) ani posúdenie konkrétnej služby.",
    profile: "Ak chcete AI používať s chránenými údajmi, treba posúdiť konkrétny účet, účel, druhy údajov a právne poriadky, ktoré sa uplatnia. Prihlásenie ani platené predplatné toto posúdenie nenahrádzajú.",
    action: "Odoslanie, podanie alebo podpis vždy schvaľujete osobitne, pri každom úkone zvlášť.",
    blocked: "Pri zapnutých AI hraniciach sú zablokované: bežný chat, pri ktorom nie je overené, aké podklady AI dostane, rozpoznávanie textu (OCR) na vzdialenom serveri, SystemOne a živý hlasový režim. Blokovanie platí aj pre AI na adrese tohto počítača (localhost). Nižšie môžete AI osobitne vyskúšať na verejnom texte, bez prístupu k údajom klientov. Overenie, či model a pravidlá kancelárie tieto hranice dodržia, ešte nie je dokončené. Model si nastaviť môžete a pokračovať sa dá aj bez neho; ručná práca a súbory ostávajú dostupné.",
    jurisdiction: "Jurisdikcia informácie", acknowledge: "Rozumiem", saved: "Prečítanie zaznamenané. Povolenie AI tým nevzniká.", failed: "Prečítanie sa nepodarilo zaznamenať na tomto zariadení.",
  },
  en: {
    bounded: "Selected case documents can be sent to AI only in a separate mode: you explicitly choose a case profile that has already been reviewed for this account and model. Before each transmission the app checks the folder, the documents and the complete content that would leave. A new profile (legal review) cannot be created here; without one, continue manually. A trial with made-up data on this computer's own address (for example 127.0.0.1) needs a separate confirmation in the app window and gives no permission to work with client data.",
    title: "AI and protected information",
    remote: "Remote AI sends content and derived information outside this device. A local label or localhost address alone does not verify local processing.",
    reading: "A reading acknowledgment records this information only. It does not replace client consent, a DPA or a review of the particular service.",
    profile: "Protected information requires a review of the particular account, purpose, data categories and applicable jurisdictions. Signing in or paying for a plan does not replace that review.",
    action: "Sending, filing and signing require a separate confirmation of the particular action.",
    blocked: "While AI boundaries are on, ordinary chat with an unverified context, remote OCR, SystemOne and realtime voice are blocked. Public text can be tested separately below in an isolated environment. The model boundary and firm policy are not yet verified. This also applies to localhost and requests without a verified context. You can configure a model and continue without it; manual work and files remain available.",
    jurisdiction: "Information jurisdiction", acknowledge: "Understood", saved: "Reading recorded. This does not grant AI permission.", failed: "Reading could not be recorded on this device.",
  },
  de: {
    bounded: "Ausgewählte Falldokumente können nur in einem gesonderten Modus an die KI gesendet werden: Sie wählen ausdrücklich ein Fallprofil, das für dieses Konto und Modell bereits geprüft wurde. Vor jeder Übertragung prüft die App Ordner, Dokumente und den gesamten Inhalt, der das Gerät verlassen würde. Ein neues Profil (rechtliche Prüfung) kann hier nicht erstellt werden; ohne Profil arbeiten Sie manuell weiter. Ein Versuch mit erfundenen Daten an der eigenen Adresse dieses Computers (zum Beispiel 127.0.0.1) muss im App-Fenster gesondert bestätigt werden und erlaubt keine Arbeit mit Mandantendaten.",
    title: "KI und geschützte Informationen",
    remote: "Remote-KI überträgt Inhalte und abgeleitete Informationen außerhalb dieses Geräts. Eine lokale Bezeichnung oder localhost-Adresse belegt keine lokale Verarbeitung.",
    reading: "Die Lesebestätigung dokumentiert nur diese Information. Sie ersetzt weder Mandanteneinwilligung, DPA noch die Prüfung des konkreten Dienstes.",
    profile: "Geschützte Informationen erfordern eine Prüfung von Konto, Zweck, Datenkategorien und einschlägigen Rechtsordnungen. Anmeldung oder Bezahltarif ersetzen diese Prüfung nicht.",
    action: "Versand, Einreichung und Signatur erfordern eine eigene Bestätigung des konkreten Vorgangs.",
    blocked: "Solange die KI-Grenzen aktiv sind, sind normaler Chat mit ungeprüftem Kontext, Remote-OCR, SystemOne und Echtzeit-Sprache gesperrt. Öffentlicher Text kann unten separat in einer isolierten Umgebung getestet werden. Modellgrenze und Kanzleirichtlinie sind noch nicht geprüft. Dies gilt auch für localhost und Anfragen ohne verifizierten Kontext. Sie können ein Modell konfigurieren und ohne Modell fortfahren; manuelle Arbeit und Dateien bleiben verfügbar.",
    jurisdiction: "Rechtsordnung der Information", acknowledge: "Verstanden", saved: "Lesen erfasst. Dadurch entsteht keine KI-Freigabe.", failed: "Das Lesen konnte auf diesem Gerät nicht erfasst werden.",
  },
};

export function createAiGuidanceClient(connection: ResolvedLegalworkConnection) {
  return createLegalworkServerClient({baseUrl: connection.normalizedBaseUrl, token: connection.resolvedToken, hostToken: connection.resolvedHostToken});
}

/**
 * Test alfy 14. 11. 2026 (Nastavenia › Integrácie): úvod stránky bola stena textu „AI a chránené údaje“ a „Verejný text
 * v oddelenom prostredí“. S `liteDisclosure` je v bežnom režime celý blok za zbaleným riadkom. Potvrdenie prečítania nič
 * nepodmieňuje (nepovoľuje AI ani nič neodomyká), preto je zbalený aj pred potvrdením; „Rozumiem“ je vo vnútri ako doteraz.
 * Text, ovládanie ani potvrdenie sa nemenia; pokročilý režim bez zmeny.
 */
function GuidanceDisclosure(props: {enabled: boolean; label: string; children: ReactNode}) {
  return <GuidanceDisclosureView {...props} lite={useUiMode() === "lite"} />;
}

/** Test seam: zobrazenie podľa režimu. */
export function GuidanceDisclosureView({enabled, lite, label, children}: {enabled: boolean; lite: boolean; label: string; children: ReactNode}) {
  if (!enabled || !lite) return <>{children}</>;
  return <details className="group text-sm" data-lawoss-ai-guidance-disclosure="">
    <summary className="flex cursor-pointer list-none items-center gap-2 rounded border border-amber-500/60 px-3 py-2 font-medium group-open:mb-2 [&::-webkit-details-marker]:hidden">
      <ChevronRight aria-hidden className="size-4 transition-transform group-open:rotate-90 motion-reduce:transition-none" />
      {label}
    </summary>
    {children}
  </details>;
}

/** Shared informational view: no checkbox or browser state can activate a provider. */
export function AiGuidance({locale, liteDisclosure = false}: {locale: Language; liteDisclosure?: boolean}) {
  const text = copy[locale], id = useId();
  const [view, setView] = useState<AiGovernanceView | null>(null);
  const live = useAiBoundaries();
  const enforced = Boolean((live ?? view?.boundaries)?.enforced);
  const [providerId, setProviderId] = useState(""), [modelId, setModelId] = useState(""), [publicText, setPublicText] = useState("");
  const [publicBusy, setPublicBusy] = useState(false), [publicReply, setPublicReply] = useState(""), [publicError, setPublicError] = useState("");
  const publicCopy = {
    cs: {title: "Vyzkoušet AI na veřejném textu", note: "Jen pro veřejný nebo vymyšlený (syntetický) text. Test běží v prázdné složce: AI nevidí soubory klientů, paměť, nástroje, konektory (MCP) ani příkazový řádek. Před každým odesláním vám LAWOSS v samostatném okně ukáže celý obsah, který má odejít, včetně pokynů pro model, a odešle ho až po vašem schválení. Úspěšný test neznamená, že poskytovatel je právně schválen pro práci s údaji klientů.", provider: "Nastavený poskytovatel", model: "Model", text: "Veřejný text", run: "Připravit veřejný požadavek", running: "Čekám na vaše potvrzení v okně LAWOSS a na odpověď modelu…", unavailable: "Pro test musí běžet AI engine aplikace LAWOSS a musí být nastaven poskytovatel kompatibilní s OpenAI a jeho model. Údaje klientů zůstávají zablokované."},
    sk: {title: "Vyskúšať AI na verejnom texte", note: "Len pre verejný alebo vymyslený (syntetický) text. Test beží v prázdnom priečinku: AI nevidí súbory klientov, pamäť, nástroje, konektory (MCP) ani príkazový riadok. Pred každým odoslaním vám LAWOSS v samostatnom okne ukáže celý obsah, ktorý má odísť, vrátane pokynov pre model, a odošle ho až po vašom schválení. Úspešný test neznamená, že poskytovateľ je právne schválený pre prácu s údajmi klientov.", provider: "Nastavený poskytovateľ", model: "Model", text: "Verejný text", run: "Pripraviť verejnú požiadavku", running: "Čakám na vaše potvrdenie v okne LAWOSS a na odpoveď modelu…", unavailable: "Na test musí bežať AI engine aplikácie LAWOSS a musí byť nastavený poskytovateľ kompatibilný s OpenAI a jeho model. Údaje klientov ostávajú zablokované."},
    en: {title: "Try AI on public text", note: "Public or made-up (synthetic) text only. The test runs in an empty folder: the AI sees no client files, memory, tools, connectors (MCP) or command line. Before each transmission LAWOSS shows you, in a separate window, the complete content that would leave, including the instructions for the model, and sends it only after you approve. A successful test does not mean the provider is legally approved for client data.", provider: "Configured provider", model: "Model", text: "Public text", run: "Prepare public request", running: "Waiting for your confirmation in the LAWOSS window and the model reply…", unavailable: "The test needs the LAWOSS AI engine to be running and a configured OpenAI-compatible provider with a model. Client data remains blocked."},
    de: {title: "KI mit öffentlichem Text ausprobieren", note: "Nur öffentliche oder erfundene (synthetische) Texte. Der Test läuft in einem leeren Ordner: Die KI sieht keine Mandantendateien, keinen Speicher, keine Tools, keine Konnektoren (MCP) und keine Befehlszeile. Vor jeder Übertragung zeigt LAWOSS Ihnen in einem eigenen Fenster den gesamten Inhalt, der das Gerät verlassen würde, einschließlich der Anweisungen an das Modell, und sendet ihn erst nach Ihrer Freigabe. Ein erfolgreicher Test bedeutet nicht, dass der Anbieter rechtlich für Mandantendaten freigegeben ist.", provider: "Konfigurierter Anbieter", model: "Modell", text: "Öffentlicher Text", run: "Öffentliche Anfrage vorbereiten", running: "Warte auf Ihre Bestätigung im LAWOSS-Fenster und die Modellantwort…", unavailable: "Für den Test muss die KI-Engine von LAWOSS laufen und ein OpenAI-kompatibler Anbieter mit Modell eingerichtet sein. Mandantendaten bleiben gesperrt."},
  }[locale];
  const targets = view?.publicContext?.targets ?? [];
  const models = targets.find(target => target.id === providerId)?.models ?? [];
  const runPublic = async () => {
    setPublicBusy(true); setPublicError(""); setPublicReply("");
    try {
      const connection = await resolveLegalworkConnection();
      if (!connection.normalizedBaseUrl) throw new Error(publicCopy.unavailable);
      const result = await createAiGuidanceClient(connection).runPublicAiPrompt({providerId, modelId, text: publicText});
      setPublicReply(result.reply);
    } catch (error) {setPublicError(publicAiErrorMessage(error, locale) ?? publicCopy.unavailable);} finally {setPublicBusy(false);}
  };
  const [jurisdiction, setJurisdiction] = useState<"CZ" | "SK" | null>(null);
  const [saved, setSaved] = useState(false), [busy, setBusy] = useState(false), [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    void resolveLegalworkConnection().then(connection => connection.normalizedBaseUrl
      ? createAiGuidanceClient(connection).aiGovernance() : null).then(view => {
      if (active) {setView(view); publishAiBoundaries(view?.boundaries); setSaved(view?.guidanceAck?.textVersion === AI_GUIDANCE_VERSION);}
    }).catch(() => {});
    return () => {active = false;};
  }, []);
  const acknowledge = async () => {
    setBusy(true); setFailed(false);
    try {
      const connection = await resolveLegalworkConnection();
      if (!connection.normalizedBaseUrl || !jurisdiction) throw new Error("host unavailable");
      await createAiGuidanceClient(connection).acknowledgeAiGuidance(AI_GUIDANCE_VERSION, jurisdiction);
      setSaved(true);
    } catch {setFailed(true);} finally {setBusy(false);}
  };
  return <GuidanceDisclosure enabled={liteDisclosure} label={t("lawoss.lite.ai_guidance_details", locale)}>
  <aside aria-labelledby={id} data-lawoss-ai-governance="unsupported" className="space-y-2 rounded border border-amber-500/60 p-3 text-sm">
    <h3 id={id} className="font-semibold">{text.title}</h3>
    <p>{text.remote}</p><p>{text.reading}</p><p>{text.profile}</p><p>{text.action}</p>
    {/* AI hranice: shared with the Settings row, so a toggle updates this notice immediately.
        Unknown (not loaded) reads as off: wrongly saying "content may leave" is the safer error. */}
    <p role="status" data-lawoss-ai-boundaries={enforced ? "on" : "off"} className="font-medium">{`${t("lawoss.ai_boundaries.title", locale)}: ${enforced ? t("lawoss.ai_boundaries.state_on", locale) : t("lawoss.ai_boundaries.state_off", locale)}`}</p>
    {enforced ? <p>{text.blocked}</p> : null}
    {view?.boundedDocuments?.state === "conditional" ? <p>{text.bounded}</p> : null}
    {saved ? <p>{text.saved}</p> : <>
      <label className="flex items-center gap-2">{text.jurisdiction}
        <select aria-label={text.jurisdiction} value={jurisdiction ?? ""} onChange={event => {
          const value = event.target.value; setJurisdiction(value === "CZ" || value === "SK" ? value : null);
        }} className="rounded border p-1">
          <option value="">—</option><option value="CZ">CZ</option><option value="SK">SK</option>
        </select>
      </label>
      <Button variant="outline" size="sm" disabled={busy || !jurisdiction} onClick={() => void acknowledge()}>{text.acknowledge}</Button></>}
    {failed ? <p role="alert">{text.failed}</p> : null}
    <section aria-label={publicCopy.title} className="space-y-2 border-t pt-3">
      <h4 className="font-semibold">{publicCopy.title}</h4><p>{publicCopy.note}</p>
      {view?.publicContext?.available && targets.length ? <>
        <label className="flex items-center gap-2">{publicCopy.provider}<select value={providerId} onChange={event => {setProviderId(event.target.value); setModelId("");}}><option value="">—</option>{targets.map(target => <option key={target.id} value={target.id}>{target.id}</option>)}</select></label>
        <label className="flex items-center gap-2">{publicCopy.model}<select value={modelId} onChange={event => setModelId(event.target.value)}><option value="">—</option>{models.map(model => <option key={model} value={model}>{model}</option>)}</select></label>
        <label className="block">{publicCopy.text}<textarea className="block w-full rounded border p-2" maxLength={16000} value={publicText} onChange={event => setPublicText(event.target.value)} /></label>
        <Button variant="outline" size="sm" disabled={publicBusy || !providerId || !modelId || !publicText.trim()} onClick={() => void runPublic()}>{publicBusy ? publicCopy.running : publicCopy.run}</Button>
      </> : <p>{publicCopy.unavailable}</p>}
      {publicReply ? <output role="status" className="block whitespace-pre-wrap">{publicReply}</output> : null}
      {publicError ? <p role="alert">{publicError}</p> : null}
    </section>
  </aside>
  </GuidanceDisclosure>;
}
