/**
 * Canonical contract for the Encryptos Quant Mega Brain.
 * Keeps strategy provenance explicit and preserves the 12-agent vote vector.
 * CommonJS + browser UMD; no side effects and no market/decision authority.
 */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.EncryptosMegaBrainContract = api;
  if (typeof window !== 'undefined') window.EncryptosMegaBrainContract = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const VERSION = '1.0.0';
  const STRATEGIES = Object.freeze(['E1', 'E2', 'E3']);
  const AGENT_IDS = Object.freeze(Array.from({ length: 12 }, (_, i) => 'A' + (i + 1)));

  function normalizeStrategyKey(raw) {
    let value = raw;
    if (value && typeof value === 'object') {
      value = value.strategyKey || value.strategyBucket || value.bucket || value.key || null;
    }
    const s = String(value || '').trim().toUpperCase();
    const match = s.match(/^(E[123])(?:$|[_\s-])/);
    return match && STRATEGIES.includes(match[1]) ? match[1] : null;
  }

  function isValidVec16(raw) {
    return Array.isArray(raw) && raw.length === 16 && raw.every((v) => Number.isFinite(Number(v)));
  }

  function normalizeAgentVotes(raw) {
    const list = Array.isArray(raw)
      ? raw
      : (raw && typeof raw === 'object' ? Object.values(raw) : []);
    const byId = new Map();
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const id = String(item.id || item.agentId || '').trim().toUpperCase();
      const vote = String(item.vote || item.verdict || '').trim().toUpperCase();
      if (!AGENT_IDS.includes(id) || !['OK', 'WARN', 'VETO'].includes(vote)) continue;
      byId.set(id, {
        id,
        vote,
        available: item.available !== false,
        detail: String(item.detail || '').slice(0, 240)
      });
    }
    if (AGENT_IDS.some((id) => !byId.has(id))) return null;
    return AGENT_IDS.map((id) => byId.get(id));
  }

  function encodeAgentVotes(raw) {
    const votes = normalizeAgentVotes(raw);
    if (!votes) return null;
    const out = [];
    for (const agent of votes) {
      const available = agent.available !== false;
      const voteScore = !available ? 0 : (agent.vote === 'OK' ? 1 : (agent.vote === 'VETO' ? -1 : 0));
      out.push(voteScore, available ? 1 : 0);
    }
    return out;
  }

  function createObservation(input, nowRaw) {
    const data = input && typeof input === 'object' ? input : {};
    const id = String(data.id || '').trim();
    const symbol = String(data.symbol || '').trim().toUpperCase();
    const outcome = String(data.outcome || '').trim().toUpperCase();
    const agents = normalizeAgentVotes(data.agents || data.agentVotes);
    const vec16 = isValidVec16(data.vec16) ? data.vec16.map((v) => Math.max(-1, Math.min(1, Number(v)))) : null;
    const side = String(data.side || 'LONG').toUpperCase();
    if (!id || !/^[A-Z0-9]{2,30}USDT$/.test(symbol) || !['LONG', 'SHORT'].includes(side) || !['WIN', 'LOSS'].includes(outcome) || !agents || !vec16) return null;

    const timeSec = Number(data.timeSec ?? data.candle_time);
    const entryPrice = Number(data.entryPrice ?? data.entry_price);
    const finiteOrNull = (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null;
    const now = Number.isFinite(Number(nowRaw)) ? Number(nowRaw) : Date.now();
    const mfePct = finiteOrNull(data.mfePct ?? data.mfe_pct);
    const maePct = finiteOrNull(data.maePct ?? data.mae_pct);
    const netPct = finiteOrNull(data.netPct ?? data.net_pct);
    if (!Number.isFinite(timeSec) || timeSec <= 0 || !Number.isFinite(entryPrice) || entryPrice <= 0 ||
        mfePct === null || maePct === null || netPct === null) return null;

    return {
      schema: 'encryptos.ml.agent-observation.v1',
      id,
      symbol,
      tf: String(data.tf || '15m').toLowerCase(),
      side,
      timeSec: Math.floor(timeSec),
      entryPrice,
      outcome,
      y_win: outcome === 'WIN' ? 1 : 0,
      y_mega: (Number(data.y_mega) === 1 || (outcome === 'WIN' && mfePct >= 16)) ? 1 : 0,
      mfePct,
      maePct: Math.abs(maePct),
      netPct,
      strategyKey: normalizeStrategyKey(data.strategyKey || data.strategyBucket || data.bucket),
      source: String(data.source || 'MASTER_AUDIT_CLOSED_TRADE').slice(0, 80),
      sourcePipeline: String(data.sourcePipeline || '').slice(0, 80),
      signalId: String(data.signalId || '').slice(0, 120),
      vec16,
      agents,
      agentVector: encodeAgentVotes(agents),
      capturedAt: now
    };
  }

  function isValidAgentVector(raw) {
    return Array.isArray(raw) && raw.length === 24 && raw.every((v) => Number.isFinite(Number(v)));
  }

  return {
    VERSION,
    STRATEGIES,
    AGENT_IDS,
    normalizeStrategyKey,
    normalizeAgentVotes,
    encodeAgentVotes,
    createObservation,
    isValidVec16,
    isValidAgentVector
  };
});
