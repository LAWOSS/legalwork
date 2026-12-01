import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Command wiring only; the invoked real Electron smoke owns renderer/IPC proof.
test('unit-tests runs macOS Electron shutdown only on tip push, with hard retries', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/ci-tests.yml', import.meta.url), 'utf8');
  const job = workflow.split('\n  unit-tests:\n')[1]?.split('\n  legalwork-tests:\n')[0];
  assert.ok(job, 'The normal unit-tests job must exist');
  // PRs and isolated runs for the selected SHA use Linux. A tip push also runs Electron on macOS.
  const isolatedRun = "((github.event_name == 'workflow_dispatch' || (github.event_name == 'push' && github.event.created && startsWith(github.ref, 'refs/heads/ci/local-macos/pr-') && endsWith(github.ref, format('/{0}', github.sha)))) && vars.LAWOSS_LOCAL_MAC_SHA == github.sha)";
  const matrix = job.match(/^\s+os: (.+)$/m);
  assert.equal(
    matrix?.[1],
    "${{ fromJSON((github.event_name == 'pull_request' || " + isolatedRun +
      ") && '[\"ubuntu-latest\"]' || '[\"ubuntu-latest\",\"macos-15\"]') }}",
  );
  const step = job.split(/^      - name: /m).find(block => /^Verify workflow editing and close\/restart decisions in Electron\n/.test(block));
  assert.ok(step, 'The real shutdown command must be a normal CI step');
  assert.match(step, /^        if: \(runner\.os == 'macOS'\) && \(needs\.changes\.outputs\.app == 'true' \|\| needs\.changes\.outputs\.desktop == 'true'\)$/m);
  assert.match(step, /node --test apps\/desktop\/scripts\/shutdown-regression\.budget\.test\.mjs/);
  assert.match(step, /^          attempt=1$/m);
  assert.match(step, /^          until pnpm --filter @legalwork\/desktop test:shutdown; do$/m);
  assert.match(step, /^            if \[ "\$attempt" -ge 3 \]; then$/m);
  assert.match(step, /^            sleep \$\(\(attempt \* 5\)\)$/m);
  assert.match(step, /^          pnpm --filter @legalwork\/desktop test:workflow-editor$/m);
  assert.match(step, /^          pnpm --filter @legalwork\/desktop test:updater-quit$/m);
  assert.doesNotMatch(step, /^\s*continue-on-error:/m);
  assert.doesNotMatch(step, /workflow_dispatch|inputs\./);
  const desktop = JSON.parse(readFileSync(new URL('../../apps/desktop/package.json', import.meta.url), 'utf8'));
  assert.equal(desktop.scripts['test:shutdown'], 'node scripts/shutdown-regression.mjs');
  assert.ok(readFileSync(new URL('../../apps/desktop/scripts/shutdown-regression.mjs', import.meta.url), 'utf8').length > 0);
});
