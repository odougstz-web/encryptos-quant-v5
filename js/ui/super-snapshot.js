// Read-only handoff. No account, order parameters or execution flags.
(function (root) {
  'use strict';
  const key = 'eq.super.audit.v1';
  const valid = row => typeof row?.symbol === 'string' && /^[A-Z0-9]{1,25}USDT$/.test(row.symbol)
    && ['1m','3m','5m','15m','30m','1h','2h','4h','1d'].includes(row.tf);
  const score = x => Number.isFinite(x) && x >= 0 && x <= 100 ? x : null;
  const label = x => typeof x === 'string' ? x.slice(0, 180) : '';

  function publish(items) {
    try {
      const rows = items.filter(valid).slice(0, 5).map(it => ({
        symbol: it.symbol, tf: it.tf, score: score(it.ensembleScore),
        engine: label(it.chosenEngine?.shortName),
        scores: ['E1','E2','E3'].map(k => score(it.scores?.[k])),
        status: it.readyToEnter ? 'Gatilho local' : label(it.monitoringState) || (it.shieldVeto ? 'Veto local' : 'Em formação'),
        reason: label(it.shieldVeto) || label(it.reason)
      }));
      root.localStorage.setItem(key, JSON.stringify({ts: Date.now(), rows}));
    } catch (_) { /* Storage may be unavailable in a private tab. */ }
  }

  function read() {
    try {
      const {ts, rows} = JSON.parse(root.localStorage.getItem(key));
      const age = Date.now() - ts;
      if (Number.isFinite(ts) && age >= 0 && age < 120000 && Array.isArray(rows)) {
        return rows.slice(0, 5).filter(valid).map(row => ({
          symbol: row.symbol, tf: row.tf, score: score(row.score), ts,
          engine: label(row.engine), status: label(row.status), reason: label(row.reason),
          scores: [0,1,2].map(i => score(row.scores?.[i]))
        }));
      }
    } catch (_) { /* No recent audit. */ }
    return [];
  }
  root.SuperSnapshot = {key, publish, read};
})(globalThis);
