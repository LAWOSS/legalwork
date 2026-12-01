// LAWOSS (test inštalácie 3. 11. 2026): konektory doplnkov z LAWOSS Marketplace podľa mena MCP servera.
import { describe, expect, test } from "bun:test";
import { MARKETPLACE_SNAPSHOT } from "../src/lawoss/domains/marketplace/catalog";
import { mcpAuthEntryFromServer } from "../src/app/mcp-connect-state";
import { pluginComponentLabel } from "../src/react-app/domains/settings/pages/plugin-package-contents";
import { connectorTitle, externalConnectorTitle, MARKETPLACE_MCP_SERVERS, marketplaceConnector, marketplaceToolConnector } from "../src/lawoss/domains/marketplace/mcp-servers";

describe("MCP servery doplnkov z LAWOSS Marketplace", () => {
  test("každý server patrí doplnku s MCP v snapshote a každý taký doplnok má server", () => {
    const mcpPlugins = MARKETPLACE_SNAPSHOT.plugins.filter((plugin) => plugin.kind !== "skill-only").map((plugin) => plugin.name);
    const mapped = MARKETPLACE_MCP_SERVERS.map((server) => marketplaceConnector(server, "sk")?.plugin);
    expect(mapped.every((plugin) => plugin !== undefined && mcpPlugins.includes(plugin))).toBe(true);
    expect([...new Set(mapped)].sort()).toEqual([...mcpPlugins].sort());
  });

  test("názov a popis v jazyku appky, cudzí server ani vlastnosť objektu nie je doplnok", () => {
    expect(marketplaceConnector("slovlex", "sk")?.title).toBe("Slov-Lex");
    expect(marketplaceConnector("fs_opendata_mcp", "en")?.plugin).toBe("fs-opendata-mcp");
    expect(marketplaceConnector("cz_isir", "cs")?.plugin).toBe("cz-agents");
    for (const name of ["moj-konektor", "toString", "__proto__", "fs-opendata-mcp"]) expect(marketplaceConnector(name, "sk")).toBeNull();
  });

  test("nástroj `<server>_<nástroj>` patrí najdlhšiemu zhodnému serveru", () => {
    expect(marketplaceToolConnector("rpo_rpo_search", "sk")?.plugin).toBe("rpo");
    expect(marketplaceToolConnector("kataster_sk_kataster_status", "sk")?.plugin).toBe("kataster-sk");
    expect(marketplaceToolConnector("cz_eu-registry_lookup", "sk")?.plugin).toBe("cz-agents");
    expect(marketplaceToolConnector("ruzovy_get", "sk")).toBeNull();
    expect(marketplaceToolConnector("slovlex", "sk")).toBeNull();
  });

  test("známe externé servery majú popisok podľa pôvodného aj importovaného mena", () => {
    expect(externalConnectorTitle("slv")).toBe("Salvia (SLV)");
    expect(externalConnectorTitle("sagasu")).toBe("Sagasu");
    expect(connectorTitle("zdroje-slv-1a2b3c4d-plugin-global-slv-0f1e2d", "sk")).toBe("Salvia (SLV)");
    expect(connectorTitle("zdroje-slv-1a2b3c4d-plugin-9a8b7c6d-sagasu-abcdef", "cs")).toBe("Sagasu");
    expect(connectorTitle("slovlex", "sk")).toBe("Slov-Lex");
    for (const name of ["moj-slv", "zdroje-slv-1a2b3c4d-plugin-global-moj-slv-0f1e2d", "zdroje-slv-1a2b3c4d-plugin-global-slv-xyz", "toString"]) expect(connectorTitle(name, "sk")).toBeNull();
    expect(marketplaceToolConnector("zdroje-slv-1a2b3c4d-plugin-global-slv-0f1e2d_search_decisions", "sk")).toEqual({ server: "zdroje-slv-1a2b3c4d-plugin-global-slv-0f1e2d", plugin: null, title: "Salvia (SLV)" });
    expect(marketplaceToolConnector("zdroje-slv-1a2b3c4d-plugin-global-other-0f1e2d_search", "sk")).toBeNull();
    const file = (name: string) => ({ configObjectId: "c", versionId: null, objectType: "mcp", title: name, path: `opencode.jsonc#mcp.${name}`, updatedAt: null });
    expect(pluginComponentLabel(file("zdroje-slv-1a2b3c4d-plugin-global-slv-0f1e2d"))).toBe("Salvia (SLV)");
    expect(pluginComponentLabel(file("zdroje-slv-1a2b3c4d-plugin-global-moj-server-0f1e2d"))).toBe("Moj Server");
    expect(mcpAuthEntryFromServer({ name: "zdroje-slv-1a2b3c4d-plugin-global-slv-0f1e2d", config: { type: "remote", url: "https://mcp.slv.cz" } }).name).toBe("Salvia (SLV)");
  });
});
