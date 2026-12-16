'use strict';

/**
 * ENCRYPTOS 24/7 GitHub Actions watchdog.
 *
 * The collector workflow relays itself after each bounded run. This watchdog
 * is a recovery path for missed/failed dispatches and delayed scheduled ML
 * training. It never creates a second run while a matching run is queued or
 * in progress.
 */

const API_BASE = 'https://api.github.com';
const COLLECTOR_WORKFLOW = 'cloud-collector.yml';
const ML_WORKFLOW = 'ml-trainer.yml';
const COLLECTOR_RECOVERY_GRACE_MS = 10 * 60 * 1000;
const ML_TRAINER_STALE_MS = 3.5 * 60 * 60 * 1000;
const ACTIVE_STATUSES = new Set(['queued', 'in_progress', 'waiting', 'requested', 'pending']);

function hasActiveRun(runs) {
  return Array.isArray(runs) && runs.some((run) => ACTIVE_STATUSES.has(String(run?.status || '')));
}

function newestRun(runs) {
  if (!Array.isArray(runs) || !runs.length) return null;
  return runs.reduce((latest, run) => {
    if (!latest) return run;
    const latestAt = Date.parse(latest.created_at || '');
    const runAt = Date.parse(run?.created_at || '');
    return Number.isFinite(runAt) && (!Number.isFinite(latestAt) || runAt > latestAt) ? run : latest;
  }, null);
}

function shouldDispatchCollector(runs, now = Date.now()) {
  if (hasActiveRun(runs)) return false;
  if (!Array.isArray(runs) || runs.length === 0) return true;

  const latest = newestRun(runs);
  const latestAt = Date.parse(latest?.created_at || '');
  // Fail closed when GitHub returns a malformed timestamp: do not risk a duplicate run.
  if (!Number.isFinite(latestAt)) return false;
  return now - latestAt >= COLLECTOR_RECOVERY_GRACE_MS;
}

function shouldDispatchMlTrainer(runs, now = Date.now()) {
  if (hasActiveRun(runs)) return false;
  if (!Array.isArray(runs) || runs.length === 0) return true;

  const latest = newestRun(runs);
  const latestAt = Date.parse(latest?.created_at || '');
  if (!Number.isFinite(latestAt)) return false;
  return now - latestAt >= ML_TRAINER_STALE_MS;
}

function createGitHubRequest({ token, repository, fetchImpl = globalThis.fetch }) {
  if (!token) throw new Error('ACTIONS_TOKEN ausente; configure as permissoes actions:write.');
  if (!repository || !/^[^/]+\/[^/]+$/.test(repository)) {
    throw new Error('GITHUB_REPOSITORY ausente ou invalido.');
  }
  if (typeof fetchImpl !== 'function') throw new Error('Fetch API indisponivel neste Node.js.');

  return async function githubRequest(method, path, body) {
    const response = await fetchImpl(`${API_BASE}/repos/${repository}${path}`, {
      method,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {})
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout
        ? AbortSignal.timeout(15000)
        : undefined
    });

    const responseText = await response.text();
    if (!response.ok) {
      throw new Error(`GitHub API ${method} ${path} respondeu HTTP ${response.status}: ${responseText.slice(0, 300)}`);
    }
    return responseText ? JSON.parse(responseText) : null;
  };
}

async function listWorkflowRuns(request, workflowFile) {
  const data = await request(
    'GET',
    `/actions/workflows/${encodeURIComponent(workflowFile)}/runs?branch=main&per_page=20`
  );
  if (!Array.isArray(data?.workflow_runs)) {
    throw new Error(`Resposta invalida ao consultar execucoes de ${workflowFile}.`);
  }
  return data.workflow_runs;
}

async function dispatchWorkflow(request, workflowFile) {
  await request('POST', `/actions/workflows/${encodeURIComponent(workflowFile)}/dispatches`, { ref: 'main' });
  console.log(`[24X7-WATCHDOG] ${workflowFile}: workflow_dispatch aceito.`);
}

async function runWatchdog(options = {}) {
  const env = options.env || process.env;
  const now = Number.isFinite(options.now) ? options.now : Date.now();
  const request = options.request || createGitHubRequest({
    token: env.ACTIONS_TOKEN,
    repository: env.GITHUB_REPOSITORY,
    fetchImpl: options.fetchImpl || globalThis.fetch
  });

  const [collectorRuns, mlRuns] = await Promise.all([
    listWorkflowRuns(request, COLLECTOR_WORKFLOW),
    listWorkflowRuns(request, ML_WORKFLOW)
  ]);

  const actions = [];

  if (shouldDispatchCollector(collectorRuns, now)) {
    await dispatchWorkflow(request, COLLECTOR_WORKFLOW);
    actions.push('collector_dispatched');
  } else {
    console.log('[24X7-WATCHDOG] Cloud Collector ja esta ativo ou ainda dentro da janela de recuperacao.');
    actions.push('collector_healthy_or_grace');
  }

  if (shouldDispatchMlTrainer(mlRuns, now)) {
    await dispatchWorkflow(request, ML_WORKFLOW);
    actions.push('ml_trainer_dispatched');
  } else {
    console.log('[24X7-WATCHDOG] ML Trainer ativo ou executado nas ultimas 3h30.');
    actions.push('ml_trainer_healthy_or_grace');
  }

  return { ok: true, actions, checkedAt: new Date(now).toISOString() };
}

if (require.main === module) {
  runWatchdog()
    .then((result) => console.log('[24X7-WATCHDOG:OK]', JSON.stringify(result)))
    .catch((error) => {
      console.error('[24X7-WATCHDOG:FATAL]', error?.stack || error?.message || error);
      process.exitCode = 1;
    });
}

module.exports = {
  COLLECTOR_RECOVERY_GRACE_MS,
  ML_TRAINER_STALE_MS,
  hasActiveRun,
  newestRun,
  shouldDispatchCollector,
  shouldDispatchMlTrainer,
  createGitHubRequest,
  runWatchdog
};
