/**
 * LAWOSS: konektory (MCP) doplnkov z LAWOSS Marketplace podľa mena servera. Konektory ich bez toho ukazovali ako
 * „slovlex · Vlastný konektor“ a chat krok `slovlex_get_law` ako „Čítanie súborov“ (test inštalácie 3. 11. 2026).
 * Kľúče sú mená serverov z `.mcp.json` doplnkov v lawoss-marketplace na `ref` snapshotu; meno doplnku sa od mena
 * servera môže líšiť (`fs-opendata-mcp` → `fs_opendata_mcp`, `cz-agents` má osem serverov `cz_*`).
 */
import { currentLocale, type Language } from "@/i18n";
import { MARKETPLACE_SNAPSHOT } from "./catalog";

const SERVER_PLUGINS: Readonly<Record<string, string>> = {
  slovlex: "slovlex",
  kataster_sk: "kataster-sk",
  orsr: "orsr",
  judikaty: "judikaty",
  kalkulacky: "kalkulacky",
  ruz: "ruz",
  rpo: "rpo",
  crz: "crz",
  ov: "ov",
  rpvs: "rpvs",
  ru: "ru",
  disq: "disq",
  fs_opendata_mcp: "fs-opendata-mcp",
  uvo: "uvo",
  eurlex_celex: "eurlex-celex",
  cz_ares: "cz-agents",
  cz_cnb: "cz-agents",
  cz_sanctions: "cz-agents",
  cz_isir: "cz-agents",
  cz_adis: "cz-agents",
  cz_dd: "cz-agents",
  cz_realestate: "cz-agents",
  "cz_eu-registry": "cz-agents",
};

const REGISTER_NAMES: Readonly<Record<string, string>> = {
  cz_ares: "ARES", cz_cnb: "ČNB", cz_adis: "ADIS", cz_isir: "ISIR",
  cz_sanctions: "CZ Sanctions", cz_dd: "CZ Due Diligence",
  cz_realestate: "CZ Real Estate", "cz_eu-registry": "EU Registry",
};

export const MARKETPLACE_MCP_SERVERS: readonly string[] = Object.keys(SERVER_PLUGINS);

export type MarketplaceConnector = { plugin: string; title: string; summary: string };

/** Konektor doplnku z LAWOSS Marketplace podľa mena MCP servera, inak `null`. */
export function marketplaceConnector(server: string, locale: Language = currentLocale()): MarketplaceConnector | null {
  const plugin = Object.hasOwn(SERVER_PLUGINS, server) ? SERVER_PLUGINS[server] : undefined;
  const entry = plugin ? MARKETPLACE_SNAPSHOT.plugins.find((item) => item.name === plugin) : undefined;
  return entry ? { plugin: entry.name, title: entry.title[locale], summary: entry.summary[locale] } : null;
}

/**
 * Známe vzdialené servery mimo LAWOSS Marketplace (import z GitHub marketplace, napr. RIHA Legal). Kľúč je
 * pôvodné meno servera z `.mcp.json`; importovaný server má meno `<doplnok>-<8 hex>-plugin-<global|8 hex>-<server>-<6 hex>`.
 */
const EXTERNAL_SERVERS: Readonly<Record<string, string>> = {
  slv: "Salvia (SLV)",
  sagasu: "Sagasu",
};
const IMPORTED_SERVER = /^(.+-[a-f0-9]{8}-plugin-(?:global|[a-f0-9]{8})-([a-z0-9-]+)-[a-f0-9]{6})(?:[_.].*)?$/;

/** Popisok známeho externého servera podľa pôvodného alebo importovaného mena, inak `null`. */
export function externalConnectorTitle(server: string): string | null {
  const name = server.match(IMPORTED_SERVER)?.[2] ?? server;
  return Object.hasOwn(EXTERNAL_SERVERS, name) ? EXTERNAL_SERVERS[name] : null;
}

/** Zobrazované meno konektora: doplnok LAWOSS Marketplace, potom známy externý server. */
export function connectorTitle(server: string, locale: Language = currentLocale()): string | null {
  return marketplaceConnector(server, locale)?.title ?? externalConnectorTitle(server);
}

export type ToolConnector = { server: string; title: string; plugin: string | null };

/** Engine pomenúva nástroje MCP `<server>_<nástroj>`; najdlhší zhodný server vyhrá. */
export function marketplaceToolConnector(toolName: string, locale: Language = currentLocale()): ToolConnector | null {
  const server = MARKETPLACE_MCP_SERVERS
    .filter((name) => toolName.startsWith(`${name}_`) || toolName.startsWith(`${name}.`))
    .sort((left, right) => right.length - left.length)[0];
  const connector = server && marketplaceConnector(server, locale);
  if (server && connector) return { server, plugin: connector.plugin, title: REGISTER_NAMES[server] ?? connector.title };
  const imported = toolName.match(IMPORTED_SERVER)?.[1];
  const title = imported ? externalConnectorTitle(imported) : null;
  return imported && title ? { server: imported, plugin: null, title } : null;
}
