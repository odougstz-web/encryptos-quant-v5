(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.EncryptosPaperAccountLedger = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const SCHEMA_VERSION = 1;
  const DEFAULT_PATH = 'encryptos_v5/paper_execution_ledger';
  const ACTIVE_POSITION_STATES = new Set(['OPEN', 'CLOSING']);
  const ACTIVE_RESERVATION_STATES = new Set(['RESERVED']);
  const MAX_EVENTS = 500;
  const MAX_SHADOW_ROWS = 500;

  function cleanSymbol(value) {
    const symbol = String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    return /^[A-Z0-9]{4,22}$/.test(symbol) ? symbol : '';
  }

  function cleanSide(value) {
    const side = String(value || 'LONG').toUpperCase();
    return side === 'SHORT' || side === 'SELL' ? 'SHORT' : 'LONG';
  }

  function finite(value, fallback = 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }

  function nullableFinite(value) {
    if (value === null || value === undefined || value === '') return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  function clone(value) {
    if (value === undefined) return null;
    return JSON.parse(JSON.stringify(value));
  }

  function stableHash(value) {
    const input = String(value);
    let a = 0x811c9dc5;
    let b = 0x9e3779b9;
    for (let i = 0; i < input.length; i++) {
      const code = input.charCodeAt(i);
      a = Math.imul(a ^ code, 0x01000193) >>> 0;
      b = Math.imul(b ^ (code + i), 0x85ebca6b) >>> 0;
    }
    return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
  }

  function snapshotFingerprint(snapshot) {
    const value = snapshot && typeof snapshot === 'object' ? Object.assign({}, snapshot) : {};
    // Market marks and wall-clock stamps can change every poll; they are not
    // management-state changes and must not force a full RTDB ledger rewrite.
    for (const key of [
      'lastPrice', 'markPrice', 'currentPrice', 'price', 'updatedAt', 'updatedAtMs',
      'lastUpdatedAt', 'lastUpdatedAtMs', 'ts', 'timestamp', 'lastSeenAt',
      'ledgerSyncPending', 'closeInProgress'
    ]) delete value[key];
    return JSON.stringify(value);
  }

  function realizedNetFromSnapshot(snapshot) {
    const p = snapshot && typeof snapshot === 'object' ? snapshot : {};
    const explicit = nullableFinite(p.realizedUsd ?? p.realizedPnlUsd);
    if (explicit !== null) return explicit;
    if (Array.isArray(p.partials)) {
      const values = p.partials.map((part) => nullableFinite(part && (part.netUsd ?? part.realizedUsd))).filter((value) => value !== null);
      if (values.length) return values.reduce((sum, value) => sum + value, 0);
    }
    const roe = nullableFinite(p.realizedRoePct);
    const margin = nullableFinite(p.sizingSnapshot?.plannedMarginUsd ?? p.marginUsd);
    if (roe !== null && margin !== null) return roe * margin / 100;
    return 0;
  }

  function normalizeState(raw) {
    const source = raw && typeof raw === 'object' ? raw : {};
    return {
      schemaVersion: SCHEMA_VERSION,
      revision: Math.max(0, Math.floor(finite(source.revision, 0))),
      updatedAt: Math.max(0, finite(source.updatedAt, 0)),
      reservations: source.reservations && typeof source.reservations === 'object' ? source.reservations : {},
      positions: source.positions && typeof source.positions === 'object' ? source.positions : {},
      events: Array.isArray(source.events) ? source.events.slice(-MAX_EVENTS) : [],
      shadowComparisons: Array.isArray(source.shadowComparisons) ? source.shadowComparisons.slice(-MAX_SHADOW_ROWS) : [],
      reconciliation: source.reconciliation && typeof source.reconciliation === 'object' ? source.reconciliation : null,
      migrations: source.migrations && typeof source.migrations === 'object' ? source.migrations : {},
      daily: source.daily && typeof source.daily === 'object' ? source.daily : null,
      account: source.account && typeof source.account === 'object' ? source.account : null
    };
  }

  // Read-only projection of the canonical book, shared by audit and ML.
  // A tracker, reservation, or open position is not a realized trade.
  // A close awaiting its final history is omitted, not fabricated.
  function readClosedPaperHistory(positions, sourceFilter) {
    const allowed = new Set(['PAPER_CLOUD', 'PAPER_RADAR', 'PAPER_TERMINAL']);
    if (!positions || typeof positions !== 'object' || Array.isArray(positions)) return [];
    return Object.entries(positions).flatMap(([key, position]) => {
      if (!position || position.status !== 'CLOSED' || position.id !== key ||
          !allowed.has(position.source) || (sourceFilter && position.source !== sourceFilter)) return [];
      const close = position.closeRecord;
      const record = close?.history || (close?.id ? close : null);
      if (!record || String(record.id || '') !== key || !position.symbol ||
          String(record.symbol || '').toUpperCase() !== position.symbol) return [];
      return [{ ...record, id:key, symbol:position.symbol, source:position.source,
        netUsd:close.netUsd ?? close.realizedNetUsd ?? close.pnlUsd ?? record.netUsd ?? record.realizedNetUsd ?? record.pnlUsd ?? null,
        ledgerConfirmed:true, ledgerLegacy:position.legacy === true }];
    }).sort((a,b) => {
      const millis = r => { const v = Number(r.closedAt || r.closedSec || 0); return v < 1e12 ? v * 1000 : v; };
      return millis(b) - millis(a);
    });
  }

  function isOpenPosition(position) {
    return Boolean(position && ACTIVE_POSITION_STATES.has(String(position.status || '').toUpperCase()));
  }

  function isActiveReservation(reservation, now) {
    return Boolean(reservation &&
      ACTIVE_RESERVATION_STATES.has(String(reservation.status || '').toUpperCase()) &&
      finite(reservation.expiresAt, 0) > now);
  }

  function pushEvent(state, type, payload, now) {
    state.events.push(Object.assign({
      eventId: 'PLE_' + now + '_' + state.events.length,
      type,
      at: now
    }, payload || {}));
    if (state.events.length > MAX_EVENTS) state.events.splice(0, state.events.length - MAX_EVENTS);
  }

  function activeExposure(state, now) {
    const positions = Object.values(state.positions).filter(isOpenPosition);
    const reservations = Object.values(state.reservations).filter((item) => isActiveReservation(item, now));
    return { positions, reservations, total: positions.length + reservations.length };
  }

  function summarizePosition(position) {
    const p = position && typeof position === 'object' ? position : {};
    const sizing = p.sizingSnapshot && typeof p.sizingSnapshot === 'object' ? p.sizingSnapshot : {};
    const qty = nullableFinite(p.qtyInitial ?? p.initialQty ?? p.quantity ?? sizing.plannedQty);
    const explicitFraction = nullableFinite(p.remWeight ?? p.remainingFraction);
    const rawRemainingQty = nullableFinite(p.qtyOpen ?? p.remQty ?? p.remainingQty);
    const remainingQty = rawRemainingQty !== null
      ? rawRemainingQty
      : (qty !== null ? qty * (explicitFraction === null ? 1 : Math.max(0, Math.min(1, explicitFraction))) : null);
    const derivedFraction = qty > 0 && remainingQty !== null
      ? Math.max(0, Math.min(1, remainingQty / qty))
      : 1;
    return {
      id: String(p.id || p.uid || ''),
      symbol: cleanSymbol(p.symbol),
      side: cleanSide(p.side),
      source: String(p.source || p.ledger || p.owner || 'UNKNOWN'),
      status: String(p.status || 'OPEN').toUpperCase(),
      entry: nullableFinite(p.entry ?? p.entryPrice),
      stop: nullableFinite(p.stop ?? p.activeStop),
      qty,
      remainingQty,
      marginUsd: nullableFinite(p.marginUsd ?? p.margin ?? sizing.plannedMarginUsd),
      notionalUsd: nullableFinite(p.notionalInitial ?? p.notional ?? sizing.plannedNotionalUsd),
      leverage: nullableFinite(p.leverage ?? sizing.sizingLeverage ?? sizing.leverage),
      remainingFraction: explicitFraction === null ? derivedFraction : Math.max(0, Math.min(1, explicitFraction)),
      openedAt: finite(p.openedAt ?? p.openedSec, null),
      signalId: p.signalId ? String(p.signalId) : null,
      snapshot: clone(p)
    };
  }

  function breakEvenProtected(position) {
    const entry = nullableFinite(position?.entry);
    const stop = nullableFinite(position?.stop);
    const side = position?.side;
    if (!(entry > 0 && stop > 0) || (side !== 'LONG' && side !== 'SHORT') ||
        position?.snapshot?.beLocked !== true) return false;
    // Same 0.15% round-trip fee model as PaperExecution. A flag alone proves nothing.
    const dir = side === 'SHORT' ? -1 : 1;
    const feeHalf = 0.0015 / 2;
    const breakEven = entry * (1 + dir * feeHalf) / (1 - dir * feeHalf);
    return dir*(stop-breakEven) >= 0;
  }

  // Read-only projection from the committed ledger. No price or leverage defaults.
  function accountSummary(state) {
    const account = state?.account;
    if (!Number.isFinite(account?.equityUsd) || !(account.initialEquityUsd > 0)) return null;
    const open = Object.values(state.positions || {}).filter(isOpenPosition).map(p => ({
      symbol: cleanSymbol(p.symbol), side: p.side, source: p.source, status: p.status,
      entry: nullableFinite(p.entry), stop: nullableFinite(p.stop), leverage: nullableFinite(p.leverage),
      remainingFraction: nullableFinite(p.remainingFraction),
      breakEvenProtected: breakEvenProtected(p),
      marginUsd: nullableFinite(p.marginUsd), notionalUsd: nullableFinite(p.notionalUsd)
    }));
    function remaining(field) {
      if (open.some(p => !(p[field] > 0) || p.remainingFraction === null ||
          p.remainingFraction < 0 || p.remainingFraction > 1)) return null;
      return open.reduce((sum,p) => sum + p[field] * p.remainingFraction, 0);
    }
    return {
      revision: state.revision, updatedAt: state.updatedAt, openCount: open.length, open,
      equityUsd: account.equityUsd, initialEquityUsd: account.initialEquityUsd,
      realizedNetUsd: nullableFinite(account.realizedNetUsd),
      paperSession: account.paperSession || null,
      marginUsd: remaining('marginUsd'), notionalUsd: remaining('notionalUsd')
    };
  }

  function buildShadowComparison(input = {}) {
    const normalizeDecision = (engine, raw) => {
      const row = raw && typeof raw === 'object' ? raw : {};
      let verdict = String(row.verdict || '').toUpperCase();
      if (!verdict) {
        if (row.approved === true || row.qualified === true || row.readyToEnter === true) verdict = 'APPROVED';
        else if (row.approved === false || row.qualified === false || row.readyToEnter === false) verdict = 'VETOED';
        else verdict = 'NOT_EVALUATED';
      }
      return {
        engine,
        verdict,
        strategyKey: String(row.strategyKey || row.strategy || ''),
        side: row.side ? cleanSide(row.side) : null,
        score: nullableFinite(row.score),
        reason: String(row.reason || row.veto || '').slice(0, 240)
      };
    };
    const decisions = [
      normalizeDecision('SUPER_PANEL_REFERENCE', input.superPanelReference),
      normalizeDecision('CURRENT_CLOUD_AUDIT', input.currentCloudAudit),
      normalizeDecision('CANONICAL_EXECUTION_GATE', input.canonicalExecutionGate)
    ];
    const evaluated = decisions.filter((item) => item.verdict !== 'NOT_EVALUATED');
    const dimensions = ['verdict', 'strategyKey', 'side'];
    const divergences = [];
    for (const dimension of dimensions) {
      const values = new Set(evaluated.map((item) => item[dimension]).filter((value) => value !== null && value !== ''));
      if (values.size > 1) divergences.push(dimension);
    }
    return {
      comparisonId: String(input.comparisonId || ('SHADOW_' + stableHash([
        input.symbol, input.side, input.timestamp || Date.now()
      ].join(':')))),
      mode: 'SHADOW_ONLY',
      timestamp: finite(input.timestamp, Date.now()),
      symbol: cleanSymbol(input.symbol),
      side: cleanSide(input.side),
      decisions,
      evaluatedEngines: evaluated.length,
      agreed: evaluated.length >= 2 && divergences.length === 0,
      divergences
    };
  }

  function reconcileBooks(state, books, now = Date.now()) {
    const bookNames = Object.keys(books || {});
    const expectedSources = new Set();
    if (bookNames.includes('cloud')) expectedSources.add('PAPER_CLOUD');
    if (bookNames.includes('browser')) {
      expectedSources.add('PAPER_RADAR');
      expectedSources.add('PAPER_TERMINAL');
    }
    const sourceScoped = expectedSources.size > 0;
    const canonical = Object.values(state.positions || {}).filter((position) =>
      isOpenPosition(position) &&
      (!sourceScoped || expectedSources.has(String(position.source || '').toUpperCase()))
    );
    const observed = [];
    const discrepancies = [];
    let consistent = 0;

    for (const [bookName, rows] of Object.entries(books || {})) {
      for (const item of Array.isArray(rows) ? rows : []) {
        const normalized = summarizePosition(item);
        if (!normalized.symbol) continue;
        const row = Object.assign({ book: bookName }, normalized);
        observed.push(row);
        if (!normalized.id) {
          discrepancies.push({
            type: 'MISSING_ID',
            symbol: normalized.symbol,
            source: normalized.source,
            book: bookName
          });
        }
      }
    }

    const canonicalById = new Map(canonical.map((item) => [String(item.id), item]));
    const observedById = new Map();
    for (const item of observed) {
      if (!item.id) continue;
      const key = String(item.id);
      if (observedById.has(key)) {
        discrepancies.push({
          type: 'DUPLICATE_ID',
          id: key,
          symbol: item.symbol,
          source: item.source,
          book: item.book
        });
        continue;
      }
      observedById.set(key, item);
    }

    const numericFields = ['entry', 'stop', 'qty', 'remainingQty', 'remainingFraction', 'marginUsd', 'notionalUsd'];
    const differs = (a, b) => {
      if (a === null || a === undefined || b === null || b === undefined) return false;
      const left = Number(a);
      const right = Number(b);
      if (!Number.isFinite(left) || !Number.isFinite(right)) return false;
      return Math.abs(left - right) > Math.max(1e-8, Math.max(Math.abs(left), Math.abs(right)) * 1e-6);
    };

    for (const item of canonical) {
      const local = observedById.get(String(item.id));
      if (!local) {
        discrepancies.push({ type: 'CANONICAL_ONLY', id: item.id, symbol: item.symbol, source: item.source });
        continue;
      }
      const fields = [];
      if (cleanSymbol(item.symbol) !== cleanSymbol(local.symbol)) fields.push('symbol');
      if (cleanSide(item.side) !== cleanSide(local.side)) fields.push('side');
      if (String(item.source || '').toUpperCase() !== String(local.source || '').toUpperCase()) fields.push('source');
      for (const field of numericFields) {
        if (differs(item[field], local[field])) fields.push(field);
      }
      if (fields.length) {
        discrepancies.push({
          type: 'FIELD_MISMATCH',
          id: item.id,
          symbol: item.symbol,
          observedSymbol: local.symbol,
          fields
        });
      } else {
        consistent++;
      }
    }

    for (const item of observed) {
      if (!item.id || canonicalById.has(String(item.id))) continue;
      discrepancies.push({
        type: 'BOOK_ONLY',
        id: item.id,
        symbol: item.symbol,
        source: item.source,
        book: item.book
      });
    }

    const staleReservations = Object.values(state.reservations || {})
      .filter((item) => ACTIVE_RESERVATION_STATES.has(String(item.status || '').toUpperCase()) &&
        finite(item.expiresAt, 0) <= now)
      .map((item) => ({ reservationId: item.reservationId, symbol: item.symbol, type: 'EXPIRED_RESERVATION' }));
    discrepancies.push(...staleReservations);

    return {
      mode: 'OBSERVE_ONLY',
      checkedAt: now,
      sourceScope: sourceScoped ? Array.from(expectedSources) : ['ALL'],
      canonicalOpenCount: canonical.length,
      observedOpenCount: observed.length,
      consistentCount: consistent,
      discrepancyCount: discrepancies.length,
      discrepancies: discrepancies.slice(0, 200)
    };
  }

  // Closed trade diagnostics are immutable after a confirmed history is attached.
  // Large observational fields are moved losslessly to an acknowledged sibling
  // archive. The canonical financial record, ML receipts, structural memory,
  // entry/exit history, reservations and every active snapshot remain in place.
  const ARCHIVE_FIELDS = ['decisionContract', 'paperLiquidationCheckpoints', 'agents12', 'plan', 'signalAudit'];
  function archiveProjection(snapshot, original, extraFields=[]) {
    if (!snapshot || typeof snapshot !== 'object') return null;
    const fields = {};
    for (const k of [...ARCHIVE_FIELDS,...extraFields]) {
      if (!Object.prototype.hasOwnProperty.call(snapshot, k)) continue;
      if (JSON.stringify(snapshot[k]).length < 1024) continue;
      fields[k] = snapshot[k];
    }
    if (!Object.keys(fields).length) return null;
    const next = { ...snapshot };
    for (const k of Object.keys(fields)) delete next[k];
    if (fields.decisionContract && typeof fields.decisionContract === 'object') {
      const contract = fields.decisionContract;
      // The wave episode fallback and historical context still need the exact
      // observed box. Retain scalar labels; no signal or value is regenerated.
      next.decisionContract = Object.fromEntries(Object.entries(contract).filter(([,v]) => v === null || typeof v !== 'object'));
      const box = contract.structureAudit?.microGate?.box;
      if (box) next.decisionContract.structureAudit = {microGate:{box}};
    }
    if (Array.isArray(fields.paperLiquidationCheckpoints) && fields.paperLiquidationCheckpoints.length)
      next.paperLiquidationCheckpoints = fields.paperLiquidationCheckpoints.slice(-1);
    original(fields);
    return next;
  }

  function planDiagnosticArchive(state) {
    const records = [];
    for (const [id,p] of Object.entries(state.positions).sort(([a],[b])=>a.localeCompare(b))) {
      if (p?.status !== 'CLOSED' || p.historyDiagnosticsArchive ||
          !(p.closeRecord?.history || p.closeRecord?.id)) continue;
      const fields = {};
      const snapshot = archiveProjection(p.snapshot,v=>{fields.snapshot=v;});
      const exitSnapshot = archiveProjection(p.closeRecord?.snapshot,v=>{fields.exitSnapshot=v;});
      if (!Object.keys(fields).length) continue;
      records.push({ key:'position:'+id, fields, apply:ref=>{
        if (snapshot) p.snapshot=snapshot;
        if (exitSnapshot) p.closeRecord.snapshot=exitSnapshot;
        p.historyDiagnosticsArchive=ref;
      }});
    }
    for (const ev of state.events) {
      if (ev?.type !== 'CLOSED' || !ev.eventId || !ev.positionId || ev.historyDiagnosticsArchive) continue;
      // A confirmed close is required; never archive an orphan / pending close.
      const p=state.positions[ev.positionId];
      if (p?.status!=='CLOSED' || !(p.closeRecord?.history || p.closeRecord?.id)) continue;
      const fields={};
      const snapshot=archiveProjection(ev.closeRecord?.snapshot,v=>{fields.exitSnapshot=v;},['mlEntryV3']);
      if(!snapshot)continue;
      records.push({key:'event:'+ev.eventId+':'+ev.positionId,fields,apply:ref=>{
        ev.closeRecord.snapshot=snapshot;
        ev.historyDiagnosticsArchive=ref;
      }});
    }
    return records;
  }

  function archiveBatches(records, maxChars=240000) {
    const chunks=[]; let items=[],size=2;
    for (const r of records) {
      const item=[r.key,r.fields], n=JSON.stringify(item).length+1;
      // Skip rather than remove a record that cannot fit in a bounded write.
      if(n>maxChars)continue;
      if(items.length && size+n>maxChars){chunks.push(items);items=[];size=2;}
      items.push(r);size+=n;
    }
    if(items.length)chunks.push(items);
    return chunks;
  }

  async function ledgerHttpError(response, phase) {
    // Avoid echoing request URLs, auth credentials, or arbitrary server text
    // into Telegram/public telemetry. Classify the provider's actual JSON error.
    let detail='';
    try {
      const raw=await response.json();
      const msg=typeof raw?.error==='string'?raw.error:String(raw?.error?.message||'');
      const known=[
        [/mixing.*if-match|if-match.*not supported/i,'CONDITIONAL_QUERY_CONFLICT'],
        [/too large|write.*too big|size limit|writeSizeLimit|payload.*size/i,'PAYLOAD_SIZE'],
        [/too many.*function|trigger/i,'TRIGGER_LIMIT'],
        [/depth|nesting/i,'DEPTH_LIMIT'],
        [/invalid.*key|key.*invalid|invalid.*path/i,'INVALID_KEY'],
        [/permission|denied|unauthorized/i,'PERMISSION'],
        [/json|parse|invalid data/i,'INVALID_JSON'],
        [/timeout|time limit|deadline/i,'TIMEOUT']
      ].find(([re])=>re.test(msg));
      detail=known?.[1] || (msg?'PROVIDER_ERROR_UNCLASSIFIED':'');
    } catch (_) {}
    return new Error('Firebase ledger '+phase+' HTTP '+response.status+(detail?' '+detail:''));
  }

  function createFirebaseLedger(options = {}) {
    const dbUrl = String(options.dbUrl || '').trim().replace(/\/+$/, '');
    const path = String(options.path || DEFAULT_PATH).replace(/^\/+|\/+$/g, '');
    const authSecret = String(options.authSecret || '').trim();
    const fetchImpl = options.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    const now = typeof options.now === 'function' ? options.now : Date.now;
    const maxAttempts = Math.max(1, Math.min(20, Math.floor(finite(options.maxAttempts, 8))));
    const reservationTtlMs = Math.max(10000, Math.min(10 * 60 * 1000, finite(options.reservationTtlMs, 90000)));
    const requestTimeoutMs = Math.max(1000, Math.min(60000, finite(options.requestTimeoutMs, 12000)));
    let cachedState = null;
    let lastArchiveAttempt = 0;
    let archiveStatus = {status:'NOT_CHECKED'};
    const archivePath=path+'_archive_v1';

    function requestSignal() {
      try {
        if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
          return AbortSignal.timeout(requestTimeoutMs);
        }
      } catch (_) {}
      return undefined;
    }

    function assertReady() {
      if (!/^https:\/\/[a-z0-9-]+\.(firebaseio\.com|firebasedatabase\.app)$/i.test(dbUrl)) {
        throw new Error('Firebase URL ausente ou inválida; reserva Paper bloqueada.');
      }
      if (typeof fetchImpl !== 'function') throw new Error('Fetch indisponível; reserva Paper bloqueada.');
      if (!path || path.includes('..')) throw new Error('Caminho do ledger inválido.');
    }

    function makeUrl(target=path) {
      const args=[];
      if(authSecret)args.push('auth='+encodeURIComponent(authSecret));
      return dbUrl+'/'+target+'.json'+(args.length?'?'+args.join('&'):'');
    }

    async function archiveChunk(items) {
      const payload=JSON.stringify(items.map(r=>[r.key,r.fields]));
      const segment='s_'+stableHash(payload);
      const target=archivePath+'/'+segment;
      const url=makeUrl(target);
      // The whole encoded JSON is stored as a string to preserve nulls, arrays,
      // key order and every original field through RTDB normalization.
      const response=await fetchImpl(url,{
        method:'PUT',headers:{'Content-Type':'application/json','If-Match':'null_etag'},
        body:JSON.stringify(payload),signal:requestSignal()
      });
      if(!response.ok && response.status!==412)throw await ledgerHttpError(response,'ARCHIVE PUT');
      if(response.body?.cancel)await response.body.cancel().catch(()=>{});
      // For both new and already-existing segments, prove exact stored content.
      // Never overwrite a hash collision or point to an unconfirmed archive.
      const verified=await fetchImpl(url,{method:'GET',cache:'no-store',signal:requestSignal()});
      if(!verified.ok || await verified.json()!==payload)throw new Error('Firebase ledger ARCHIVE_VERIFY_FAILED');
      return segment;
    }

    async function compactHistory() {
      const at=now();
      if(lastArchiveAttempt && at-lastArchiveAttempt<300000)return archiveStatus;
      lastArchiveAttempt=at;
      try {
        const snap=await requestSnapshot(), state=snap.state;
        const before=JSON.stringify(state).length;
        if(before<(options.archiveThresholdChars??8*1024*1024)){archiveStatus={status:'BELOW_THRESHOLD',before,checkedAt:at};return archiveStatus;}
        const records=planDiagnosticArchive(state);
        const chunks=archiveBatches(records,options.archiveMaxChars??240000);
        if(!chunks.length){archiveStatus={status:'NO_ELIGIBLE_DIAGNOSTICS',before,checkedAt:at};return archiveStatus;}
        let archived=0;
        // Limit parallel I/O; no state is deleted until ALL chunks are verified and
        // one conditional root transaction commits under the original ETag.
        for(let offset=0;offset<chunks.length;offset+=4){
          const batch=chunks.slice(offset,offset+4);
          const segments=await Promise.all(batch.map(archiveChunk));
          for(let i=0;i<batch.length;i++)for(const record of batch[i]){
            record.apply({version:1,segment:segments[i],key:record.key});archived++;
          }
        }
        state.revision++;
        state.updatedAt=now();
        const body=JSON.stringify(state);
        const response=await fetchImpl(makeUrl(),{
          method:'PUT',cache:'no-store',headers:{'Content-Type':'application/json','If-Match':snap.etag},
          signal:requestSignal(),body
        });
        if(response.status===412){archiveStatus={status:'CONCURRENT_RETRY',before,archived,checkedAt:at};return archiveStatus;}
        if(!response.ok)throw await ledgerHttpError(response,'COMPACT PUT');
        if(response.body?.cancel)await response.body.cancel().catch(()=>{});
        cachedState=clone(state);
        archiveStatus={status:'COMPACTED',before,after:body.length,archived,segments:chunks.length,revision:state.revision,checkedAt:now()};
        return archiveStatus;
      }catch(error){
        archiveStatus={status:'FAILED',reason:String(error?.message||'ARCHIVE_FAILED').startsWith('Firebase ledger')?String(error.message).slice(0,110):'ARCHIVE_TRANSPORT_UNAVAILABLE',checkedAt:now()};
        return archiveStatus;
      }
    }

    // Audits may explicitly rehydrate one record without inflating every
    // transaction or the active browser/worker book.
    async function readArchivedDiagnostics(ref) {
      if(ref?.version!==1||!/^s_[0-9a-f]{16}$/.test(ref.segment||'')||typeof ref.key!=='string')return null;
      const response=await fetchImpl(makeUrl(archivePath+'/'+ref.segment),{method:'GET',cache:'no-store',signal:requestSignal()});
      if(!response.ok)throw await ledgerHttpError(response,'ARCHIVE GET');
      const payload=await response.json();
      if(typeof payload!=='string'||'s_'+stableHash(payload)!==ref.segment)throw new Error('Firebase ledger ARCHIVE_VERIFY_FAILED');
      return JSON.parse(payload).find(r=>Array.isArray(r)&&r[0]===ref.key)?.[1]??null;
    }


    async function readFullPosition(id) {
      if(typeof id!=='string'||!(/^[A-Za-z0-9_-]{1,120}$/).test(id))return null;
      const response=await fetchImpl(makeUrl(path+'/positions/'+id),{method:'GET',cache:'no-store',signal:requestSignal()});
      if(!response.ok)throw await ledgerHttpError(response,'GET');
      const row=await response.json();
      if(!row||row.id!==id)return null;
      if(row.historyDiagnosticsArchive){
        const original=await readArchivedDiagnostics(row.historyDiagnosticsArchive);
        if(!original)throw new Error('Firebase ledger ARCHIVE_VERIFY_FAILED');
        if(original.snapshot)row.snapshot={...row.snapshot,...original.snapshot};
        if(original.exitSnapshot)row.closeRecord.snapshot={...row.closeRecord.snapshot,...original.exitSnapshot};
      }
      return row;
    }

    async function requestSnapshot() {
      const readSnapshot = () => fetchImpl(makeUrl(), {
        method: 'GET',
        cache: 'no-store',
        headers: { Accept: 'application/json', 'X-Firebase-ETag': 'true' },
        signal: requestSignal()
      });
      let response;
      try {
        response = await readSnapshot().catch(() => readSnapshot());
      } catch (error) {
        const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
        throw new Error(timedOut
          ? 'Tempo limite ao ler o Ledger Paper no Firebase.'
          : 'Falha de conexão ao ler o Ledger Paper no Firebase.');
      }
      if (!response.ok) throw await ledgerHttpError(response,'GET');
      const etag = response.headers && (response.headers.get('ETag') || response.headers.get('etag'));
      if (!etag) throw new Error('Firebase não retornou ETag; reserva atômica indisponível.');
      const state = normalizeState(await response.json());
      cachedState = clone(state);
      return { state, etag };
    }

    async function transact(mutator) {
      assertReady();
      let lastConflict = null;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        const snapshot = await requestSnapshot();
        const state = snapshot.state;
        const result = mutator(state);
        if (result && result.write === false) return result.value;
        state.revision += 1;
        state.updatedAt = now();
        const response = await fetchImpl(makeUrl(), {
          method: 'PUT',
          cache: 'no-store',
          signal: requestSignal(),
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            'If-Match': snapshot.etag
          },
          body: JSON.stringify(state)
        }).catch(() => {
          throw new Error('Firebase não confirmou a gravação do Ledger Paper. O estado precisa ser consultado antes de repetir.');
        });
        if (response.status === 412) {
          lastConflict = new Error('Firebase ledger ETag conflict');
          continue;
        }
        if (!response.ok) throw await ledgerHttpError(response,'PUT');
        if(response.body?.cancel)await response.body.cancel().catch(()=>{});
        cachedState = clone(state);
        return result ? result.value : { ok: true, revision: state.revision };
      }
      throw new Error('Conflito concorrente no ledger Paper após ' + maxAttempts + ' tentativas: ' + (lastConflict?.message || 'ETag'));
    }

    async function read() {
      assertReady();
      return (await requestSnapshot()).state;
    }

    async function importLegacyOpenPositions(rows, sourceLabel = 'LEGACY_IMPORT') {
      const incoming = (Array.isArray(rows) ? rows : []).map(summarizePosition).filter((p) => p.id && p.symbol);
      if (!incoming.length) return { ok: true, imported: 0, updated: 0 };
      return transact((state) => {
        let imported = 0;
        let updated = 0;
        const timestamp = now();
        for (const p of incoming) {
          const existing = state.positions[p.id];
          const reservationKey = 'legacy_' + stableHash(p.source + ':' + p.id);
          const reservation = state.reservations[reservationKey];
          if (existing && String(existing.status).toUpperCase() === 'CLOSED') continue;
          if (existing && isOpenPosition(existing)) {
            if (String(existing.source) === String(p.source)) {
              const snapshotChanged = snapshotFingerprint(existing.snapshot) !== snapshotFingerprint(p.snapshot);
              const heartbeatDue = timestamp - finite(existing.lastSeenAt, 0) >= 60000;
              if (snapshotChanged || heartbeatDue) {
                existing.snapshot = p.snapshot;
                existing.lastSeenAt = timestamp;
                existing.entry = p.entry ?? existing.entry;
                existing.stop = p.stop ?? existing.stop;
                existing.qty = p.qty ?? existing.qty;
                existing.remainingQty = p.remainingQty ?? existing.remainingQty;
                existing.remainingFraction = p.remainingFraction;
                existing.marginUsd = p.marginUsd ?? existing.marginUsd;
                existing.notionalUsd = p.notionalUsd ?? existing.notionalUsd;
                existing.leverage = p.leverage ?? existing.leverage;
                updated++;
              }
            }
            continue;
          }
          state.reservations[reservationKey] = reservation || {
            reservationId: reservationKey,
            idempotencyKey: 'LEGACY:' + p.source + ':' + p.id,
            positionId: p.id,
            symbol: p.symbol,
            side: p.side,
            source: p.source,
            status: 'OPEN',
            legacy: true,
            createdAt: timestamp,
            updatedAt: timestamp,
            expiresAt: 0,
            marginUsd: p.marginUsd
          };
          state.positions[p.id] = Object.assign({}, p, {
            id: p.id,
            status: 'OPEN',
            reservationId: reservationKey,
            source: p.source,
            realizedNetUsd: realizedNetFromSnapshot(p.snapshot),
            openedAt: p.openedAt || timestamp,
            updatedAt: timestamp,
            lastSeenAt: timestamp,
            legacy: true
          });
          imported++;
        }
        if (imported || updated) pushEvent(state, 'LEGACY_IMPORT', { source: sourceLabel, imported, updated }, timestamp);
        return { write: imported + updated > 0, value: { ok: true, imported, updated } };
      });
    }

    async function bootstrapLegacyBook(bookKey, openRows, closedRows, sourceLabel = 'LEGACY_BOOTSTRAP') {
      const key = String(bookKey || '').trim().replace(/[^A-Za-z0-9_-]/g, '').slice(0, 80);
      if (!key) throw new Error('Identificador de migração legado ausente.');
      const incomingOpen = (Array.isArray(openRows) ? openRows : [])
        .map(summarizePosition).filter((p) => p.id && p.symbol);
      const incomingClosed = (Array.isArray(closedRows) ? closedRows : [])
        .filter((row) => row && typeof row === 'object' && String(row.id || row.uid || '').trim());
      return transact((state) => {
        state.migrations = state.migrations && typeof state.migrations === 'object' ? state.migrations : {};
        if (state.migrations[key] && state.migrations[key].completedAt) {
          return { write: false, value: { ok: true, skipped: true, bookKey: key, importedOpen: 0, importedClosed: 0 } };
        }
        const timestamp = now();
        let importedOpen = 0;
        let updatedOpen = 0;
        let importedClosed = 0;
        for (const p of incomingOpen) {
          const existing = state.positions[p.id];
          if (existing && String(existing.status).toUpperCase() === 'CLOSED') continue;
          if (existing && isOpenPosition(existing)) {
            if (String(existing.source) === String(p.source)) {
              const changed = snapshotFingerprint(existing.snapshot) !== snapshotFingerprint(p.snapshot);
              if (changed) {
                existing.snapshot = p.snapshot;
                existing.lastSeenAt = timestamp;
                existing.entry = p.entry ?? existing.entry;
                existing.stop = p.stop ?? existing.stop;
                existing.qty = p.qty ?? existing.qty;
                existing.remainingQty = p.remainingQty ?? existing.remainingQty;
                existing.remainingFraction = p.remainingFraction;
                existing.marginUsd = p.marginUsd ?? existing.marginUsd;
                existing.notionalUsd = p.notionalUsd ?? existing.notionalUsd;
                existing.leverage = p.leverage ?? existing.leverage;
                updatedOpen++;
              }
            }
            continue;
          }
          const reservationKey = 'legacy_' + stableHash(p.source + ':' + p.id);
          state.reservations[reservationKey] = {
            reservationId: reservationKey,
            idempotencyKey: 'LEGACY:' + p.source + ':' + p.id,
            positionId: p.id,
            symbol: p.symbol,
            side: p.side,
            source: p.source,
            status: 'OPEN',
            legacy: true,
            createdAt: timestamp,
            updatedAt: timestamp,
            expiresAt: 0,
            marginUsd: p.marginUsd
          };
          state.positions[p.id] = Object.assign({}, p, {
            id: p.id, status: 'OPEN', reservationId: reservationKey, source: p.source,
            realizedNetUsd: realizedNetFromSnapshot(p.snapshot),
            openedAt: p.openedAt || timestamp, updatedAt: timestamp, lastSeenAt: timestamp, legacy: true
          });
          importedOpen++;
        }
        for (const row of incomingClosed) {
          const id = String(row.id || row.uid).trim();
          const symbol = cleanSymbol(row.symbol);
          if (!symbol || state.positions[id]) continue;
          const source = String(row.source || row.ledger || sourceLabel || 'LEGACY').toUpperCase();
          const closedAt = finite(row.closedAt || row.closedAtMs || row.closedSec, timestamp);
          state.positions[id] = {
            id, symbol, side: cleanSide(row.side), source, status: 'CLOSED',
            entry: nullableFinite(row.entry), stop: nullableFinite(row.stop || row.finalStop),
            qty: nullableFinite(row.qtyInitial || row.initialQty || row.quantity),
            remainingQty: 0, remainingFraction: 0,
            marginUsd: nullableFinite(row.marginUsd || row.margin),
            notionalUsd: nullableFinite(row.notionalInitial || row.notional),
            leverage: nullableFinite(row.leverage),
            openedAt: finite(row.openedAt || row.openedSec, timestamp),
            closedAt, updatedAt: timestamp, lastSeenAt: timestamp,
            snapshot: clone(row), closeRecord: clone(row), legacy: true
          };
          importedClosed++;
        }
        state.migrations[key] = {
          completedAt: timestamp,
          source: String(sourceLabel || 'LEGACY_BOOTSTRAP').slice(0, 100),
          importedOpen, updatedOpen, importedClosed,
          observedOpen: incomingOpen.length, observedClosed: incomingClosed.length
        };
        pushEvent(state, 'LEGACY_BOOK_BOOTSTRAP', {
          bookKey: key, source: state.migrations[key].source,
          importedOpen, updatedOpen, importedClosed
        }, timestamp);
        return { value: { ok: true, skipped: false, bookKey: key, importedOpen, updatedOpen, importedClosed } };
      });
    }

    async function initializeAccount(input = {}) {
      const equityUsd = finite(input.equityUsd, 0);
      if (!(equityUsd > 0)) return { ok: false, reason: 'Saldo inicial Paper inválido; conta canônica não inicializada.' };
      return transact((state) => {
        if (state.account && (state.account.paperSession || finite(state.account.equityUsd, 0) > 0)) {
          return { write: false, value: { ok: true, initialized: false, account: clone(state.account) } };
        }
        const timestamp = now();
        const date = new Date(timestamp).toISOString().slice(0, 10);
        const dailyInput = input.daily && typeof input.daily === 'object' ? input.daily : {};
        state.account = {
          initialEquityUsd: equityUsd,
          equityUsd,
          realizedNetUsd: 0,
          createdAt: timestamp,
          updatedAt: timestamp,
          source: String(input.source || 'LEGACY_ACCOUNT_MIGRATION').slice(0, 100)
        };
        state.daily = {
          date,
          tradesOpened: Math.max(0, Math.floor(finite(dailyInput.tradesOpened, 0))),
          netUsd: finite(dailyInput.netUsd, 0),
          startingEquityUsd: Math.max(0, Number((equityUsd - finite(dailyInput.netUsd, 0)).toFixed(8))),
          consecutiveLosses: Math.max(0, Math.floor(finite(dailyInput.consecutiveLosses, 0))),
          pauseUntilTs: Math.max(0, finite(dailyInput.pauseUntilTs, 0))
        };
        pushEvent(state, 'ACCOUNT_INITIALIZED', {
          equityUsd,
          source: state.account.source,
          importedDailyCount: state.daily.tradesOpened
        }, timestamp);
        return { value: { ok: true, initialized: true, account: clone(state.account), daily: clone(state.daily) } };
      });
    }

    // New training session, not a historical rewrite. Explicit, idempotent, flat-book only.
    async function beginPaperSession(input = {}) {
      const id=String(input.id||''),initialBrl=Number(input.initialBrl),brlPerUsd=Number(input.brlPerUsd);
      if(!/^[A-Za-z0-9_-]{6,80}$/.test(id)||!(initialBrl>0&&brlPerUsd>0&&Number.isFinite(initialBrl)&&Number.isFinite(brlPerUsd)))
        return {ok:false,reason:'PAPER_SESSAO_INVALIDA'};
      return transact(state=>{
        const current=state.account,at=now();
        if(current?.paperSession?.id===id)return {write:false,value:{ok:true,idempotent:true,account:clone(current)}};
        if(!current||Number(current.initialEquityUsd)!==Number(input.expectedInitialEquityUsd))
          return {write:false,value:{ok:false,reason:'PAPER_SESSAO_CONTA_DIVERGENTE'}};
        if(activeExposure(state,at).total)
          return {write:false,value:{ok:false,reason:'PAPER_SESSAO_AGUARDA_POSICOES_E_RESERVAS'}};
        const archived=clone(current);delete archived.previousSessions;
        const equityUsd=Number((initialBrl/brlPerUsd).toFixed(8));
        state.account={initialEquityUsd:equityUsd,equityUsd,realizedNetUsd:0,createdAt:at,updatedAt:at,source:'PAPER_BRL_TRAINING',
          paperSession:{id,initialBrl,brlPerUsd,startedAt:at,legacyInitialEquityUsd:current.initialEquityUsd,fxDate:String(input.fxDate||''),fxSource:'BCB_PTAX_VENDA'},
          previousSessions:[...(Array.isArray(current.previousSessions)?current.previousSessions:[]),{...archived,endedAt:at,finalDaily:clone(state.daily)}]};
        state.daily={date:new Date(at).toISOString().slice(0,10),tradesOpened:0,netUsd:0,startingEquityUsd:equityUsd,consecutiveLosses:0,pauseUntilTs:0};
        pushEvent(state,'PAPER_SESSION_STARTED',{sessionId:id,initialBrl,brlPerUsd,equityUsd},at);
        return {value:{ok:true,account:clone(state.account)}};
      });
    }

    async function reserveOpen(input = {}) {
      const symbol = cleanSymbol(input.symbol);
      const side = cleanSide(input.side);
      const source = String(input.source || 'UNKNOWN').slice(0, 80);
      const owner = String(input.owner || source).slice(0, 120);
      const idempotencyKey = String(input.idempotencyKey || '').trim().slice(0, 240);
      const marginUsd = finite(input.marginUsd, 0);
      const notionalUsd = finite(input.notionalUsd, 0);
      const policy = input.policy || {};
      if (!symbol) return { ok: false, reason: 'Símbolo inválido para reserva Paper.' };
      if (!idempotencyKey) return { ok: false, reason: 'Chave de idempotência ausente; abertura Paper bloqueada.' };
      if (marginUsd < 0 || notionalUsd < 0) return { ok: false, reason: 'Margem/notional inválidos.' };
      const reservationKey = 'r_' + stableHash(idempotencyKey);
      const timestamp = now();
      return transact((state) => {
        const session=state.account?.paperSession;
        if(session&&(policy.paperSessionId!==session.id||!(state.account.equityUsd>0)||!(marginUsd>0&&notionalUsd>0)||
          !(Number(policy.paperRiskUsd)>0&&Number(policy.paperRiskPct)>0&&Number(policy.paperRiskPct)<=3&&Number(policy.paperRiskUsd)<=state.account.equityUsd*Number(policy.paperRiskPct)/100+1e-8)))
          return {write:false,value:{ok:false,reason:'PAPER_SESSAO_DIMENSIONAMENTO_DESATUALIZADO'}};
        if(session&&policy.paperMarginPct!=null&&(!(Number(policy.paperMarginPct)>0&&Number(policy.paperMarginPct)<=100&&Number(policy.paperLossRoePct)>0&&Number(policy.paperLossRoePct)<=50)||
          marginUsd>state.account.equityUsd*Number(policy.paperMarginPct)/100+1e-8||
          Number(policy.paperRiskUsd)>marginUsd*Number(policy.paperLossRoePct)/100+1e-8))
          return {write:false,value:{ok:false,reason:'PAPER_ORCAMENTO_MARGEM_DESATUALIZADO'}};
        for (const reservation of Object.values(state.reservations)) {
          if (reservation.status === 'RESERVED' && finite(reservation.expiresAt, 0) <= timestamp) {
            reservation.status = 'EXPIRED';
            reservation.updatedAt = timestamp;
          }
        }
        const existing = state.reservations[reservationKey];
        if (existing) {
          if (existing.idempotencyKey !== idempotencyKey) {
            return { write: false, value: { ok: false, reason: 'Colisão de chave de idempotência; reserva recusada.' } };
          }
          if (idempotencyKey.startsWith('PAPER_SETUP:') &&
              (existing.owner!==owner || existing.source!==source)) {
            return {write:false,value:{ok:false,reason:'Esta vela já tem uma reserva Paper de outro executor.'}};
          }
          if (idempotencyKey.startsWith('PAPER_SETUP:') && String(existing.status).toUpperCase()==='RESERVED') {
            return {write:false,value:{ok:false,reason:'Esta vela já tem uma reserva Paper em confirmação.'}};
          }
          if (['RESERVED', 'OPEN', 'CLOSING', 'CLOSED'].includes(String(existing.status).toUpperCase())) {
            return { write: false, value: { ok: true, idempotent: true, status: existing.status, reservation: clone(existing), position: clone(state.positions[existing.positionId] || null) } };
          }
          return { write: false, value: { ok: false, reason: 'Esta ordem já foi liberada/expirada; use um novo sinal.' } };
        }
        const todayKey = new Date(timestamp).toISOString().slice(0, 10);
        if (!state.daily || state.daily.date !== todayKey) {
          state.daily = { date: todayKey, tradesOpened: 0, netUsd: 0, startingEquityUsd: Math.max(0, finite(state.account?.equityUsd, finite(policy.equityUsd, 0))), consecutiveLosses: 0, pauseUntilTs: 0 };
        }
        const daily = state.daily;
        const maxTradesPerDay = Math.max(0, Math.floor(finite(policy.maxTradesPerDay, 0)));
        const maxDailyDdPct = Math.max(0, finite(policy.maxDailyDdPct, 0));
        const maxConsecutiveLosses = Math.max(0, Math.floor(finite(policy.maxConsecutiveLosses, 0)));
        const pauseMinutes = Math.max(0, finite(policy.pauseMinutes, 60));
        const activeDailyReservations = Object.values(state.reservations || {}).filter((reservation) =>
          String(reservation.status || '').toUpperCase() === 'RESERVED' &&
          finite(reservation.expiresAt, 0) > timestamp &&
          new Date(finite(reservation.createdAt, 0)).toISOString().slice(0, 10) === todayKey
        ).length;
        const dailyCommittedAndReserved = Math.max(0, Math.floor(finite(daily.tradesOpened, 0))) + activeDailyReservations;
        if (maxTradesPerDay > 0 && dailyCommittedAndReserved >= maxTradesPerDay) {
          return { write: false, value: { ok: false, reason: 'Limite diário global de operações (' + dailyCommittedAndReserved + '/' + maxTradesPerDay + ', incluindo reservas).' } };
        }
        if (policy.maxConsecutiveLosses !== 0 && finite(daily.pauseUntilTs, 0) > timestamp) {
          return { write: false, value: { ok: false, reason: 'Pausa disciplinar global ativa até ' + new Date(daily.pauseUntilTs).toISOString() + '.' } };
        }
        const equityForDailyGuard = finite(state.account?.equityUsd, finite(policy.equityUsd, 0));
        if (maxDailyDdPct > 0 && equityForDailyGuard > 0 &&
            finite(daily.netUsd, 0) <= -(Math.max(1, finite(daily.startingEquityUsd, equityForDailyGuard)) * maxDailyDdPct / 100)) {
          return { write: false, value: { ok: false, reason: 'Disjuntor diário global atingido (' + maxDailyDdPct + '%).' } };
        }
        if (maxConsecutiveLosses > 0 && finite(daily.consecutiveLosses, 0) >= maxConsecutiveLosses) {
          return { write: false, value: { ok: false, reason: 'Limite global de perdas consecutivas atingido. O fim da pausa não zera a sequência; a virada do dia UTC reinicia o contador.' } };
        }
        const exposure = activeExposure(state, timestamp);
        const duplicate = exposure.positions.concat(exposure.reservations).find((item) => cleanSymbol(item.symbol) === symbol);
        if (duplicate) {
          return { write: false, value: { ok: false, reason: symbol + ' já possui posição ou reserva ativa (' + (duplicate.source || 'Paper') + ').' } };
        }
        const maxTotal = Math.max(0, Math.floor(finite(policy.maxOpenPositions, 0)));
        const maxLong = Math.max(0, Math.floor(finite(policy.maxOpenLong, 0)));
        const maxShort = Math.max(0, Math.floor(finite(policy.maxOpenShort, 0)));
        const activeSideCount = exposure.positions.concat(exposure.reservations)
          .filter((item) => cleanSide(item.side) === side).length;
        if (maxTotal > 0 && exposure.total >= maxTotal) {
          return { write: false, value: { ok: false, reason: 'Limite global de posições (' + exposure.total + '/' + maxTotal + ').' } };
        }
        if (side === 'LONG' && maxLong > 0 && activeSideCount >= maxLong) {
          return { write: false, value: { ok: false, reason: 'Limite global LONG (' + activeSideCount + '/' + maxLong + ').' } };
        }
        if (side === 'SHORT' && maxShort > 0 && activeSideCount >= maxShort) {
          return { write: false, value: { ok: false, reason: 'Limite global SHORT (' + activeSideCount + '/' + maxShort + ').' } };
        }
        const usedMargin = exposure.positions.reduce((sum, p) =>
          sum + Math.max(0, finite(p.marginUsd, 0)) * Math.max(0, Math.min(1, finite(p.remainingFraction, 1))), 0) +
          exposure.reservations.reduce((sum, p) => sum + Math.max(0, finite(p.marginUsd, 0)), 0);
        const equityUsd = finite(state.account?.equityUsd, finite(policy.equityUsd, 0));
        if (equityUsd > 0 && usedMargin + marginUsd > equityUsd + 1e-8) {
          return { write: false, value: { ok: false, reason: 'Margem Paper disponível insuficiente no ledger compartilhado.' } };
        }
        const reservation = {
          reservationId: reservationKey,
          idempotencyKey,
          positionId: 'PAPER_' + stableHash(idempotencyKey),
          symbol,
          side,
          source,
          owner,
          status: 'RESERVED',
          marginUsd,
          notionalUsd,
          createdAt: timestamp,
          updatedAt: timestamp,
          expiresAt: timestamp + reservationTtlMs,
          ...(session?{paperSessionId:session.id,paperRiskUsd:Number(policy.paperRiskUsd),paperRiskPct:Number(policy.paperRiskPct),...(policy.paperMarginPct!=null?{paperMarginPct:Number(policy.paperMarginPct),paperLossRoePct:Number(policy.paperLossRoePct)}:{})}:{}),
          dailyPolicy: { maxTradesPerDay, maxDailyDdPct, maxConsecutiveLosses, pauseMinutes, lossStreakPauseDisabled: policy.maxConsecutiveLosses === 0, equityUsd: finite(policy.equityUsd, 0) }
        };
        state.reservations[reservationKey] = reservation;
        pushEvent(state, 'RESERVED', { reservationId: reservationKey, positionId: reservation.positionId, symbol, side, source }, timestamp);
        return { value: { ok: true, idempotent: false, reservation: clone(reservation), position: null } };
      });
    }

    async function commitOpen(reservationId, position) {
      const key = String(reservationId || '').trim();
      const incoming = position && typeof position === 'object' ? clone(position) : null;
      if (!key || !incoming) return { ok: false, reason: 'Reserva/posição ausente.' };
      return transact((state) => {
        const reservation = state.reservations[key];
        if (!reservation) return { write: false, value: { ok: false, reason: 'Reserva Paper não encontrada.' } };
        if (reservation.status === 'OPEN') return { write: false, value: { ok: true, idempotent: true, position: clone(state.positions[reservation.positionId]) } };
        if (reservation.status !== 'RESERVED') return { write: false, value: { ok: false, reason: 'Reserva não está ativa (' + reservation.status + ').' } };
        const timestamp = now();
        const session=state.account?.paperSession;
        if(session&&(reservation.paperSessionId!==session.id||incoming.sizingSnapshot?.paperSessionId!==session.id||!(state.account.equityUsd>0)||
          !(Number(incoming.sizingSnapshot?.plannedMaxLossUsd)>0&&Number(incoming.sizingSnapshot?.plannedMaxLossUsd)<=reservation.paperRiskUsd+1e-8&&reservation.paperRiskUsd<=state.account.equityUsd*reservation.paperRiskPct/100+1e-8)))
          return {write:false,value:{ok:false,reason:'PAPER_SESSAO_DIMENSIONAMENTO_DESATUALIZADO'}};
        if(session&&reservation.paperMarginPct!=null&&(
          !(Number(incoming.sizingSnapshot?.plannedMarginUsd)>0)||
          Number(incoming.sizingSnapshot.plannedMarginUsd)>state.account.equityUsd*reservation.paperMarginPct/100+1e-8||
          Number(incoming.sizingSnapshot.plannedMaxLossUsd)>Number(incoming.sizingSnapshot.plannedMarginUsd)*reservation.paperLossRoePct/100+1e-8))
          return {write:false,value:{ok:false,reason:'PAPER_ORCAMENTO_MARGEM_DESATUALIZADO'}};
        const deadline = incoming.paperEntryValidBeforeMs;
        // A new canonical open must not use a proof that lapsed during I/O.
        // Run this after every GET, also on a retry after an ETag conflict.
        if (reservation.source === 'PAPER_CLOUD' && deadline !== undefined) {
          if (!Number.isSafeInteger(deadline) || deadline <= 0) {
            return { write: false, value: { ok: false, reason: 'LEGADO_V14_RECIBO_DIVERGENTE' } };
          }
          if (timestamp >= deadline) {
            return { write: false, value: { ok: false, reason: 'LEGADO_V14_INTRABAR_EXPIRADO' } };
          }
        }
        if (finite(reservation.expiresAt, 0) <= timestamp) {
          reservation.status = 'EXPIRED';
          reservation.updatedAt = timestamp;
          return { value: { ok: false, reason: 'Reserva Paper expirou antes da confirmação.' } };
        }
        const id = String(incoming.id || incoming.uid || '');
        if (id !== reservation.positionId) return { write: false, value: { ok: false, reason: 'ID de posição não corresponde à reserva.' } };
        const symbol = cleanSymbol(incoming.symbol);
        const side = cleanSide(incoming.side);
        if (symbol !== reservation.symbol || side !== reservation.side) {
          return { write: false, value: { ok: false, reason: 'Posição não corresponde ao símbolo/direção reservados.' } };
        }
        const reservationPolicy = reservation.dailyPolicy || {};
        const todayKey = new Date(timestamp).toISOString().slice(0, 10);
        if (!state.daily || state.daily.date !== todayKey) {
          state.daily = { date: todayKey, tradesOpened: 0, netUsd: 0, startingEquityUsd: Math.max(0, finite(state.account?.equityUsd, finite(reservationPolicy.equityUsd, 0))), consecutiveLosses: 0, pauseUntilTs: 0 };
        }
        const daily = state.daily;
        const maxTradesPerDay = Math.max(0, Math.floor(finite(reservationPolicy.maxTradesPerDay, 0)));
        const activeDailyReservations = Object.values(state.reservations || {}).filter((row) =>
          row !== reservation && String(row.status || '').toUpperCase() === 'RESERVED' &&
          finite(row.expiresAt, 0) > timestamp &&
          new Date(finite(row.createdAt, 0)).toISOString().slice(0, 10) === todayKey
        ).length;
        const dailyTotal = Math.max(0, Math.floor(finite(daily.tradesOpened, 0))) + activeDailyReservations;
        const maxDailyDdPct = Math.max(0, finite(reservationPolicy.maxDailyDdPct, 0));
        const equityForDailyGuard = Math.max(0, finite(state.account?.equityUsd, finite(reservationPolicy.equityUsd, 0)));
        const maxConsecutiveLosses = Math.max(0, Math.floor(finite(reservationPolicy.maxConsecutiveLosses, 0)));
        if (maxTradesPerDay > 0 && dailyTotal >= maxTradesPerDay) {
          return { write: false, value: { ok: false, reason: 'Limite diário atingido antes do commit; reserva bloqueada.' } };
        }
        if (reservationPolicy.lossStreakPauseDisabled !== true && finite(daily.pauseUntilTs, 0) > timestamp) {
          return { write: false, value: { ok: false, reason: 'Pausa disciplinar global ativa antes do commit.' } };
        }
        if (maxDailyDdPct > 0 && equityForDailyGuard > 0 &&
            finite(daily.netUsd, 0) <= -(Math.max(1, finite(daily.startingEquityUsd, equityForDailyGuard)) * maxDailyDdPct / 100)) {
          return { write: false, value: { ok: false, reason: 'Disjuntor diário global atingido antes do commit.' } };
        }
        if (maxConsecutiveLosses > 0 && finite(daily.consecutiveLosses, 0) >= maxConsecutiveLosses) {
          return { write: false, value: { ok: false, reason: 'Limite global de perdas consecutivas atingido antes do commit. O fim da pausa não zera a sequência.' } };
        }
        const p = summarizePosition(Object.assign({}, incoming, { source: incoming.source || reservation.source }));
        const committedMargin = p.marginUsd === null ? 0 : p.marginUsd;
        const committedNotional = p.notionalUsd === null ? 0 : p.notionalUsd;
        if ((reservation.marginUsd > 0 && committedMargin > reservation.marginUsd + 1e-8) ||
            (reservation.notionalUsd > 0 && committedNotional > reservation.notionalUsd + 1e-8)) {
          return { write: false, value: { ok: false, reason: 'Tamanho final da posição excede a margem/notional reservados.' } };
        }
        if ((reservation.marginUsd > 0 && committedMargin <= 0) ||
            (reservation.notionalUsd > 0 && committedNotional <= 0)) {
          return { write: false, value: { ok: false, reason: 'Posição não informa margem/notional suficientes para validar a reserva.' } };
        }
        const record = Object.assign({}, p, {
          id,
          status: 'OPEN',
          reservationId: key,
          source: String(incoming.source || reservation.source),
          openedAt: p.openedAt || timestamp,
          realizedNetUsd: 0,
          updatedAt: timestamp,
          lastSeenAt: timestamp,
          legacy: false,
          ...(session?{paperSessionId:session.id}:{} )
        });
        state.positions[id] = record;
        state.daily.tradesOpened = Math.max(0, Math.floor(finite(state.daily.tradesOpened, 0))) + 1;
        reservation.status = 'OPEN';
        reservation.updatedAt = timestamp;
        reservation.openedAt = timestamp;
        pushEvent(state, 'OPENED', { reservationId: key, positionId: id, symbol, side, source: record.source }, timestamp);
        return { value: { ok: true, idempotent: false, position: clone(record) } };
      });
    }

    async function releaseReservation(reservationId, reason = 'RELEASED') {
      const key = String(reservationId || '').trim();
      return transact((state) => {
        const reservation = state.reservations[key];
        if (!reservation) return { write: false, value: { ok: true, missing: true } };
        if (reservation.status === 'RELEASED' || reservation.status === 'EXPIRED') {
          return { write: false, value: { ok: true, idempotent: true, status: reservation.status } };
        }
        if (reservation.status !== 'RESERVED') {
          return { write: false, value: { ok: false, reason: 'A reserva já foi confirmada; não pode ser liberada.' } };
        }
        reservation.status = 'RELEASED';
        reservation.reason = String(reason || 'RELEASED').slice(0, 180);
        reservation.updatedAt = now();
        pushEvent(state, 'RESERVATION_RELEASED', { reservationId: key, reason: reservation.reason }, reservation.updatedAt);
        return { value: { ok: true } };
      });
    }

    function snapshotRevisionOf(position) {
      const revision = Number(position?.snapshotRevision ?? 0);
      return Number.isSafeInteger(revision) && revision >= 0 ? revision : 0;
    }

    // A retry after an ETag mismatch must never make an older replay frame authoritative.
    function checkPaperExitFrame(existing, next, options) {
      if (!options?.paperExit) return null;
      if (options.paperExit.expectedSnapshotRevision !== snapshotRevisionOf(existing)) {
        return { ok: false, code: 'PAPER_EXIT_STALE_SNAPSHOT', reason: 'Snapshot Paper mudou; recarregue antes de repetir.' };
      }
      const previousCursor = Number(existing.snapshot?.lastTickSec || existing.snapshot?.openedSec || 0);
      const cursor = Number(next?.lastTickSec);
      if (!Number.isSafeInteger(cursor) || !Number.isFinite(previousCursor) || cursor <= previousCursor) {
        return { ok: false, code: 'PAPER_EXIT_CURSOR_REGRESSION', reason: 'Cursor do Paper não avançou.' };
      }
      return null;
    }

    function applyPositionUpdate(state, id, incoming, options) {
        const existing = state.positions[id];
        if (!existing || !isOpenPosition(existing)) return { write: false, value: { ok: false, reason: 'Posição canônica não está aberta.' } };
        if (incoming.id !== id || incoming.symbol !== existing.symbol || incoming.side !== existing.side) {
          return { write: false, value: { ok: false, reason: 'Snapshot diverge da identidade canônica.' } };
        }
        const timestamp = now();
        const incomingSnapshot = incoming.snapshot && typeof incoming.snapshot === 'object' ? incoming.snapshot : {};
        const frameRefused = checkPaperExitFrame(existing, incomingSnapshot, options);
        if (frameRefused) return { write: false, value: frameRefused };
      const partialValues = Array.isArray(incomingSnapshot.partials)
        ? incomingSnapshot.partials.map((part) => nullableFinite(part && (part.netUsd ?? part.realizedUsd))).filter((value) => value !== null)
        : [];
      const partialNet = partialValues.length ? partialValues.reduce((sum, value) => sum + value, 0) : null;
      const snapshotRealized = nullableFinite(incomingSnapshot.realizedUsd ?? incomingSnapshot.realizedPnlUsd);
      const roeRealizedUsd = nullableFinite(incomingSnapshot.realizedRoePct) !== null
        ? (Number(incomingSnapshot.realizedRoePct) / 100) * finite(incomingSnapshot.sizingSnapshot?.plannedMarginUsd ?? incomingSnapshot.marginUsd, 0)
        : null;
      const nextRealizedNet = snapshotRealized !== null ? snapshotRealized : (partialNet !== null ? partialNet : roeRealizedUsd);
      const priorRealizedNet = finite(existing.realizedNetUsd, 0);
      const realizedDelta = nextRealizedNet !== null ? nextRealizedNet - priorRealizedNet : 0;
      if (Math.abs(realizedDelta) > 1e-8) {
        if (state.account && (state.account.paperSession || finite(state.account.equityUsd, 0) > 0)) {
          state.account.equityUsd = Number((finite(state.account.equityUsd, 0) + realizedDelta).toFixed(8));
          state.account.realizedNetUsd = Number((finite(state.account.realizedNetUsd, 0) + realizedDelta).toFixed(8));
          state.account.updatedAt = timestamp;
        }
        const todayKey = new Date(timestamp).toISOString().slice(0, 10);
        if (!state.daily || state.daily.date !== todayKey) {
          state.daily = { date: todayKey, tradesOpened: 0, netUsd: 0, startingEquityUsd: Math.max(0, finite(state.account?.equityUsd, 0) - realizedDelta), consecutiveLosses: 0, pauseUntilTs: 0 };
        }
        state.daily.netUsd = Number((finite(state.daily.netUsd, 0) + realizedDelta).toFixed(8));
        if (nextRealizedNet !== null) existing.realizedNetUsd = nextRealizedNet;
      }
      Object.assign(existing, {
          entry: incoming.entry ?? existing.entry,
          stop: incoming.stop ?? existing.stop,
          qty: incoming.qty ?? existing.qty,
          remainingQty: incoming.remainingQty ?? existing.remainingQty,
          marginUsd: incoming.marginUsd ?? existing.marginUsd,
          notionalUsd: incoming.notionalUsd ?? existing.notionalUsd,
          remainingFraction: incoming.remainingFraction,
          leverage: incoming.leverage ?? existing.leverage,
          snapshot: incoming.snapshot,
          snapshotRevision: snapshotRevisionOf(existing) + 1,
          lastSeenAt: timestamp,
          updatedAt: timestamp
        });
        return { value: { ok: true, position: clone(existing) } };
    }

    async function updatePosition(positionId, position, options) {
      const id = String(positionId || '').trim();
      const incoming = position && typeof position === 'object' ? summarizePosition(position) : null;
      if (!id || !incoming) return { ok: false, reason: 'ID/posição inválidos.' };
      return transact(state => applyPositionUpdate(state, id, incoming, options));
    }

    // Only terminal (last-in-cycle) nonfinancial observations are eligible.
    // A single root CAS preserves all reservations, account counters and
    // per-position revision checks. Never batch a real partial/stop/close.
    async function updatePaperObservations(rows) {
      const list=Array.isArray(rows)?rows:[];
      if(!list.length)return {ok:true,results:[]};
      if(list.length>100||new Set(list.map(r=>r?.id)).size!==list.length)
        throw new Error('Lote de observações Paper inválido.');
      return transact(state=>{
        const results=[];let written=0;
        for(const row of list){
          const id=String(row?.id||''),existing=state.positions[id];
          const next=row?.position, incoming=next&&summarizePosition(next);
          const refuse=reason=>results.push({id,ok:false,reason});
          if(!existing||existing.status!=='OPEN'||existing.source!=='PAPER_CLOUD'||!incoming||
              incoming.id!==id||incoming.source!==existing.source||!row.options?.paperExit){
            refuse('PAPER_OBSERVATION_NOT_OPEN');continue;
          }
          const a=existing.snapshot||{},b=incoming.snapshot||{};
          const fields=['entry','stop','qtyInitial','qtyOpen','remainingQty','remWeight','remainingFraction','partialStage','realizedUsd','marginUsd','leverage','initialStop'];
          if(fields.some(k=>nullableFinite(a[k])!==nullableFinite(b[k]))||
             !!a.beLocked!==!!b.beLocked||!!a.targetTouched!==!!b.targetTouched||
             JSON.stringify(a.partials||[])!==JSON.stringify(b.partials||[])||
             Math.abs(realizedNetFromSnapshot(b)-finite(existing.realizedNetUsd,0))>1e-8||
             JSON.stringify(a.paperNetProtection||null)!==JSON.stringify(b.paperNetProtection||null)){
            refuse('PAPER_OBSERVATION_FINANCIAL_CHANGE');continue;
          }
          const result=applyPositionUpdate(state,id,incoming,row.options);
          if(result.write!==false)written++;
          results.push({id,...result.value});
        }
        return {write:written>0,value:{ok:true,results,written}};
      });
    }

    async function closePosition(positionId, closeRecord = {}, options) {
      const id = String(positionId || '').trim();
      if (!id) return { ok: false, reason: 'ID da posição ausente.' };
      return transact((state) => {
        const existing = state.positions[id];
        if (!existing) return { write: false, value: { ok: false, reason: 'Posição não encontrada no ledger.' } };
        if (String(existing.status).toUpperCase() === 'CLOSED') {
          return { write: false, value: { ok: true, idempotent: true, position: clone(existing) } };
        }
        if (!isOpenPosition(existing)) return { write: false, value: { ok: false, reason: 'Posição não pode ser encerrada no estado ' + existing.status } };
        const frameRefused = checkPaperExitFrame(existing, closeRecord.snapshot, options);
        if (frameRefused) return { write: false, value: frameRefused };
        const timestamp = now();
        existing.snapshotRevision = snapshotRevisionOf(existing) + 1;
        existing.status = 'CLOSED';
        existing.closedAt = timestamp;
        existing.updatedAt = timestamp;
        existing.closeRecord = clone(closeRecord);
        const totalRealizedNetUsd = nullableFinite(closeRecord.netUsd ?? closeRecord.realizedNetUsd ?? closeRecord.pnlUsd);
        const priorRealizedNetUsd = finite(existing.realizedNetUsd, 0);
        const realizedNetUsd = totalRealizedNetUsd === null ? null : totalRealizedNetUsd - priorRealizedNetUsd;
        if (realizedNetUsd !== null && state.account && (state.account.paperSession || finite(state.account.equityUsd, 0) > 0)) {
          state.account.equityUsd = Number((finite(state.account.equityUsd, 0) + realizedNetUsd).toFixed(8));
          state.account.realizedNetUsd = Number((finite(state.account.realizedNetUsd, 0) + realizedNetUsd).toFixed(8));
          state.account.updatedAt = timestamp;
        }
        const todayKey = new Date(timestamp).toISOString().slice(0, 10);
        if (!state.daily || state.daily.date !== todayKey) {
          state.daily = { date: todayKey, tradesOpened: 0, netUsd: 0, startingEquityUsd: Math.max(0, finite(state.account?.equityUsd, 0) - finite(realizedNetUsd, 0)), consecutiveLosses: 0, pauseUntilTs: 0 };
        }
        const netUsd = realizedNetUsd;
        if (netUsd !== null) {
          state.daily.netUsd = Number((finite(state.daily.netUsd, 0) + netUsd).toFixed(8));
          const totalOutcomeNetUsd = totalRealizedNetUsd === null ? netUsd : totalRealizedNetUsd;
          if (totalOutcomeNetUsd < -0.005) {
            state.daily.consecutiveLosses = Math.max(0, Math.floor(finite(state.daily.consecutiveLosses, 0))) + 1;
            const dailyPolicy = state.reservations[existing.reservationId]?.dailyPolicy || {};
            const maxLosses = dailyPolicy.lossStreakPauseDisabled === true
              ? 0 : Math.max(1, Math.floor(finite(dailyPolicy.maxConsecutiveLosses, 2)));
            const pauseMinutes = Math.max(1, finite(dailyPolicy.pauseMinutes, 60));
            if (maxLosses > 0 && state.daily.consecutiveLosses >= maxLosses) {
              state.daily.pauseUntilTs = timestamp + pauseMinutes * 60000;
            }
          } else if (totalOutcomeNetUsd > 0.005) {
            state.daily.consecutiveLosses = 0;
          }
        }
        const reservation = existing.reservationId && state.reservations[existing.reservationId];
        if (reservation) {
          reservation.status = 'CLOSED';
          reservation.closedAt = timestamp;
          reservation.updatedAt = timestamp;
        }
        pushEvent(state, 'CLOSED', { positionId: id, symbol: existing.symbol, source: existing.source, closeRecord: clone(closeRecord) }, timestamp);
        return { value: { ok: true, idempotent: false, position: clone(existing) } };
      });
    }

    async function recordTelegramDelivery(positionId, signalId, delivery) {
      const id=String(positionId||'').trim(), sid=String(signalId||'').trim();
      const status=delivery?.status, messageId=Number(delivery?.messageId);
      if(!id||!sid||!['sent','failed','unknown'].includes(status)||
          (status==='sent'&&(!Number.isSafeInteger(messageId)||messageId<=0))) {
        return {ok:false,reason:'Recibo Telegram incompleto.'};
      }
      return transact(state=>{
        const p=state.positions[id];
        if(p?.source!=='PAPER_CLOUD'||String(p?.snapshot?.signalId||'')!==sid){
          return {write:false,value:{ok:false,reason:'Sinal não corresponde à posição Paper Cloud.'}};
        }
        const next={signalId:sid,status,messageId:status==='sent'?messageId:null,recordedAt:now()};
        const prior=p.telegramDelivery;
        if(prior?.status==='sent'||(prior?.status===status&&(prior?.messageId??null)===next.messageId)){
          return {write:false,value:{ok:true,idempotent:true,receipt:clone(prior)}};
        }
        p.telegramDelivery=next;
        return {value:{ok:true,receipt:clone(next)}};
      });
    }

    async function attachCloseHistory(positionId, historyRecord) {
      const id = String(positionId || '').trim();
      const history = historyRecord && typeof historyRecord === 'object' ? clone(historyRecord) : null;
      if (!id || !history) return { ok: false, reason: 'ID/histórico de fechamento inválido.' };
      return transact((state) => {
        const position = state.positions[id];
        if (!position || String(position.status || '').toUpperCase() !== 'CLOSED') {
          return { write: false, value: { ok: false, reason: 'Histórico só pode ser anexado a uma posição CLOSED.' } };
        }
        const current = position.closeRecord && typeof position.closeRecord === 'object' ? position.closeRecord : {};
        if (current.history && String(current.history.id) === String(history.id)) {
          return { write: false, value: { ok: true, idempotent: true } };
        }
        position.closeRecord = Object.assign({}, current, { history });
        position.updatedAt = now();
        return { value: { ok: true, idempotent: false } };
      });
    }

    async function setClosing(positionId, attemptId) {
      const id = String(positionId || '').trim();
      return transact((state) => {
        const existing = state.positions[id];
        if (!existing) return { write: false, value: { ok: false, reason: 'Posição não encontrada.' } };
        if (existing.status === 'CLOSED') return { write: false, value: { ok: true, idempotent: true, status: 'CLOSED' } };
        if (existing.status === 'CLOSING' && existing.closeAttemptId === attemptId) {
          return { write: false, value: { ok: true, idempotent: true, status: 'CLOSING' } };
        }
        if (existing.status !== 'OPEN') return { write: false, value: { ok: false, reason: 'Posição não está OPEN.' } };
        existing.status = 'CLOSING';
        existing.closeAttemptId = String(attemptId || ('close_' + now()));
        existing.snapshotRevision = snapshotRevisionOf(existing) + 1;
        existing.updatedAt = now();
        pushEvent(state, 'CLOSING', { positionId: id, attemptId: existing.closeAttemptId }, existing.updatedAt);
        return { value: { ok: true, status: 'CLOSING' } };
      });
    }

    async function resetDailyCounters() {
      return transact((state) => {
        const timestamp = now();
        state.daily = {
          date: new Date(timestamp).toISOString().slice(0, 10),
          tradesOpened: 0,
          netUsd: 0,
          consecutiveLosses: 0,
          pauseUntilTs: 0,
          startingEquityUsd: Math.max(0, finite(state.account?.equityUsd, 0))
        };
        pushEvent(state, 'DAILY_COUNTERS_RESET', {}, timestamp);
        return { value: { ok: true, daily: clone(state.daily) } };
      });
    }

    async function saveReconciliation(report) {
      const value = clone(report || {});
      const comparable = (raw) => {
        const item = raw && typeof raw === 'object' ? Object.assign({}, raw) : {};
        delete item.checkedAt;
        delete item.updatedAt;
        return item;
      };
      return transact((state) => {
        if (state.reconciliation &&
            JSON.stringify(comparable(state.reconciliation)) === JSON.stringify(comparable(value))) {
          return { write: false, value: { ok: true, unchanged: true, reconciliation: clone(state.reconciliation) } };
        }
        state.reconciliation = value;
        state.reconciliation.updatedAt = now();
        return { value: { ok: true, unchanged: false, reconciliation: clone(state.reconciliation) } };
      });
    }

    async function saveShadowComparisons(rows) {
      const incoming = (Array.isArray(rows) ? rows : []).filter((row) => row && row.comparisonId);
      if (!incoming.length) return { ok: true, saved: 0 };
      return transact((state) => {
        const existing = new Set(state.shadowComparisons.map((row) => String(row.comparisonId)));
        let saved = 0;
        for (const row of incoming) {
          const key = String(row.comparisonId);
          if (existing.has(key)) continue;
          state.shadowComparisons.push(clone(row));
          existing.add(key);
          saved++;
        }
        if (state.shadowComparisons.length > MAX_SHADOW_ROWS) {
          state.shadowComparisons.splice(0, state.shadowComparisons.length - MAX_SHADOW_ROWS);
        }
        return { value: { ok: true, saved } };
      });
    }

    return {
      read,
      compactHistory,
      readArchivedDiagnostics,
      readFullPosition,
      getArchiveStatus: () => clone(archiveStatus),
      getCachedState: () => cachedState ? clone(cachedState) : null,
      // A management notification needs only FX/session identity, never the
      // full reservations, positions, events and comparison history.
      getCachedPaperSession: () => cachedState?.account?.paperSession ? clone(cachedState.account.paperSession) : null,
      getDatabaseKey: () => 'PLE_DB_' + stableHash(dbUrl.toLowerCase() + '|' + path),
      initializeAccount,
      beginPaperSession,
      resetDailyCounters,
      bootstrapLegacyBook,
      importLegacyOpenPositions,
      reserveOpen,
      commitOpen,
      releaseReservation,
      updatePosition,
      updatePaperObservations,
      closePosition,
      attachCloseHistory,
      recordTelegramDelivery,
      setClosing,
      reconcile: async (books) => reconcileBooks(await read(), books, now()),
      saveReconciliation,
      saveShadowComparisons,
      normalizeState
    };
  }

  return {
    SCHEMA_VERSION,
    DEFAULT_PATH,
    cleanSymbol,
    cleanSide,
    stableHash,
    normalizeState,
    planDiagnosticArchive,
    archiveBatches,
    readClosedPaperHistory,
    isOpenPosition,
    summarizePosition,
    accountSummary,
    reconcileBooks,
    buildShadowComparison,
    createFirebaseLedger
  };
});
