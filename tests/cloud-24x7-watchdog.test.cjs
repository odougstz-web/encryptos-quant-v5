'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  COLLECTOR_RECOVERY_GRACE_MS,
  ML_TRAINER_STALE_MS,
  hasActiveRun,
  newestRun,
  shouldDispatchCollector,
  shouldDispatchMlTrainer,
  createGitHubRequest
} = require('../cloud-worker/actions-24x7-watchdog');

const NOW = Date.parse('2026-12-16T12:00:00.000Z');

function run(status, minutesAgo, id = 1) {
  return {
    id,
    status,
    created_at: new Date(NOW - minutesAgo * 60 * 1000).toISOString()
  };
}

test('queued and in-progress workers prevent duplicate dispatch', () => {
  assert.equal(hasActiveRun([run('queued', 1)]), true);
  assert.equal(hasActiveRun([run('in_progress', 30)]), true);
  assert.equal(shouldDispatchCollector([run('in_progress', 200)], NOW), false);
  assert.equal(shouldDispatchMlTrainer([run('queued', 220)], NOW), false);
});

test('collector recovery waits ten minutes after the latest completed run', () => {
  assert.equal(COLLECTOR_RECOVERY_GRACE_MS, 10 * 60 * 1000);
  assert.equal(shouldDispatchCollector([run('completed', 5)], NOW), false);
  assert.equal(shouldDispatchCollector([run('completed', 11)], NOW), true);
});

test('collector starts when there is no execution history', () => {
  assert.equal(shouldDispatchCollector([], NOW), true);
  assert.equal(shouldDispatchCollector(null, NOW), true);
});

test('collector selection uses the newest run, not array order', () => {
  const oldRun = run('completed', 30, 1);
  const recentRun = run('completed', 2, 2);
  assert.equal(newestRun([oldRun, recentRun]).id, 2);
  assert.equal(shouldDispatchCollector([oldRun, recentRun], NOW), false);
});

test('malformed latest timestamps fail closed to avoid duplicate workers', () => {
  assert.equal(shouldDispatchCollector([{ status: 'completed', created_at: 'invalid' }], NOW), false);
});

test('ML trainer recovers only after three and a half hours without an active run', () => {
  assert.equal(ML_TRAINER_STALE_MS, 3.5 * 60 * 60 * 1000);
  assert.equal(shouldDispatchMlTrainer([run('completed', 180)], NOW), false);
  assert.equal(shouldDispatchMlTrainer([run('failure', 211)], NOW), true);
  assert.equal(shouldDispatchMlTrainer([], NOW), true);
});

test('GitHub API requests use the scoped repository token and API version header', async () => {
  let captured;
  const request = createGitHubRequest({
    token: 'test-token',
    repository: 'owner/repo',
    fetchImpl: async (url, options) => {
      captured = { url, options };
      return { ok: true, status: 200, text: async () => '{"workflow_runs":[]}' };
    }
  });

  const payload = await request('GET', '/actions/workflows/cloud-collector.yml/runs');
  assert.deepEqual(payload, { workflow_runs: [] });
  assert.match(captured.url, /^https:\/\/api\.github\.com\/repos\/owner\/repo/);
  assert.equal(captured.options.headers.Authorization, 'Bearer test-token');
  assert.equal(captured.options.headers['X-GitHub-Api-Version'], '2022-11-28');
});

test('GitHub API failures surface an error rather than silently pretending dispatch succeeded', async () => {
  const request = createGitHubRequest({
    token: 'test-token',
    repository: 'owner/repo',
    fetchImpl: async () => ({
      ok: false,
      status: 403,
      text: async () => 'Resource not accessible by integration'
    })
  });
  await assert.rejects(
    request('POST', '/actions/workflows/cloud-collector.yml/dispatches', { ref: 'main' }),
    /HTTP 403/
  );
});
