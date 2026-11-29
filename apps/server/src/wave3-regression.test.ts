import { expect, test } from "bun:test";
import { installGithubSkills } from "./github-skills.js";

test("installGithubSkills rejects oversized supporting skill files instead of buffering unbounded downloads", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === "string" || input instanceof URL ? String(input) : input.url;
    if (url.endsWith("/git/trees/main?recursive=1")) {
      return Response.json({
        tree: [
          { type: "blob", path: "demo-skill/SKILL.md", mode: "100644" },
          { type: "blob", path: "demo-skill/huge.bin", mode: "100644" },
        ],
      });
    }
    if (url.endsWith("/demo-skill/SKILL.md")) {
      return new Response("---\nname: demo-skill\ndescription: Demo\n---\nBody\n", { status: 200 });
    }
    if (url.endsWith("/demo-skill/huge.bin")) {
      return new Response(new Uint8Array(0), {
        status: 200,
        headers: { "content-length": String(11 * 1024 * 1024) },
      });
    }
    return new Response("not found", { status: 404 });
  }) as unknown as typeof fetch;

  try {
    const result = await installGithubSkills({
      url: "https://github.com/example/demo-repo",
      ref: "main",
      paths: ["demo-skill"],
    });
    expect(result.skills).toEqual([]);
    expect(result.failed).toHaveLength(1);
    expect(result.failed[0]?.error).toContain("exceeds");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
