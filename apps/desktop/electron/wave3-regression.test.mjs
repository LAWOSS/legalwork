import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { resolveGitHubAppFeed } from "./update-feed.mjs";
import { checkForUpdatesWithFeedFallback } from "./updater.mjs";

test("resolveGitHubAppFeed marks already-latest stable releases with UP_TO_DATE and fallback returns null result without error", async () => {
  const releases = [
    {
      tag_name: "v1.2.0",
      draft: false,
      prerelease: false,
      assets: [
        { name: "latest-mac.yml" },
        { name: "lawoss-mac-arm64-1.2.0.dmg" },
      ],
    },
  ];
  const fetch = async () => new Response(JSON.stringify(releases), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

  await assert.rejects(
    resolveGitHubAppFeed({
      platform: "darwin",
      arch: "arm64",
      currentVersion: "1.2.0",
      channel: "stable",
      fetch,
    }),
    (err) => err instanceof Error && /** @type {Error & { code?: string }} */ (err).code === "UP_TO_DATE",
  );

  const outcome = await checkForUpdatesWithFeedFallback(
    {
      isPackaged: true,
      getVersion: () => "1.2.0",
      getPath: () => path.join(os.tmpdir(), "lawoss-wave3-nonexistent-userdata"),
    },
    {
      setFeedURL() {},
      async checkForUpdates() {
        throw new Error("primary feed unreachable");
      },
    },
    {
      platform: "darwin",
      arch: "arm64",
      fetch,
    },
  );

  assert.equal(outcome.result, null);
  assert.equal(outcome.channelState.feedFallback, true);
});
