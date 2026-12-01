import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strToU8, zipSync } from "fflate";
import type { PluginImportBulkResult, PluginImportPreview } from "@legalwork/types/plugin-import";
import { readInstalledCloudPlugins } from "../cloud-plugins.js";
import { GLOBAL_MCP_ID, readRuntimeOpencodeConfig } from "../runtime-opencode-config-store.js";
import { startServer } from "../server.js";
import type { ServerConfig } from "../types.js";

const skill = (name: string) => `---\nname: ${name}\ndescription: ${name} skill\n---\nUse the sources.\n`;

function marketplaceArchive(mcpUrl: string) {
  const files: Record<string, string> = {
    ".claude-plugin/marketplace.json": JSON.stringify({ name: "fixture", owner: { name: "Fixture" }, plugins: [
      { name: "sources", source: "./plugins/sources" },
      { name: "contracts", source: "./plugins/contracts" },
      { name: "empty", source: "./plugins/empty" },
    ] }),
    "plugins/sources/.claude-plugin/plugin.json": '{"name":"sources","version":"1.0.0"}',
    "plugins/sources/skills/lookup/SKILL.md": skill("lookup"),
    "plugins/sources/.mcp.json": JSON.stringify({ mcpServers: { slv: { type: "http", url: mcpUrl } } }),
    "plugins/contracts/.claude-plugin/plugin.json": '{"name":"contracts","version":"1.0.0"}',
    "plugins/contracts/skills/review/SKILL.md": skill("review"),
    "plugins/empty/.claude-plugin/plugin.json": '{"name":"empty","version":"1.0.0"}',
    "plugins/empty/README.md": "Nothing to import.",
  };
  return zipSync(Object.fromEntries(Object.entries(files).map(([path, text]) => [`fixture-snapshot/${path}`, strToU8(text)])));
}

test("bulk marketplace import reads one snapshot, refuses packages changed after review, continues past blocked packages, registers the shared connector once and skips identical packages on re-run", async () => {
  const root = await mkdtemp(join(tmpdir(), "lawoss-bulk-import-"));
  const previous = { db: process.env.LEGALWORK_RUNTIME_DB, xdg: process.env.XDG_CONFIG_HOME, claude: process.env.CLAUDE_CONFIG_DIR, github: process.env.LEGALWORK_GITHUB_API_BASE };
  const services: Array<{ stop: (force?: boolean) => unknown }> = [];
  let server: Awaited<ReturnType<typeof startServer>> | undefined;
  let failed = false;
  try {
    process.env.LEGALWORK_RUNTIME_DB = join(root, "runtime.sqlite");
    process.env.XDG_CONFIG_HOME = join(root, "global");
    process.env.CLAUDE_CONFIG_DIR = join(root, "claude");
    const sha = "b".repeat(40);
    const requests: string[] = [];
    const mcp = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => Response.json({ jsonrpc: "2.0", id: 1, result: { protocolVersion: "2025-06-18", capabilities: {}, serverInfo: { name: "fixture", version: "1" } } }) });
    services.push(mcp);
    const archive = marketplaceArchive(`http://127.0.0.1:${mcp.port}/mcp`);
    const github = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(request) {
      const path = decodeURIComponent(new URL(request.url).pathname);
      requests.push(path);
      if (path === "/repos/firm/plugins/commits/lawoss") return Response.json({ sha });
      if (path === `/repos/firm/plugins/zipball/${sha}`) return new Response(archive);
      return new Response("Missing", { status: 404 });
    } });
    services.push(github);
    process.env.LEGALWORK_GITHUB_API_BASE = `http://127.0.0.1:${github.port}`;
    const engine = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => Response.json({}) });
    services.push(engine);
    const config: ServerConfig = { host: "127.0.0.1", port: 0, token: "test", hostToken: "host", configPath: join(root, "config.json"), approval: { mode: "auto", timeoutMs: 0 }, corsOrigins: [], workspaces: [{ id: "test", name: "Test", path: root, preset: "starter", workspaceType: "local", baseUrl: `http://127.0.0.1:${engine.port}` }], authorizedRoots: [root], readOnly: false, startedAt: Date.now(), tokenSource: "generated", hostTokenSource: "generated", logFormat: "pretty", logRequests: false };
    server = await startServer(config);
    const base = `http://127.0.0.1:${server.port}/workspace/test/plugin-imports`;
    const headers = { Authorization: "Bearer test", "Content-Type": "application/json" };
    const owner = { ...headers, "X-LegalWork-Host-Token": "host" };
    const source = { source: { provider: "claude", url: "https://github.com/firm/plugins", ref: "lawoss" }, scope: "global" };
    const reviewed: { items: PluginImportPreview[] } = await (await fetch(`${base}/preview`, { method: "POST", headers: owner, body: JSON.stringify(source) })).json();
    const digest = (root: string) => reviewed.items.find(item => item.root === root)?.digest ?? "missing";
    const selection = (contracts: string) => [{ root: "plugins/sources", digest: digest("plugins/sources") }, { root: "plugins/empty", digest: digest("plugins/empty") }, { root: "plugins/contracts", digest: contracts }, { root: "plugins/missing", digest: "unknown" }];
    const run = async (items: ReturnType<typeof selection>) => {
      const response = await fetch(`${base}/install-many`, { method: "POST", headers: owner, body: JSON.stringify({ ...source, items }) });
      expect(response.status).toBe(200);
      const result: { items: PluginImportBulkResult[] } = await response.json();
      return Object.fromEntries(result.items.map(item => [item.root, item.code ?? item.status]));
    };
    const servers = () => readRuntimeOpencodeConfig(config, GLOBAL_MCP_ID).then(current => Object.keys(current.mcp?.servers ?? {}).filter(name => /-slv-[a-f0-9]{6}$/.test(name)));

    expect((await fetch(`${base}/install-many`, { method: "POST", headers, body: JSON.stringify({ ...source, items: selection(digest("plugins/contracts")) }) })).status).toBe(401);
    expect(await run(selection("reviewed-before-a-change"))).toEqual({ "plugins/sources": "installed", "plugins/empty": "no_importable_components", "plugins/contracts": "plugin_preview_changed", "plugins/missing": "plugin_root_missing" });
    expect(await run(selection(digest("plugins/contracts")))).toEqual({ "plugins/sources": "skipped", "plugins/empty": "no_importable_components", "plugins/contracts": "installed", "plugins/missing": "plugin_root_missing" });
    expect(await servers()).toHaveLength(1);
    expect(Object.keys((await readInstalledCloudPlugins(config, GLOBAL_MCP_ID)).plugins)).toHaveLength(2);
    expect(await run(selection(digest("plugins/contracts")))).toEqual({ "plugins/sources": "skipped", "plugins/empty": "no_importable_components", "plugins/contracts": "skipped", "plugins/missing": "plugin_root_missing" });
    expect(await servers()).toHaveLength(1);
    expect(requests.filter(path => path.includes("/zipball/"))).toHaveLength(1);
  } catch (error) {
    failed = true;
    throw error;
  } finally {
    const cleanup: unknown[] = [];
    await Promise.resolve(server?.stop()).catch(error => { cleanup.push(error); });
    for (const service of services) { try { service.stop(true); } catch (error) { cleanup.push(error); } }
    for (const [key, value] of [["LEGALWORK_RUNTIME_DB", previous.db], ["XDG_CONFIG_HOME", previous.xdg], ["CLAUDE_CONFIG_DIR", previous.claude], ["LEGALWORK_GITHUB_API_BASE", previous.github]] satisfies Array<[string, string | undefined]>) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
    await rm(root, { recursive: true, force: true }).catch(error => { cleanup.push(error); });
    if (!failed && cleanup.length) throw cleanup[0];
  }
}, 60_000);
