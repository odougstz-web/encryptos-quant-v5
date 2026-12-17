/**
 * ENCRYPTOS QUANT v5 — Shared Paper Trade Cloud Ledger
 * Canonical Firebase mirror for Paper Radar + Paper Terminal.
 * Local engines remain the owners of execution and position management.
 */
(function (root) {
  'use strict';

  if (root.EncryptosPaperCloudLedger) return;

  var ROOT_PATH = 'paper_trade_ledger_v1';
  var TRADES_PATH = ROOT_PATH + '/trades';
  var CLOSE_REQUESTS_PATH = ROOT_PATH + '/close_requests';
  var DEVICE_KEY = 'eq5_paper_cloud_device_id_v1';
  var SYNC_INTERVAL_MS = 12000;
  var OPEN_HEARTBEAT_MS = 30000;

  var state = {
    started: false,
    syncing: false,
    timer: null,
    records: new Map(),
    lastSent: new Map(),
    lastSyncAt: 0,
    lastError: '',
    conflicts: 0,
    pendingCloseCount: 0
  };

  function now() { return Date.now(); }

  function safeJson(value, fallback) {
    try { return JSON.parse(JSON.stringify(value)); } catch (_) { return fallback; }
  }

  function timestamp(value) {
    if (value === null || value === undefined || value === '') return 0;
    var n = Number(value);
    if (Number.isFinite(n) && n > 0) return n > 100000000000 ? Math.floor(n) : Math.floor(n * 1000);
    var parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  function deviceId() {
    try {
      var current = root.localStorage.getItem(DEVICE_KEY);
      if (current) return current;
      var generated = 'dev_' + now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
      root.localStorage.setItem(DEVICE_KEY, generated);
      return generated;
    } catch (_) {
      return 'dev_session_' + Math.random().toString(36).slice(2, 12);
    }
  }

  function connection() {
    var cfg = {};
    try {
      if (root.EncryptosCloudSync && typeof root.EncryptosCloudSync.getConfig === 'function') {
        cfg = root.EncryptosCloudSync.getConfig() || {};
      } else {
        cfg = JSON.parse(root.localStorage.getItem('eq_cloud_sync_cfg_v1') || '{}') || {};
      }
    } catch (_) {}
    var url = String(cfg.dbUrl || cfg.url || 'https://encryptos-cloud-default-rtdb.firebaseio.com')
      .trim().replace(/\/+$/, '').replace(/\/encryptos_v5.*$/i, '');
    if (!/^https:\/\/[a-z0-9.-]+(firebaseio\.com|firebasedatabase\.app)$/i.test(url)) {
      return { ok: false, enabled: false, reason: 'URL do Firebase inválida' };
    }
    return {
      ok: true,
      enabled: cfg.enabled !== false,
      url: url,
      secret: String(cfg.authSecret || cfg.secret || cfg.auth || '').trim()
    };
  }

  function cleanKey(value) {
    return String(value || '').replace(/[.#$\/\[\]]/g, '_').slice(0, 180);
  }

  async function firebase(path, method, body) {
    var cfg = connection();
    if (!cfg.ok) return { ok: false, reason: cfg.reason };
    if (!cfg.enabled) return { ok: false, reason: 'Sincronização Firebase desativada no dispositivo' };
    if (typeof root.fetch !== 'function') return { ok: false, reason: 'fetch indisponível' };
    var auth = cfg.secret ? '?auth=' + encodeURIComponent(cfg.secret) : '';
    var options = { method: method || 'GET', cache: 'no-store', headers: { Accept: 'application/json' } };
    if (body !== undefined && options.method !== 'GET') {
      options.headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(body);
    }
    try {
      var response = await root.fetch(cfg.url + '/encryptos_v5/' + path + '.json' + auth, options);
      var raw = await response.text().catch(function () { return ''; });
      var data = null;
      try { data = raw ? JSON.parse(raw) : null; } catch (_) {}
      if (!response.ok) return { ok: false, status: response.status, reason: (data && data.error) || ('HTTP ' + response.status) };
      return { ok: true, status: response.status, data: data };
    } catch (error) {
      return { ok: false, reason: String(error && error.message || 'Falha de rede') };
    }
  }

  function terminalState() {
    return root.__EQ_TERMINAL_STATE__ || root.state || null;
  }

  function localLedgers() {
    var open = [], closed = [];
    var terminal = terminalState();
    if (terminal) {
      (Array.isArray(terminal.openPositions) ? terminal.openPositions : []).forEach(function (position) {
        open.push({ source: 'PAPER_TERMINAL', payload: position });
      });
      (Array.isArray(terminal.journal) ? terminal.journal : []).forEach(function (trade) {
        closed.push({ source: 'PAPER_TERMINAL', payload: trade });
      });
    }
    try {
      var api = root.EncryptosPaperTelegram;
      var radar = api && typeof api.getState === 'function' ? api.getState() : null;
      if (radar) {
        (Array.isArray(radar.openPositions) ? radar.openPositions : []).forEach(function (position) {
          open.push({ source: 'PAPER_RADAR', payload: position });
        });
        (Array.isArray(radar.journal) ? radar.journal : []).forEach(function (trade) {
          closed.push({ source: 'PAPER_RADAR', payload: trade });
        });
      }
    } catch (_) {}
    return { open: open, closed: closed };
  }

  function normalizeLocal(source, payload, status) {
    if (!payload || typeof payload !== 'object' || !payload.symbol) return null;
    var id = String(payload.id || '');
    if (!id) return null;
    var openedAt = timestamp(payload.openedAt || payload.openedSec || payload.ts);
    var closedAt = status === 'CLOSED' ? timestamp(payload.closedAt || payload.closedSec || payload.ts) : 0;
    var copied = safeJson(payload, null);
    if (!copied) return null;
    return {
      schemaVersion: 1,
      id: id,
      status: status,
      source: source,
      ownerDeviceId: deviceId(),
      symbol: String(payload.symbol).toUpperCase(),
      openedAt: openedAt || now(),
      closedAt: closedAt || null,
      updatedAt: now(),
      heartbeatAt: status === 'OPEN' ? now() : null,
      payload: copied
    };
  }

  function recordFingerprint(record) {
    try {
      return JSON.stringify({ status: record.status, source: record.source, payload: record.payload });
    } catch (_) { return ''; }
  }

  function replaceCloudSnapshot(raw) {
    var next = new Map();
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      Object.keys(raw).forEach(function (key) {
        var rec = raw[key];
        if (!rec || typeof rec !== 'object' || !rec.id || !rec.payload) return;
        if (rec.schemaVersion !== 1 || !['OPEN', 'CLOSED'].includes(rec.status)) return;
        next.set(String(rec.id), rec);
      });
    }
    state.records = next;
  }

  async function publishRecord(record) {
    var existing = state.records.get(record.id);
    if (existing && existing.ownerDeviceId && existing.ownerDeviceId !== deviceId()) {
      state.conflicts += 1;
      return { ok: false, reason: 'trade_id_owned_by_another_device' };
    }
    var fingerprint = recordFingerprint(record);
    var previous = state.lastSent.get(record.id);
    if (previous && previous.fingerprint === fingerprint &&
        now() - previous.sentAt < OPEN_HEARTBEAT_MS && record.status === 'OPEN') {
      return { ok: true, skipped: true };
    }
    if (previous && previous.fingerprint === fingerprint && record.status === 'CLOSED') {
      return { ok: true, skipped: true };
    }
    var key = cleanKey(record.id);
    if (!key) return { ok: false, reason: 'ID de trade inválido' };
    var result = await firebase(TRADES_PATH + '/' + key, 'PUT', record);
    if (result.ok) {
      state.records.set(record.id, record);
      state.lastSent.set(record.id, { fingerprint: fingerprint, sentAt: now() });
      return { ok: true };
    }
    return result;
  }

  async function publishLocalSnapshot() {
    var local = localLedgers();
    var items = [];
    local.open.forEach(function (entry) {
      var record = normalizeLocal(entry.source, entry.payload, 'OPEN');
      if (record) items.push(record);
    });
    local.closed.forEach(function (entry) {
      var record = normalizeLocal(entry.source, entry.payload, 'CLOSED');
      if (record) items.push(record);
    });
    for (var i = 0; i < items.length; i++) {
      var pushed = await publishRecord(items[i]);
      if (!pushed.ok && pushed.reason !== 'trade_id_owned_by_another_device') {
        state.lastError = pushed.reason || 'Falha ao publicar trade';
      }
    }
  }

  function findLocalPosition(id, source) {
    if (source === 'PAPER_RADAR') {
      var api = root.EncryptosPaperTelegram;
      var runtime = api && typeof api.getState === 'function' ? api.getState() : null;
      var position = runtime && Array.isArray(runtime.openPositions)
        ? runtime.openPositions.find(function (item) { return String(item.id) === String(id); })
        : null;
      return position ? { source: source, position: position } : null;
    }
    var terminal = terminalState();
    var found = terminal && Array.isArray(terminal.openPositions)
      ? terminal.openPositions.find(function (item) { return String(item.id) === String(id); })
      : null;
    return found ? { source: 'PAPER_TERMINAL', position: found } : null;
  }

  async function processCloseRequests() {
    var tasks = [];
    state.records.forEach(function (record) {
      if (!record || record.status !== 'OPEN' || record.ownerDeviceId !== deviceId()) return;
      tasks.push(record);
    });
    for (var i = 0; i < tasks.length; i++) {
      var record = tasks[i];
      var result = await firebase(CLOSE_REQUESTS_PATH + '/' + cleanKey(record.id), 'GET');
      if (!result.ok || !result.data || typeof result.data !== 'object') continue;
      var requests = result.data;
      var ids = Object.keys(requests);
      for (var j = 0; j < ids.length; j++) {
        var requestId = ids[j], request = requests[requestId];
        if (!request || request.status !== 'REQUESTED' || request.ownerDeviceId !== deviceId()) continue;
        var local = findLocalPosition(record.id, record.source);
        if (!local) {
          await firebase(CLOSE_REQUESTS_PATH + '/' + cleanKey(record.id) + '/' + requestId, 'PATCH', {
            status: 'REJECTED', result: 'posição não está mais aberta no dispositivo proprietário', processedAt: now()
          });
          continue;
        }
        await firebase(CLOSE_REQUESTS_PATH + '/' + cleanKey(record.id) + '/' + requestId, 'PATCH', {
          status: 'PROCESSING', processingAt: now()
        });
        var price = Number(local.position.lastPrice || local.position.currentPrice || local.position.entry || 0);
        var closed = false;
        try {
          if (local.source === 'PAPER_RADAR') {
            var paperApi = root.EncryptosPaperTelegram;
            if (paperApi && typeof paperApi.closePaperPosition === 'function') {
              paperApi.closePaperPosition(record.id, price, 'FECHAMENTO SOLICITADO POR OUTRO DISPOSITIVO');
              closed = !findLocalPosition(record.id, local.source);
            }
          } else if (typeof root.closePaperPositionManual === 'function') {
            root.closePaperPositionManual(record.id);
            closed = !findLocalPosition(record.id, local.source);
          }
        } catch (_) {}
        await firebase(CLOSE_REQUESTS_PATH + '/' + cleanKey(record.id) + '/' + requestId, 'PATCH', {
          status: closed ? 'PROCESSED' : 'FAILED',
          result: closed ? 'posição encerrada pelo dispositivo proprietário' : 'motor local não confirmou o fechamento',
          processedAt: now()
        });
      }
    }
  }

  function dispatchUpdated() {
    try {
      if (typeof root.dispatchEvent === 'function' && typeof root.CustomEvent === 'function') {
        root.dispatchEvent(new root.CustomEvent('eq5:paper-cloud-updated', {
          detail: { status: getStatus(), recordCount: state.records.size }
        }));
      }
    } catch (_) {}
  }

  async function syncNow() {
    if (state.syncing) return { ok: false, reason: 'sync_in_progress' };
    state.syncing = true;
    try {
      var pulled = await firebase(TRADES_PATH, 'GET');
      if (!pulled.ok) {
        state.lastError = pulled.reason || 'Firebase indisponível';
        dispatchUpdated();
        return pulled;
      }
      replaceCloudSnapshot(pulled.data);
      state.lastError = '';
      await publishLocalSnapshot();
      await processCloseRequests();
      state.lastSyncAt = now();
      dispatchUpdated();
      return { ok: true, records: state.records.size, syncedAt: state.lastSyncAt };
    } finally {
      state.syncing = false;
    }
  }

  function scheduleSync() {
    if (!state.started || typeof root.setTimeout !== 'function') return;
    if (state.scheduleTimer) root.clearTimeout(state.scheduleTimer);
    state.scheduleTimer = root.setTimeout(function () {
      state.scheduleTimer = null;
      syncNow();
    }, 450);
  }

  function start() {
    if (state.started) return;
    state.started = true;
    syncNow();
    if (typeof root.setInterval === 'function') {
      state.timer = root.setInterval(syncNow, SYNC_INTERVAL_MS);
    }
    if (typeof root.addEventListener === 'function') {
      ['eq5:paperbot-opened', 'eq5:paperbot-closed', 'eq5:paperbot-account-updated'].forEach(function (eventName) {
        root.addEventListener(eventName, scheduleSync);
      });
      root.addEventListener('storage', function (event) {
        if (!event || !event.key) return;
        if (event.key === 'eq5_paperbot_live_positions_v1' ||
            event.key === 'eq5_risk_paperbot_state_v1' ||
            event.key === 'eq_cloud_sync_cfg_v1') scheduleSync();
      });
    }
  }

  async function requestClose(tradeId) {
    var record = state.records.get(String(tradeId));
    if (!record || record.status !== 'OPEN') return { ok: false, reason: 'posição não encontrada na nuvem' };
    if (record.ownerDeviceId === deviceId()) {
      return { ok: false, reason: 'esta posição pertence ao dispositivo atual; use o fechamento local' };
    }
    var commandId = 'close_' + deviceId() + '_' + now().toString(36);
    var command = {
      schemaVersion: 1,
      commandId: commandId,
      tradeId: String(tradeId),
      source: record.source,
      ownerDeviceId: record.ownerDeviceId,
      requestedByDeviceId: deviceId(),
      status: 'REQUESTED',
      requestedAt: now()
    };
    var response = await firebase(CLOSE_REQUESTS_PATH + '/' + cleanKey(tradeId) + '/' + commandId, 'PUT', command);
    if (!response.ok) return response;
    return { ok: true, commandId: commandId, pendingOwner: true };
  }

  function getRecords() {
    return Array.from(state.records.values()).map(function (record) { return safeJson(record, null); }).filter(Boolean);
  }

  function getStatus() {
    var cfg = connection();
    return {
      enabled: cfg.ok && cfg.enabled,
      connected: Boolean(state.lastSyncAt && !state.lastError),
      syncing: state.syncing,
      lastSyncAt: state.lastSyncAt,
      recordCount: state.records.size,
      conflicts: state.conflicts,
      pendingCloseCount: state.pendingCloseCount,
      error: state.lastError || (cfg.ok ? (!cfg.enabled ? 'Sincronização desativada' : '') : cfg.reason),
      deviceId: deviceId()
    };
  }

  root.EncryptosPaperCloudLedger = {
    VERSION: '1.0.0',
    start: start,
    syncNow: syncNow,
    getRecords: getRecords,
    getStatus: getStatus,
    requestClose: requestClose,
    deviceId: deviceId
  };

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
    else start();
  }
})(typeof window !== 'undefined' ? window : globalThis);
