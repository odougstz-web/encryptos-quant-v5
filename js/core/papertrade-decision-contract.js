/**
 * ENCRYPTOS QUANT v5 — Paper Trade Decision Contract
 * Super Panel owns strategy configuration; Paper Trade owns entry authorization.
 * CommonJS + browser UMD. This is an auditable contract, not a cryptographic signature.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.EncryptosPaperTradeDecision = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var VERSION = 1;
  var AUTHORITY = 'SUPER_PANEL';
  var ENGINE = 'PAPER_TRADE';

  function createApproval(input) {
    var data = input && typeof input === 'object' ? input : {};
    var symbol = String(data.symbol || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    var side = String(data.side || 'LONG').toUpperCase();
    var ts = Number(data.ts || Date.now());
    if (!symbol || !['LONG', 'SHORT'].includes(side)) return null;
    return {
      schemaVersion: VERSION,
      authority: AUTHORITY,
      engine: ENGINE,
      decisionId: String(data.decisionId || ('PTD_' + symbol + '_' + ts)),
      symbol: symbol,
      side: side,
      status: data.approved === true ? 'APPROVED' : 'VETOED',
      approved: data.approved === true,
      reason: String(data.reason || ''),
      configRevision: String(data.configRevision || ''),
      configUpdatedAt: Number(data.configUpdatedAt || 0),
      auditAt: ts,
      expiresAt: ts + Math.max(5000, Math.min(120000, Number(data.ttlMs) || 60000)),
      evidence: data.evidence && typeof data.evidence === 'object' ? JSON.parse(JSON.stringify(data.evidence)) : {}
    };
  }

  function validateApproval(decision, expected) {
    var d = decision && typeof decision === 'object' ? decision : {};
    var e = expected && typeof expected === 'object' ? expected : {};
    var now = Number(e.now || Date.now());
    var symbol = String(e.symbol || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (d.schemaVersion !== VERSION || d.authority !== AUTHORITY || d.engine !== ENGINE) return { ok: false, reason: 'Decisão sem autoridade Paper Trade/Super Painel' };
    if (d.status !== 'APPROVED' || d.approved !== true) return { ok: false, reason: String(d.reason || 'Decisão Paper Trade vetada') };
    if (!d.decisionId || !d.symbol || (symbol && d.symbol !== symbol)) return { ok: false, reason: 'Decisão não corresponde à moeda' };
    if (!['LONG', 'SHORT'].includes(String(d.side || '').toUpperCase())) return { ok: false, reason: 'Direção da decisão inválida' };
    if (!Number.isFinite(Number(d.auditAt)) || Number(d.auditAt) > now + 5000 || !Number.isFinite(Number(d.expiresAt)) || Number(d.expiresAt) <= now) return { ok: false, reason: 'Decisão Paper Trade expirada ou com horário inválido' };
    if (e.configRevision && String(d.configRevision || '') !== String(e.configRevision)) return { ok: false, reason: 'Decisão usa uma revisão diferente da configuração do Super Painel' };
    if (e.configUpdatedAt && Number(d.configUpdatedAt) !== Number(e.configUpdatedAt)) return { ok: false, reason: 'Configuração do Super Painel mudou após a auditoria' };
    return { ok: true, decisionId: String(d.decisionId), authority: AUTHORITY, engine: ENGINE };
  }

  return { VERSION: VERSION, AUTHORITY: AUTHORITY, ENGINE: ENGINE, createApproval: createApproval, validateApproval: validateApproval };
});
