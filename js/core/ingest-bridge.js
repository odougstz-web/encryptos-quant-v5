/**
 * MÓDULO 1 — js/core/ingest-bridge.js
 * Base pura (sem dependências): Parser Universal eAssets + Salvage JSON Truncado,
 * Schema Padronizado v5, Cache Pesado IndexedDB, Ponte Safari iOS / Tampermonkey / CoinGlass
 * e Feed Híbrido Binance USD-M (Funding REST + Orderbook Depth + WebSocket @aggTrade).
 */

export const INGEST_STATE = {
  isDemo: true,
  lastSyncTs: 0,
  lastPayloadHash: '',
  lastSource: 'demo-boot',
  wasTruncated: false,
  discardedCount: 0,
  assets: [],           // Lista de ativos normalizados no Schema Único v5
  assetMap: new Map(),  // symbol -> objeto padronizado
  fundingMap: new Map(),// symbol -> { fundingRate, markPrice }
  liquidityStore: {},   // symbol -> pacote CoinGlass Legend / Large Orderbook / Binance Depth
  ws: null,
  wsStats: {
    symbol: '',
    livePrice: null,
    tradesInWindow: [],
    cvdUsd: 0,
    takerBuyPct5m: null
  },
  cloudPollTimer: null,
  listeners: {
    data: new Set(),
    ws: new Set(),
    funding: new Set()
  }
};

export function subscribeIngest(channel, callback) {
  if (INGEST_STATE.listeners[channel] && typeof callback === 'function') {
    INGEST_STATE.listeners[channel].add(callback);
    return () => INGEST_STATE.listeners[channel].delete(callback);
  }
  return () => {};
}

function emitIngest(channel, payload) {
  const set = INGEST_STATE.listeners[channel];
  if (!set) return;
  for (const fn of set) {
    try { fn(payload); } catch (err) { console.error(`[Ingest Listener ${channel}]`, err); }
  }
}

/* =========================================================================
 * 1. UTILITÁRIOS COMPARTILHADOS DE UI, FORMATAÇÃO E CLIPBOARD SEGURO iOS
 * ========================================================================= */
export function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const colors = {
    success: 'bg-emerald-950/95 border-emerald-500/60 text-emerald-200',
    warn: 'bg-amber-950/95 border-amber-500/60 text-amber-200',
    error: 'bg-rose-950/95 border-rose-500/60 text-rose-200',
    info: 'bg-slate-900/95 border-cyan-500/50 text-slate-100'
  };
  const el = document.createElement('div');
  el.className = `pointer-events-auto px-3.5 py-2.5 rounded-xl border shadow-xl text-xs font-medium backdrop-blur transition-all duration-200 ${colors[type] || colors.info}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 220);
  }, 3600);
}

export function logDiag(msg) {
  const box = document.getElementById('parse-log-console');
  if (!box) return;
  const time = new Date().toLocaleTimeString();
  const line = document.createElement('div');
  line.textContent = `[${time}] ${msg}`;
  box.appendChild(line);
  box.scrollTop = box.scrollHeight;
}

export function copyTextSafe(text, label = 'Conteúdo copiado!') {
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    if (ok) {
      showToast(label, 'success');
      return true;
    }
  } catch (_) {}

  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text)
      .then(() => showToast(label, 'success'))
      .catch(() => showToast('Não foi possível copiar automaticamente.', 'warn'));
    return true;
  }
  return false;
}

export function normalizeSymbol(raw) {
  if (!raw || typeof raw !== 'string') return '';
  let s = raw.toUpperCase().trim()
    .replace(/^(BINANCE|BYBIT|OKX|BITGET|HYPERLIQUID)[_:\s-]/, '')
    .replace(/[_:\s-]?(PERP|PERPETUAL|SWAP|SPOT|UM|LINEAR|FUTURES)$/, '')
    .replace(/[^A-Z0-9]/g, '');
  if (s.length >= 2 && s.length <= 12 && !/(USDT|USDC|USD|BUSD|FDUSD|BTC)$/.test(s)) {
    s += 'USDT';
  }
  return /^[A-Z0-9]{4,24}$/.test(s) ? s : '';
}

export function fmtPrice(p) {
  if (p === null || p === undefined || !Number.isFinite(p)) return '--';
  const abs = Math.abs(p);
  if (abs >= 10000) return p.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  if (abs >= 100) return p.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (abs >= 1) return p.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 4 });
  if (abs >= 0.01) return p.toLocaleString('en-US', { minimumFractionDigits: 4, maximumFractionDigits: 5 });
  return p.toLocaleString('en-US', { minimumFractionDigits: 6, maximumFractionDigits: 8 });
}

export function fmtSigned(v, digits = 2, suffix = '') {
  if (v === null || v === undefined || !Number.isFinite(v)) return '--';
  return `${v > 0 ? '+' : ''}${v.toFixed(digits)}${suffix}`;
}

export function fmtCompactUsd(v) {
  if (v === null || v === undefined || !Number.isFinite(v)) return '--';
  const abs = Math.abs(v);
  const sign = v < 0 ? '-' : '';
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(1)}K`;
  return `${sign}$${abs.toFixed(0)}`;
}

/* =========================================================================
 * 2. PERSISTÊNCIA PESADA EM INDEXEDDB (SNAPSHOTS 15MB A 60MB+)
 * ========================================================================= */
const DB_NAME = 'EncryptosBridgeDB';
const STORE_NAME = 'snapshots';
const LIQ_STORAGE_KEYS = ['eq7_terminal_liquidity_store_v1', 'eq6_terminal_legend_store_v1'];

function openBridgeDB() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) return reject(new Error('IndexedDB indisponível'));
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE_NAME)) {
        req.result.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveHeavySnapshotIDB(rawJson, timestamp, source, coinCount) {
  try {
    const db = await openBridgeDB();
    const sizeMB = (rawJson.length / (1024 * 1024)).toFixed(2);
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put({ rawJson, timestamp, source, sizeMB, coinCount }, 'latest');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    const statusEl = document.getElementById('bridge-idb-status');
    if (statusEl) statusEl.textContent = `IndexedDB: ${sizeMB} MB (${coinCount} ativos)`;
  } catch (err) {
    console.warn('[IDB Save]', err);
  }
}

export async function loadHeavySnapshotIDB() {
  try {
    const db = await openBridgeDB();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get('latest');
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function clearHeavySnapshotIDB() {
  try {
    const db = await openBridgeDB();
    await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete('latest');
      tx.oncomplete = () => resolve();
    });
    const statusEl = document.getElementById('bridge-idb-status');
    if (statusEl) statusEl.textContent = 'IndexedDB: Limpo';
    showToast('Cache pesado do IndexedDB removido.', 'info');
  } catch {}
}

function hydrateLiquidityStoreFromLocal() {
  for (const k of LIQ_STORAGE_KEYS) {
    try {
      const parsed = JSON.parse(localStorage.getItem(k) || '{}');
      for (const [sym, pack] of Object.entries(parsed)) {
        const norm = normalizeSymbol(sym);
        if (norm && pack && !INGEST_STATE.liquidityStore[norm]) {
          INGEST_STATE.liquidityStore[norm] = pack;
        }
      }
    } catch {}
  }
}

/* =========================================================================
 * 3. PARSER UNIVERSAL EASSETS + RECUPERADOR SALVAGE + SCHEMA PADRONIZADO v5
 * ========================================================================= */
const SYMBOL_REGEX = /^[A-Z0-9]{2,24}(USDT|USDC|FDUSD|BUSD|PERP|BTC)$/;
const META_KEYS = new Set(['manifest', 'meta', 'metadata', 'version', 'timestamp', 'generated_at', 'mode', 'columns', 'timeframes', 'count', 'total', 'schema', 'symbols']);

function seriesDeltaPct(arr, steps = 5) {
  if (!arr || arr.length < 2) return 0;
  const idx = Math.max(0, arr.length - 1 - steps);
  const base = arr[idx];
  const cur = arr[arr.length - 1];
  if (!base || base === 0) return 0;
  return Number((((cur - base) / Math.abs(base)) * 100).toFixed(3));
}

export class EassetsParser {
  static salvageBrokenJson(rawText) {
    const recovered = {};
    let count = 0;
    const symPattern = /"([A-Z0-9]{2,24}(?:USDT|USDC|FDUSD|BUSD|PERP))"\s*:\s*\{/g;
    let match;

    while ((match = symPattern.exec(rawText)) !== null) {
      const sym = match[1];
      const braceStart = rawText.indexOf('{', match.index + match[0].length - 1);
      if (braceStart === -1) break;

      let depth = 0, inStr = false, escaped = false, endIdx = -1;
      for (let i = braceStart; i < rawText.length; i++) {
        const ch = rawText[i];
        if (inStr) {
          if (escaped) escaped = false;
          else if (ch === '\\') escaped = true;
          else if (ch === '"') inStr = false;
        } else {
          if (ch === '"') inStr = true;
          else if (ch === '{') depth++;
          else if (ch === '}') {
            depth--;
            if (depth === 0) { endIdx = i; break; }
          }
        }
      }

      if (endIdx !== -1) {
        try {
          const parsedObj = JSON.parse(rawText.slice(braceStart, endIdx + 1));
          if (parsedObj && typeof parsedObj === 'object') {
            recovered[sym] = parsedObj;
            count++;
            symPattern.lastIndex = endIdx + 1;
          }
        } catch {}
      } else {
        // Símbolo cortado na metade do arquivo: sinaliza truncamento explícito
        const partialSlice = rawText.slice(braceStart);
        const partialPriceMatch = /"price(?::1m)?"\s*:\s*(?:\[([^\]]*)|([0-9.]+))/.exec(partialSlice);
        let fallbackPrice = null;
        if (partialPriceMatch) {
          const rawNums = (partialPriceMatch[1] || partialPriceMatch[2] || '').split(',').map(Number).filter(Number.isFinite);
          if (rawNums.length > 0) fallbackPrice = rawNums[rawNums.length - 1];
        }
        if (fallbackPrice) recovered[sym] = { price: fallbackPrice, __truncated: true };
        break;
      }
    }
    return { recovered, count };
  }

  static extractSeries(obj, candidateKeys) {
    if (!obj || typeof obj !== 'object') return { last: null, series: [] };
    for (const key of candidateKeys) {
      if (!(key in obj)) continue;
      const val = obj[key];
      if (typeof val === 'number' && Number.isFinite(val)) return { last: val, series: [val] };
      if (typeof val === 'string' && val.trim() !== '' && Number.isFinite(Number(val))) {
        const num = Number(val);
        return { last: num, series: [num] };
      }
      if (Array.isArray(val) && val.length > 0) {
        const nums = [];
        for (let i = 0; i < val.length; i++) {
          const item = val[i];
          if (typeof item === 'number' && Number.isFinite(item)) nums.push(item);
          else if (Array.isArray(item) && item.length >= 2 && Number.isFinite(Number(item[item.length - 1]))) {
            nums.push(Number(item[item.length - 1]));
          } else if (item && typeof item === 'object') {
            const v = item.v ?? item.value ?? item.close ?? item.c ?? item.price;
            if (Number.isFinite(Number(v))) nums.push(Number(v));
          }
        }
        if (nums.length > 0) return { last: nums[nums.length - 1], series: nums };
      }
    }
    for (const key of candidateKeys) {
      if (key.includes(':')) {
        const [base, tf] = key.split(':');
        if (obj[base] && typeof obj[base] === 'object' && !Array.isArray(obj[base])) {
          const nested = EassetsParser.extractSeries(obj[base], [tf, tf.toLowerCase(), tf.toUpperCase()]);
          if (nested.last !== null) return nested;
        }
      }
    }
    return { last: null, series: [] };
  }

  static extractScalar(obj, candidateKeys, fallback = null) {
    const res = EassetsParser.extractSeries(obj, candidateKeys);
    return res.last !== null ? res.last : fallback;
  }

  static locateSymbolsMap(root) {
    if (!root || typeof root !== 'object') return {};
    if (Array.isArray(root)) {
      const out = {};
      for (const item of root) {
        if (item && typeof item === 'object') {
          const sym = normalizeSymbol(item.symbol || item.s || item.ticker || item.asset || '');
          if (sym) out[sym] = item;
        }
      }
      if (Object.keys(out).length > 0) return out;
    }

    const containerNames = ['data', 'symbols', 'assets', 'tickers', 'rows', 'coins', 'markets', 'payload'];
    for (const cName of containerNames) {
      const candidate = root[cName];
      if (!candidate) continue;
      if (Array.isArray(candidate) && candidate.length > 0 && typeof candidate[0] === 'object') {
        const mapped = EassetsParser.locateSymbolsMap(candidate);
        if (Object.keys(mapped).length > 0) return mapped;
      } else if (typeof candidate === 'object' && !Array.isArray(candidate)) {
        const validSymKeys = Object.keys(candidate).filter((k) => SYMBOL_REGEX.test(k.toUpperCase()));
        if (validSymKeys.length >= 1) return candidate;
      }
    }

    const directOut = {};
    for (const [k, v] of Object.entries(root)) {
      if (META_KEYS.has(k.toLowerCase())) continue;
      if (v && typeof v === 'object' && !Array.isArray(v) && SYMBOL_REGEX.test(k.toUpperCase())) {
        directOut[k.toUpperCase()] = v;
      }
    }
    return directOut;
  }

  static normalizeAsset(rawSym, rawObj) {
    const symbol = normalizeSymbol(rawSym);
    if (!symbol || !rawObj || typeof rawObj !== 'object') return null;

    const flat = (rawObj.metrics && typeof rawObj.metrics === 'object')
      ? { ...rawObj, ...rawObj.metrics }
      : rawObj;

    const priceExtracted = EassetsParser.extractSeries(flat, ['price:1m', 'price:5m', 'price', 'close:1m', 'close', 'lastPrice', 'c']);
    const liveInfo = INGEST_STATE.fundingMap.get(symbol);
    const price = priceExtracted.last !== null ? priceExtracted.last : (liveInfo ? liveInfo.markPrice : null);

    if (price === null || !Number.isFinite(price) || price <= 0) return null;

    const priceSeries = priceExtracted.series.length > 0 ? priceExtracted.series : [price];
    const change24h = EassetsParser.extractScalar(flat, ['price_change:1D', 'price_change:1d', 'change_24h', 'priceChangePercent'], 0);

    // Open Interest & LSR
    const oiSeries5m = EassetsParser.extractSeries(flat, ['oi:5m', 'oi', 'open_interest:5m', 'openInterest']);
    const oiTrend5m = EassetsParser.extractScalar(flat, ['oi_trend:5m', 'oi_trend:15m', 'oi_trend'], 0);
    const oiTrend1h = EassetsParser.extractScalar(flat, ['oi_trend:1h', 'oi_trend:30m'], oiTrend5m);
    const oiTrend4h = EassetsParser.extractScalar(flat, ['oi_trend:4h', 'oi_trend:1D'], oiTrend1h);

    const lsrSeries5m = EassetsParser.extractSeries(flat, ['lsr:5m', 'lsr', 'long_short_ratio:5m']);
    const lsrTrend5m = EassetsParser.extractScalar(flat, ['lsr_trend:5m', 'lsr_trend:15m', 'lsr_trend'], 0);
    const lsrTrend4h = EassetsParser.extractScalar(flat, ['lsr_trend:4h', 'lsr_trend:1h'], lsrTrend5m);
    const whaleLsr4h = EassetsParser.extractScalar(flat, ['whale_lsr_4h', 'top_lsr:4h'], null);

    // HFT / Trades por segundo
    const tps1mObj = EassetsParser.extractSeries(flat, ['trades_second:1m', 'tps:1m', 'trades_sec:1m', 'trades_second']);
    const tps5m = EassetsParser.extractScalar(flat, ['trades_second:5m', 'tps:5m'], null);
    const tpm1m = EassetsParser.extractScalar(flat, ['trades_minute:1m', 'trades_min:1m'], null);
    const tpm30m = EassetsParser.extractScalar(flat, ['trades_minute:30m', 'trades_minute:15m', 'trades_minute'], 0);
    const trades1D = EassetsParser.extractScalar(flat, ['trades:1D', 'trades:1d', 'trades_24h'], 0);
    const tradesLevel1m = EassetsParser.extractScalar(flat, ['trades_level:1m', 'trades_level:5m', 'trades_level'], 0);
    const tradesLevel5m = EassetsParser.extractScalar(flat, ['trades_level:5m'], tradesLevel1m);

    const tps1m = tps1mObj.last !== null
      ? tps1mObj.last
      : (tpm1m !== null ? tpm1m / 60 : (tps5m !== null ? tps5m : 0));

    let tpsBaseline = (tps5m && tps5m > 0) ? tps5m : (tpm30m > 0 ? tpm30m / 60 : Math.max(0.5, tps1m));
    if (tps1mObj.series.length >= 5) {
      const baseSlice = tps1mObj.series.slice(0, -2).sort((a, b) => a - b);
      const median = baseSlice[Math.floor(baseSlice.length / 2)];
      if (median > 0) tpsBaseline = median;
    }
    const tpsAccelRatio = Number((tpsBaseline > 0 ? tps1m / tpsBaseline : 1.0).toFixed(2));

    // Estrutura Multi-Timeframe (Top-Down)
    const isBtc = symbol === 'BTCUSDT' || symbol === 'BTCUSDC' || symbol === 'BTCPERP';
    const expBtc5m = isBtc ? 0 : EassetsParser.extractScalar(flat, ['exp_btc:5m'], 0);
    const expBtc15m = isBtc ? 0 : EassetsParser.extractScalar(flat, ['exp_btc:15m'], expBtc5m);
    const expBtc30m = isBtc ? 0 : EassetsParser.extractScalar(flat, ['exp_btc:30m'], expBtc15m);
    const expBtc1h = isBtc ? 0 : EassetsParser.extractScalar(flat, ['exp_btc:1h', 'exp_btc:30m'], expBtc15m);
    const expBtc4h = isBtc ? 0 : EassetsParser.extractScalar(flat, ['exp_btc:4h'], expBtc1h);
    const expBtc1D = isBtc ? 0 : EassetsParser.extractScalar(flat, ['exp_btc:1D', 'exp_btc:1d'], expBtc4h);

    const exp5m = EassetsParser.extractScalar(flat, ['exp:5m', 'exp:1m'], 0);
    const exp15m = EassetsParser.extractScalar(flat, ['exp:15m'], exp5m);
    const exp1h = EassetsParser.extractScalar(flat, ['exp:1h'], exp15m);
    const exp4h = EassetsParser.extractScalar(flat, ['exp:4h'], exp1h);
    const exp1D = EassetsParser.extractScalar(flat, ['exp:1D', 'exp:1d'], exp4h);

    const ema1m = EassetsParser.extractScalar(flat, ['ema_trend:1m'], 0);
    const ema5m = EassetsParser.extractScalar(flat, ['ema_trend:5m'], ema1m);
    const ema15m = EassetsParser.extractScalar(flat, ['ema_trend:15m'], ema5m);
    const ema1h = EassetsParser.extractScalar(flat, ['ema_trend:1h'], ema15m);
    const ema4h = EassetsParser.extractScalar(flat, ['ema_trend:4h'], ema1h);
    const ema1D = EassetsParser.extractScalar(flat, ['ema_trend:1D', 'ema_trend:1d'], ema4h);

    const rsi1m = EassetsParser.extractScalar(flat, ['rsi:1m'], 50);
    const rsi5m = EassetsParser.extractScalar(flat, ['rsi:5m'], rsi1m);
    const rsi15m = EassetsParser.extractScalar(flat, ['rsi:15m'], rsi5m);
    const rsi1h = EassetsParser.extractScalar(flat, ['rsi:1h'], rsi15m);
    const rsi4h = EassetsParser.extractScalar(flat, ['rsi:4h'], rsi1h);
    const rsi1D = EassetsParser.extractScalar(flat, ['rsi:1D', 'rsi:1d'], 50);

    const rangeLevel = {
      '1m': EassetsParser.extractScalar(flat, ['range_level:1m'], 0),
      '5m': EassetsParser.extractScalar(flat, ['range_level:5m'], 0),
      '15m': EassetsParser.extractScalar(flat, ['range_level:15m'], 0),
      '30m': EassetsParser.extractScalar(flat, ['range_level:30m'], 0),
      '1h': EassetsParser.extractScalar(flat, ['range_level:1h', 'range_level:30m'], 0),
      '4h': EassetsParser.extractScalar(flat, ['range_level:4h'], 0)
    };
    const maxIntradayRange = Math.max(rangeLevel['1m'], rangeLevel['5m'], rangeLevel['15m'], rangeLevel['1h']);
    const maxRangeAny = Math.max(maxIntradayRange, rangeLevel['4h']);

    const jsonFunding = EassetsParser.extractScalar(flat, ['funding_rate', 'fundingRate', 'funding'], null);
    const fundingRate = jsonFunding !== null ? jsonFunding : (liveInfo ? liveInfo.fundingRate : null);
    const cvdDelta1m = EassetsParser.extractScalar(flat, ['cvd_delta_1m', 'cvdDelta1m'], null);
    const takerBuyPct5m = EassetsParser.extractScalar(flat, ['taker_buy_pct_5m'], null);

    const hasDerivatives = !flat.__truncated && (
      oiSeries5m.last !== null || lsrSeries5m.last !== null || oiTrend5m !== 0 || lsrTrend5m !== 0
    );
    const truncated = Boolean(flat.__truncated || (!hasDerivatives && tps1mObj.series.length === 0));

    return {
      // Camada 1: Identidade & Integridade
      symbol,
      isBtc,
      valid: !truncated && hasDerivatives,
      truncated,
      hasDerivatives,
      price,
      priceSeries,
      change24h,
      priceDelta5BarsPct: seriesDeltaPct(priceSeries, 5),

      // Camada 2: Derivativos, Fluxo & Alta Frequência (HFT)
      oiUsd: oiSeries5m.last,
      oiSeries: oiSeries5m.series,
      oiDeltaRecentPct: seriesDeltaPct(oiSeries5m.series, 6),
      oiTrend: { '5m': oiTrend5m, '1h': oiTrend1h, '4h': oiTrend4h },
      lsr: lsrSeries5m.last,
      lsrSeries: lsrSeries5m.series,
      lsrDeltaRecentPct: seriesDeltaPct(lsrSeries5m.series, 6),
      lsrTrend: { '5m': lsrTrend5m, '4h': lsrTrend4h },
      whaleLsr4h,
      fundingRate,
      tps1m,
      tps5m: tps5m ?? tps1m,
      tpm1m,
      tpm30m,
      trades1D,
      tpsBaseline: Number(tpsBaseline.toFixed(2)),
      tpsAccelRatio,
      tradesLevel: { '1m': tradesLevel1m, '5m': tradesLevel5m },
      liveWs: {
        livePrice: null,
        liveTps: tps1m,
        cvdUsd: cvdDelta1m || 0,
        takerBuyPct5m
      },

      // Camada 3: Estrutura Multi-Timeframe (Top-Down)
      expBtc: {
        '1m': isBtc ? 0 : EassetsParser.extractScalar(flat, ['exp_btc:1m'], expBtc5m),
        '5m': expBtc5m,
        '15m': expBtc15m,
        '30m': expBtc30m,
        '1h': expBtc1h,
        '4h': expBtc4h,
        '1D': expBtc1D
      },
      exp: {
        '1m': EassetsParser.extractScalar(flat, ['exp:1m'], exp5m),
        '5m': exp5m,
        '15m': exp15m,
        '1h': exp1h,
        '4h': exp4h,
        '1D': exp1D
      },
      emaTrend: { '1m': ema1m, '5m': ema5m, '15m': ema15m, '1h': ema1h, '4h': ema4h, '1D': ema1D },
      rsi: { '1m': rsi1m, '5m': rsi5m, '15m': rsi15m, '1h': rsi1h, '4h': rsi4h, '1D': rsi1D },
      rangeLevel,
      maxIntradayRange,
      maxRangeAny,

      // Camada 4: Slots padronizados p/ Módulos 2, 3 e 4
      rawLiquidityPack: INGEST_STATE.liquidityStore[symbol] || null,
      liquidity: null,
      evaluation: null,
      plans: null
    };
  }
}

/* =========================================================================
 * 4. INGESTÃO UNIFICADA, ARQUIVOS (.JSON/.ZIP/.GZ) & LIQUIDEZ COINGLASS
 * ========================================================================= */
export async function ingestEAssetsPayload(rawInput, timestamp = Date.now(), sourceLabel = 'manual', options = {}) {
  const t0 = performance.now();
  const rawJson = typeof rawInput === 'string' ? rawInput : JSON.stringify(rawInput || {});
  if (!rawJson || rawJson.trim().length < 15) {
    showToast('Conteúdo JSON vazio ou inválido.', 'error');
    return false;
  }

  // Detecta se o texto colado é um pacote individual de liquidez CoinGlass/Legend
  try {
    const maybePack = JSON.parse(rawJson);
    if (maybePack && (maybePack.poolsAbove || maybePack.tacticalWallsAbove || maybePack.type === 'LEGEND_LIQUIDITY_PUSH')) {
      const pack = maybePack.pack || maybePack;
      if (pack.symbol) {
        attachLiquidityPack(pack.symbol, pack);
        showToast(`Mapa de liquidez anexado para ${pack.symbol}!`, 'success');
        return true;
      }
    }
  } catch {}

  const quickHash = `${rawJson.length}:${rawJson.slice(0, 140)}:${rawJson.slice(-140)}`;
  if (!options.force && quickHash === INGEST_STATE.lastPayloadHash && !INGEST_STATE.isDemo) {
    return true;
  }

  logDiag(`Processando payload (${(rawJson.length / (1024 * 1024)).toFixed(2)} MB) via [${sourceLabel}]...`);
  hydrateLiquidityStoreFromLocal();

  let parsedRoot = null;
  let usedSalvage = false;
  let symbolsMap = {};

  try {
    parsedRoot = JSON.parse(rawJson);
    symbolsMap = EassetsParser.locateSymbolsMap(parsedRoot);
  } catch (parseErr) {
    logDiag(`JSON truncado (${parseErr.message}). Executando Salvage Parser...`);
    symbolsMap = EassetsParser.salvageBrokenJson(rawJson).recovered;
    usedSalvage = true;
  }

  if (Object.keys(symbolsMap).length === 0 && !usedSalvage) {
    const salvaged = EassetsParser.salvageBrokenJson(rawJson);
    if (salvaged.count > 0) {
      symbolsMap = salvaged.recovered;
      usedSalvage = true;
    }
  }

  const normalizedList = [];
  const newMap = new Map();
  let discardedCount = 0;

  for (const [sym, obj] of Object.entries(symbolsMap)) {
    const norm = EassetsParser.normalizeAsset(sym, obj);
    if (norm) {
      normalizedList.push(norm);
      newMap.set(norm.symbol, norm);
    } else {
      discardedCount++;
    }
  }

  if (normalizedList.length === 0) {
    logDiag('Erro: Nenhuma moeda com preço válido foi encontrada.');
    showToast('Nenhuma moeda válida encontrada no JSON enviado.', 'error');
    return false;
  }

  INGEST_STATE.assets = normalizedList;
  INGEST_STATE.assetMap = newMap;
  INGEST_STATE.lastPayloadHash = quickHash;
  INGEST_STATE.lastSyncTs = timestamp || Date.now();
  INGEST_STATE.lastSource = sourceLabel;
  INGEST_STATE.wasTruncated = usedSalvage;
  INGEST_STATE.discardedCount = discardedCount;
  INGEST_STATE.isDemo = Boolean(options.isDemo);

  const elapsedMs = Math.round(performance.now() - t0);
  logDiag(
    `OK em ${elapsedMs}ms: ${normalizedList.length} ativos padronizados` +
    (discardedCount > 0 ? ` (${discardedCount} vazios ignorados)` : '') +
    (usedSalvage ? ' [Salvage Ativo]' : '')
  );

  if (!options.skipSave && !options.isDemo) {
    saveHeavySnapshotIDB(rawJson, INGEST_STATE.lastSyncTs, sourceLabel, normalizedList.length);
  }

  window.dispatchEvent(new CustomEvent('eassets:data', {
    detail: { assets: normalizedList, timestamp: INGEST_STATE.lastSyncTs, source: sourceLabel }
  }));

  emitIngest('data', INGEST_STATE);

  if (!options.silent && !options.isDemo) {
    showToast(`eAssets sincronizado: ${normalizedList.length} moedas (${elapsedMs}ms)`, 'success');
  }
  return true;
}

export function attachLiquidityPack(symbol, pack) {
  const sym = normalizeSymbol(symbol || pack?.symbol);
  if (!sym || !pack) return null;

  INGEST_STATE.liquidityStore[sym] = { ...pack, symbol: sym, updatedAt: Date.now() };
  try {
    localStorage.setItem(LIQ_STORAGE_KEYS[0], JSON.stringify(INGEST_STATE.liquidityStore));
  } catch {}

  const existing = INGEST_STATE.assetMap.get(sym);
  if (existing) {
    existing.rawLiquidityPack = INGEST_STATE.liquidityStore[sym];
    emitIngest('data', INGEST_STATE);
  }
  return INGEST_STATE.liquidityStore[sym];
}

export async function handleUploadedFile(file, onDone) {
  if (!file) return false;
  const name = file.name.toLowerCase();
  const mb = (file.size / (1024 * 1024)).toFixed(2);
  logDiag(`Abrindo "${file.name}" (${mb} MB)...`);

  try {
    let rawText = '';
    if (name.endsWith('.zip')) {
      if (typeof JSZip === 'undefined') {
        showToast('JSZip ainda carregando. Tente em 2s.', 'warn');
        return false;
      }
      const zip = await JSZip.loadAsync(file);
      const entryName = Object.keys(zip.files).find((k) => !zip.files[k].dir && /\.(json|txt)$/i.test(k))
        || Object.keys(zip.files).find((k) => !zip.files[k].dir);
      if (!entryName) throw new Error('ZIP vazio');
      rawText = await zip.files[entryName].async('string');
    } else if (name.endsWith('.gz')) {
      if (typeof DecompressionStream === 'undefined') {
        throw new Error('Navegador sem DecompressionStream .GZ; envie .ZIP ou .JSON.');
      }
      const ds = new DecompressionStream('gzip');
      rawText = await new Response(file.stream().pipeThrough(ds)).text();
    } else {
      rawText = await file.text();
    }

    const ok = await ingestEAssetsPayload(rawText, Date.now(), `arquivo:${file.name}`, { force: true });
    if (ok && typeof onDone === 'function') onDone();
    return ok;
  } catch (err) {
    logDiag(`Falha no arquivo: ${err.message}`);
    showToast(`Erro ao ler arquivo: ${err.message}`, 'error');
    return false;
  }
}

export async function smartPasteFromClipboard(onFallbackOpenModal) {
  if (navigator.clipboard && navigator.clipboard.readText) {
    try {
      const clipText = await navigator.clipboard.readText();
      if (clipText && clipText.trim().length > 25) {
        const ok = await ingestEAssetsPayload(clipText, Date.now(), 'clipboard-1tap', { force: true });
        if (ok) return true;
      }
    } catch {
      // Safari iOS pede colagem assistida no textarea focado
    }
  }
  if (typeof onFallbackOpenModal === 'function') onFallbackOpenModal();
  showToast('Toque no campo focado e pressione "Colar" para processar.', 'info');
  return false;
}

/* =========================================================================
 * 5. FEED HÍBRIDO BINANCE USD-M (FUNDING + ORDERBOOK MACRO + WS @aggTrade)
 * ========================================================================= */
export async function refreshBinanceFundingAndPrices() {
  const statusEl = document.getElementById('binance-feed-status');
  try {
    const res = await fetch('https://fapi.binance.com/fapi/v1/premiumIndex');
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const list = await res.json();
    if (Array.isArray(list)) {
      for (const item of list) {
        if (!item || !item.symbol) continue;
        INGEST_STATE.fundingMap.set(item.symbol, {
          fundingRate: Number(item.lastFundingRate),
          markPrice: Number(item.markPrice)
        });
      }
      for (const asset of INGEST_STATE.assets) {
        const info = INGEST_STATE.fundingMap.get(asset.symbol);
        if (info && Number.isFinite(info.fundingRate)) asset.fundingRate = info.fundingRate;
      }
      if (statusEl) {
        statusEl.innerHTML = `<span class="w-1.5 h-1.5 rounded-full bg-emerald-400 live-dot"></span> Binance USD-M: OK (${list.length} pares)`;
      }
      emitIngest('funding', INGEST_STATE.fundingMap);
    }
  } catch {
    if (statusEl) {
      statusEl.innerHTML = `<span class="w-1.5 h-1.5 rounded-full bg-amber-400"></span> Binance REST: Modo Snapshot`;
    }
  }
}

export async function fetchLiveOrderbookPack(symbol) {
  const sym = normalizeSymbol(symbol);
  if (!sym) return null;
  try {
    const [depthRes, klRes] = await Promise.allSettled([
      fetch(`https://fapi.binance.com/fapi/v1/depth?symbol=${sym}&limit=500`),
      fetch(`https://fapi.binance.com/fapi/v1/klines?symbol=${sym}&interval=5m&limit=12`)
    ]);

    const asset = INGEST_STATE.assetMap.get(sym);
    const refPrice = INGEST_STATE.wsStats.livePrice || asset?.price || 0;

    if (klRes.status === 'fulfilled' && klRes.value.ok && asset) {
      const klines = await klRes.value.json();
      let totalQ = 0, buyQ = 0;
      for (const k of klines.slice(-6)) {
        totalQ += parseFloat(k[7]);
        buyQ += parseFloat(k[10]);
      }
      const sellQ = totalQ - buyQ;
      asset.liveWs.cvdUsd = Number(((buyQ - sellQ) / 6).toFixed(0));
      asset.liveWs.takerBuyPct5m = totalQ > 0 ? Number(((buyQ / totalQ) * 100).toFixed(1)) : 50;
    }

    if (depthRes.status === 'fulfilled' && depthRes.value.ok && refPrice > 0) {
      const book = await depthRes.value.json();
      const bucketPct = 0.0025; // Agrupa ordens em faixas de 0,25%
      const groupSide = (levels, isAsk) => {
        const buckets = new Map();
        for (const [pStr, qStr] of (levels || [])) {
          const p = parseFloat(pStr), q = parseFloat(qStr);
          if (!Number.isFinite(p) || !Number.isFinite(q)) continue;
          const step = refPrice * bucketPct;
          const keyPrice = Number((Math.round(p / step) * step).toPrecision(6));
          buckets.set(keyPrice, (buckets.get(keyPrice) || 0) + p * q);
        }
        return Array.from(buckets.entries())
          .map(([price, usd]) => ({ price, usd: Math.round(usd), distPct: Number((((price - refPrice) / refPrice) * 100).toFixed(2)) }))
          .filter((x) => isAsk ? x.price > refPrice : x.price < refPrice)
          .sort((a, b) => b.usd - a.usd);
      };

      const asks = groupSide(book.asks, true);
      const bids = groupSide(book.bids, false);

      const pack = {
        symbol: sym,
        source: 'Binance Futures L2 (500 níveis)',
        refPrice,
        poolsAbove: asks.slice(0, 6),
        poolsBelow: bids.slice(0, 6),
        tacticalWallsAbove: asks.filter((x) => Math.abs(x.distPct) <= 1.6).slice(0, 3),
        tacticalWallsBelow: bids.filter((x) => Math.abs(x.distPct) <= 1.6).slice(0, 3),
        macroWallsAbove: asks.filter((x) => Math.abs(x.distPct) > 1.6).slice(0, 3),
        macroWallsBelow: bids.filter((x) => Math.abs(x.distPct) > 1.6).slice(0, 3),
        totalAboveUsd: asks.reduce((s, x) => s + x.usd, 0),
        totalBelowUsd: bids.reduce((s, x) => s + x.usd, 0)
      };
      attachLiquidityPack(sym, pack);
      showToast(`Book L2 carregado p/ ${sym}: ${fmtCompactUsd(pack.totalAboveUsd)} acima / ${fmtCompactUsd(pack.totalBelowUsd)} abaixo`, 'success');
      return pack;
    }
  } catch (err) {
    showToast(`Não foi possível consultar Book ao vivo (${err.message})`, 'warn');
  }
  return null;
}

export function connectActiveSymbolWebSocket(symbol) {
  const sym = normalizeSymbol(symbol);
  if (!sym) return;
  if (INGEST_STATE.ws) {
    try { INGEST_STATE.ws.close(); } catch {}
    INGEST_STATE.ws = null;
  }

  INGEST_STATE.wsStats = {
    symbol: sym,
    livePrice: null,
    tradesInWindow: [],
    cvdUsd: 0,
    takerBuyPct5m: INGEST_STATE.assetMap.get(sym)?.liveWs?.takerBuyPct5m || null
  };
  emitIngest('ws', INGEST_STATE.wsStats);

  try {
    const ws = new WebSocket(`wss://fstream.binance.com/market/ws/${sym.toLowerCase()}@aggTrade`);
    INGEST_STATE.ws = ws;
    ws.onmessage = (ev) => {
      if (INGEST_STATE.wsStats.symbol !== sym) return;
      try {
        const d = JSON.parse(ev.data);
        const p = Number(d.p), q = Number(d.q);
        if (!Number.isFinite(p) || !Number.isFinite(q)) return;

        const now = Date.now();
        const notional = p * q;
        const deltaUsd = d.m ? -notional : notional;

        INGEST_STATE.wsStats.livePrice = p;
        INGEST_STATE.wsStats.cvdUsd += deltaUsd;
        INGEST_STATE.wsStats.tradesInWindow.push(now);

        const cutoff = now - 5000;
        while (INGEST_STATE.wsStats.tradesInWindow.length > 0 && INGEST_STATE.wsStats.tradesInWindow[0] < cutoff) {
          INGEST_STATE.wsStats.tradesInWindow.shift();
        }

        const asset = INGEST_STATE.assetMap.get(sym);
        if (asset) {
          asset.liveWs.livePrice = p;
          asset.liveWs.liveTps = Number((INGEST_STATE.wsStats.tradesInWindow.length / 5).toFixed(1));
          asset.liveWs.cvdUsd = INGEST_STATE.wsStats.cvdUsd;
        }
        emitIngest('ws', INGEST_STATE.wsStats);
      } catch {}
    };
  } catch {}
}

/* =========================================================================
 * 6. RELAY NA NUVEM, GERADOR USERSCRIPT iOS & SNAPSHOT DEMO INSTITUCIONAL
 * ========================================================================= */
export function setupCloudRelayPolling() {
  if (INGEST_STATE.cloudPollTimer) {
    clearInterval(INGEST_STATE.cloudPollTimer);
    INGEST_STATE.cloudPollTimer = null;
  }
  const relayUrl = (localStorage.getItem('terminal_relay_url') || '').trim();
  const relayToken = (localStorage.getItem('terminal_relay_token') || 'quant-sync-2026').trim();
  const intervalSec = Number(localStorage.getItem('terminal_relay_interval') || 0);
  if (!relayUrl || intervalSec < 10) return;

  const pull = async () => {
    try {
      const res = await fetch(relayUrl, { headers: { Authorization: 'Bearer ' + relayToken } });
      if (!res.ok || res.status === 204) return;
      const tsHeader = Number(res.headers.get('x-snapshot-ts') || Date.now());
      const text = await res.text();
      if (text && text.length > 40) {
        await ingestEAssetsPayload(text, tsHeader, 'cloud-relay', { silent: true });
      }
    } catch {}
  };
  pull();
  INGEST_STATE.cloudPollTimer = setInterval(pull, intervalSec * 1000);
}

export function buildPreconfiguredUserscript() {
  const currentUrl = location.origin + location.pathname;
  const customMatch = /^https?:/i.test(location.protocol)
    ? `// @match        ${location.origin}/*`
    : `// @match        http://localhost:*/*`;

  return [
    '// ==UserScript==',
    '// @name         eAssets -> Encryptos Quant v5 Modular Bridge (iOS & PC)',
    '// @namespace    https://encryptos.bridge.v5',
    '// @version      5.0.0',
    '// @description  Captura silenciosa do JSON eAssets (521+ moedas) e vínculo direto com o seu terminal na Netlify.',
    '// @match        *://eassets.ai/*',
    '// @match        *://*.eassets.ai/*',
    customMatch,
    '// @match        https://*.netlify.app/*',
    '// @match        https://*.vercel.app/*',
    '// @grant        GM_setValue',
    '// @grant        GM_getValue',
    '// @grant        GM_addValueChangeListener',
    '// @grant        unsafeWindow',
    '// @run-at       document-start',
    '// ==/UserScript==',
    '',
    '(function () {',
    "  'use strict';",
    "  const pageWin = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;",
    "  const isEAssets = /(^|\\.)eassets\\.ai$/i.test(location.hostname);",
    `  const DEFAULT_SITE_URL = ${JSON.stringify(currentUrl)};`,
    '  const Store = {',
    '    get(k, fb) { try { return typeof GM_getValue === "function" ? GM_getValue(k, fb) : (JSON.parse(localStorage.getItem("eab_" + k)) ?? fb); } catch { return fb; } },',
    '    set(k, v) { try { if (typeof GM_setValue === "function") GM_setValue(k, v); else localStorage.setItem("eab_" + k, JSON.stringify(v)); } catch {} }',
    '  };',
    '  if (!isEAssets) {',
    '    const boot = () => {',
    `      if (pageWin.__EASSETS_TERMINAL__ !== true && !document.querySelector('meta[name="eassets-terminal"]')) return;`,
    '      Store.set("cfg_site_url", location.origin + location.pathname);',
    '      const deliver = (pkt) => { if (pkt && pkt.rawJson) pageWin.postMessage({ type: "EASSETS_SYNC_PAYLOAD", source: "userscript-bus", timestamp: pkt.timestamp || Date.now(), rawJson: pkt.rawJson }, location.origin); };',
    '      const cached = Store.get("latest_snapshot_packet", null);',
    '      if (cached) setTimeout(() => deliver(cached), 300);',
    '      if (typeof GM_addValueChangeListener === "function") GM_addValueChangeListener("latest_snapshot_packet", (_n, _o, nv, remote) => { if (remote && nv) deliver(nv); });',
    '      window.addEventListener("message", (ev) => { if (ev.origin === location.origin && ev.data?.type === "TERMINAL_REQUEST_CACHE") { const snap = Store.get("latest_snapshot_packet", null); if (snap) deliver(snap); } });',
    '    };',
    '    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();',
    '    return;',
    '  }',
    '  let linkedWin = null;',
    '  const isSnap = (t) => typeof t === "string" && t.length > 40 && /BTCUSDT|"symbols"|oi_trend|trades_second/.test(t);',
    '  function sendPayload(rawJson, src) {',
    '    if (!isSnap(rawJson)) return false;',
    '    const ts = Date.now(), mb = (rawJson.length / 1048576).toFixed(2);',
    '    Store.set("latest_snapshot_packet", { timestamp: ts, rawJson, sizeMB: mb });',
    '    const siteUrl = Store.get("cfg_site_url", DEFAULT_SITE_URL);',
    '    try { const origin = new URL(siteUrl).origin; if (window.opener && !window.opener.closed) window.opener.postMessage({ type: "EASSETS_SYNC_PAYLOAD", source: src, timestamp: ts, rawJson }, origin); if (linkedWin && !linkedWin.closed) linkedWin.postMessage({ type: "EASSETS_SYNC_PAYLOAD", source: src, timestamp: ts, rawJson }, origin); } catch {}',
    '    return true;',
    '  }',
    '  try { const origClip = pageWin.navigator.clipboard.writeText.bind(pageWin.navigator.clipboard); pageWin.navigator.clipboard.writeText = async function (txt) { try { sendPayload(txt, "clipboard-hook"); } catch {} return origClip(txt); }; } catch {}',
    '  function mountPill() {',
    '    if (document.getElementById("eab-v5-pill")) return;',
    '    const btn = document.createElement("button"); btn.id = "eab-v5-pill"; btn.textContent = "⚡ Enviar p/ Quant v5";',
    '    btn.style.cssText = "position:fixed;bottom:18px;right:16px;z-index:2147483647;background:#10b981;color:#022c22;border:none;border-radius:999px;padding:9px 14px;font-weight:800;font-size:12px;box-shadow:0 8px 24px rgba(0,0,0,.45);cursor:pointer;";',
    '    btn.onclick = () => { const expBtn = Array.from(document.querySelectorAll("button,[role=button]")).find((el) => /json|ai\\s*export|copiar/i.test(el.textContent || "")); if (expBtn) expBtn.click(); setTimeout(() => { linkedWin = window.open(Store.get("cfg_site_url", DEFAULT_SITE_URL), "quant_terminal_tab"); }, 350); };',
    '    document.body.appendChild(btn);',
    '  }',
    '  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mountPill); else mountPill();',
    '})();'
  ].join('\n');
}

export function getInitialDemoJson() {
  return JSON.stringify({
    mode: 'demo-v5-wyckoff',
    symbols: 8,
    data: {
      BCHUSDT: {
        'price:1m': [216.66, 216.95, 217.20, 217.34, 217.60, 217.92, 218.22, 217.85, 217.38, 217.75, 218.02, 218.23, 218.10, 218.15],
        'price_change:1D': 4.18, 'oi:5m': 49080000, 'oi_trend:5m': 2.76, 'oi_trend:4h': 4.14,
        'lsr:5m': 2.2658, 'lsr_trend:5m': -2.84, 'lsr_trend:4h': -6.40,
        'trades_second:1m': [6, 7, 8, 9, 12, 15, 11, 14], 'trades_second:5m': 7.2, 'trades_level:1m': 3,
        'exp_btc:5m': 2.91, 'exp_btc:15m': 2.82, 'exp_btc:1h': 3.98, 'exp_btc:4h': 11.66,
        'exp:5m': 2.45, 'exp:15m': 4.12, 'exp:1h': 7.86, 'exp:4h': 10.11,
        'ema_trend:1m': 6, 'ema_trend:5m': 6, 'ema_trend:15m': 4, 'ema_trend:1h': 6, 'ema_trend:4h': 4, 'ema_trend:1D': 4,
        'rsi:5m': 63.4, 'rsi:15m': 64.9, 'rsi:1h': 66.1, 'rsi:1D': 58.2,
        'range_level:1m': 4, 'range_level:15m': 4, 'range_level:1h': 4, 'range_level:4h': 2
      },
      SUIUSDT: {
        'price:1m': [3.182, 3.190, 3.195, 3.204, 3.212, 3.208, 3.219, 3.226, 3.234, 3.231, 3.238, 3.241],
        'price_change:1D': 6.45, 'oi:5m': 184500000, 'oi_trend:5m': 3.42, 'oi_trend:4h': 8.90,
        'lsr:5m': 1.4820, 'lsr_trend:5m': -4.15, 'lsr_trend:4h': -11.20,
        'trades_second:1m': [14, 16, 18, 22, 34, 41, 45], 'trades_second:5m': 19.5, 'trades_level:1m': 4,
        'exp_btc:5m': 3.85, 'exp_btc:15m': 4.10, 'exp_btc:1h': 5.60, 'exp_btc:4h': 9.40,
        'exp:5m': 3.20, 'exp:15m': 5.40, 'exp:1h': 8.20, 'exp:4h': 12.50,
        'ema_trend:1m': 6, 'ema_trend:5m': 6, 'ema_trend:15m': 6, 'ema_trend:1h': 6, 'ema_trend:4h': 6, 'ema_trend:1D': 6,
        'rsi:5m': 67.2, 'rsi:15m': 66.0, 'rsi:1h': 64.8, 'rsi:1D': 62.1,
        'range_level:1m': 3, 'range_level:15m': 5, 'range_level:1h': 4, 'range_level:4h': 3
      },
      SOLUSDT: {
        'price:1m': [142.10, 142.40, 142.85, 142.60, 143.05, 143.30, 143.48, 143.22, 143.50, 143.44],
        'price_change:1D': 3.12, 'oi:5m': 1620000000, 'oi_trend:5m': 1.85, 'oi_trend:4h': 6.30,
        'lsr:5m': 1.8910, 'lsr_trend:5m': -1.92, 'lsr_trend:4h': -8.10,
        'trades_second:1m': [38, 42, 45, 52, 64, 68], 'trades_second:5m': 44.0, 'trades_level:1m': 2,
        'exp_btc:5m': 1.65, 'exp_btc:15m': 2.10, 'exp_btc:1h': 2.95, 'exp_btc:4h': 6.40,
        'exp:5m': 1.40, 'exp:15m': 3.10, 'exp:1h': 5.10, 'exp:4h': 7.80,
        'ema_trend:1m': 4, 'ema_trend:5m': 4, 'ema_trend:15m': 4, 'ema_trend:1h': 4, 'ema_trend:4h': 4, 'ema_trend:1D': 4,
        'rsi:5m': 59.8, 'rsi:15m': 60.4, 'rsi:1h': 61.2, 'rsi:1D': 57.0,
        'range_level:1m': 3, 'range_level:15m': 4, 'range_level:1h': 3, 'range_level:4h': 4
      },
      AAVEUSDT: {
        'price:1m': [165.4, 164.8, 164.2, 163.85, 164.3, 164.9, 165.4, 165.8, 165.95],
        'price_change:1D': 2.85, 'oi:5m': 92400000, 'oi_trend:5m': 1.95, 'oi_trend:4h': 5.20,
        'lsr:5m': 1.3800, 'lsr_trend:5m': -3.10, 'lsr_trend:4h': -7.30,
        'trades_second:1m': [5, 6, 6, 9, 14, 17], 'trades_second:5m': 6.4, 'trades_level:1m': 3,
        'exp_btc:5m': 1.80, 'exp_btc:15m': 1.90, 'exp_btc:1h': 3.10, 'exp_btc:4h': 7.20,
        'exp:5m': 1.60, 'exp:15m': 2.90, 'exp:1h': 4.80, 'exp:4h': 8.10,
        'ema_trend:1m': 6, 'ema_trend:5m': 4, 'ema_trend:15m': 4, 'ema_trend:1h': 4, 'ema_trend:4h': 4, 'ema_trend:1D': 2,
        'rsi:5m': 56.0, 'rsi:15m': 57.5, 'rsi:1h': 58.5, 'rsi:1D': 55.0,
        'range_level:1m': 4, 'range_level:15m': 4, 'range_level:1h': 5, 'range_level:4h': 3
      },
      BTCUSDT: {
        'price:1m': [61061.3, 61084.8, 60980.0, 60890.5, 60760.0, 60748.1, 60680.0, 60725.4, 60756.1],
        'price_change:1D': 1.96, 'oi:5m': 6226230000, 'oi_trend:5m': -2.86, 'oi_trend:4h': 10.26,
        'lsr:5m': 2.1476, 'lsr_trend:5m': -21.86, 'lsr_trend:4h': -48.88,
        'trades_second:1m': [98, 81, 77, 104, 82], 'trades_second:5m': 75.0, 'trades_level:1m': 1, 'trades_level:5m': 3,
        'exp:5m': -0.28, 'exp:15m': 0.90, 'exp:1h': 3.76, 'exp:4h': -1.64,
        'ema_trend:1m': -4, 'ema_trend:5m': -2, 'ema_trend:15m': 2, 'ema_trend:1h': 2, 'ema_trend:4h': 0, 'ema_trend:1D': -6,
        'rsi:5m': 46.2, 'rsi:15m': 49.5, 'rsi:1h': 52.4, 'rsi:1D': 34.0,
        'range_level:1m': 0, 'range_level:15m': 1, 'range_level:1h': 0, 'range_level:4h': 5
      },
      ETHUSDT: {
        'price:1m': [1702.33, 1701.72, 1696.40, 1693.20, 1691.10, 1688.20, 1686.49, 1689.96],
        'price_change:1D': -0.84, 'oi:5m': 4297460000, 'oi_trend:5m': -3.36, 'oi_trend:4h': 14.36,
        'lsr:5m': 2.3102, 'lsr_trend:5m': 1.15, 'lsr_trend:4h': -6.16,
        'trades_second:1m': [88, 94, 108, 124, 100], 'trades_second:5m': 81.0, 'trades_level:1m': 2,
        'exp_btc:5m': -1.43, 'exp_btc:15m': -1.45, 'exp_btc:1h': -0.49, 'exp_btc:4h': -1.26,
        'exp:5m': -1.15, 'exp:15m': -0.85, 'exp:1h': -0.40, 'exp:4h': 1.10,
        'ema_trend:1m': -6, 'ema_trend:5m': -6, 'ema_trend:15m': -4, 'ema_trend:1h': -4, 'ema_trend:4h': -2, 'ema_trend:1D': -6,
        'rsi:5m': 38.5, 'rsi:15m': 40.2, 'rsi:1h': 43.1, 'rsi:1D': 39.0,
        'range_level:1m': 0, 'range_level:15m': 3, 'range_level:1h': 3, 'range_level:4h': 5
      },
      LTCUSDT: {
        'price:1m': [43.60, 43.52, 43.41, 43.25, 43.17, 43.30, 43.39, 43.44],
        'price_change:1D': 0.42, 'oi:5m': 45320000, 'oi_trend:5m': -0.20, 'oi_trend:4h': -7.70,
        'lsr:5m': 2.2062, 'lsr_trend:5m': -2.87, 'lsr_trend:4h': -4.10,
        'trades_second:1m': [3, 3, 4, 5, 3], 'trades_second:5m': 3.0, 'trades_level:1m': 0,
        'exp_btc:5m': 0.95, 'exp_btc:15m': -1.26, 'exp_btc:1h': -4.07, 'exp_btc:4h': 1.03,
        'exp:1h': -0.26, 'ema_trend:1m': 2, 'ema_trend:5m': 0, 'ema_trend:15m': -2, 'ema_trend:1h': -2, 'ema_trend:1D': -4,
        'rsi:5m': 51.2, 'rsi:1h': 47.8, 'range_level:1m': 2, 'range_level:15m': 0, 'range_level:1h': 4, 'range_level:4h': 1
      },
      TRXUSDT: {
        'price:1m': [0.29025, 0.29010, 0.28988, 0.28959, 0.28963, 0.28958, 0.28972],
        'price_change:1D': -1.12, 'oi:5m': 61450000, 'oi_trend:5m': -1.32, 'oi_trend:4h': -10.65,
        'lsr:5m': 1.0109, 'lsr_trend:5m': 2.40, 'lsr_trend:4h': 1.80,
        'trades_second:1m': [3, 4, 7, 3, 3], 'trades_second:5m': 3.0, 'trades_level:1m': 2,
        'exp_btc:5m': -0.08, 'exp_btc:15m': -2.05, 'exp_btc:1h': -8.32, 'exp_btc:4h': -9.25,
        'exp:5m': -0.35, 'ema_trend:1m': -6, 'ema_trend:5m': -4, 'ema_trend:1D': -6,
        'rsi:5m': 41.0, 'rsi:1h': 36.4, 'rsi:1D': 27.1,
        'range_level:1m': 5, 'range_level:15m': 3, 'range_level:1h': 0, 'range_level:4h': 0
      }
    }
  });
}

/* =========================================================================
 * 7. CONTROLES BASE DA PONTE & BOOTSTRAP DO MÓDULO 1
 * ========================================================================= */
let bridgeEventsBound = false;

export function bindStandaloneBridgeControls() {
  if (bridgeEventsBound) return;
  bridgeEventsBound = true;

  const modal = document.getElementById('bridge-modal');
  const openModal = (focusTa = false) => {
    if (!modal) return;
    modal.classList.remove('hidden');
    if (focusTa) setTimeout(() => document.getElementById('manual-json-textarea')?.focus(), 120);
  };
  const closeModal = () => modal?.classList.add('hidden');

  document.getElementById('btn-open-bridge')?.addEventListener('click', () => openModal(false));
  document.getElementById('btn-close-bridge')?.addEventListener('click', closeModal);
  modal?.addEventListener('click', (ev) => { if (ev.target.id === 'bridge-modal') closeModal(); });

  document.getElementById('btn-quick-paste')?.addEventListener('click', () => smartPasteFromClipboard(() => openModal(true)));
  document.getElementById('btn-modal-paste')?.addEventListener('click', async () => {
    const ok = await smartPasteFromClipboard(() => openModal(true));
    if (ok) closeModal();
  });

  document.getElementById('btn-remote-pull')?.addEventListener('click', async () => {
    window.postMessage({ type: 'TERMINAL_REQUEST_CACHE' }, location.origin);
    window.dispatchEvent(new CustomEvent('terminal-request-eassets-pull'));
    const cached = await loadHeavySnapshotIDB();
    if (cached && cached.rawJson && INGEST_STATE.isDemo) {
      await ingestEAssetsPayload(cached.rawJson, cached.timestamp, 'indexeddb-cache', { skipSave: true });
    } else {
      showToast('Comando de busca enviado para a ponte Tampermonkey/Userscripts.', 'info');
    }
  });

  const siteUrlInput = document.getElementById('bridge-site-url');
  if (siteUrlInput) siteUrlInput.value = location.origin + location.pathname;

  document.getElementById('btn-copy-site-url')?.addEventListener('click', () => copyTextSafe(siteUrlInput.value, 'URL do Terminal copiada!'));
  document.getElementById('btn-launch-eassets')?.addEventListener('click', () => {
    window.open('https://eassets.ai', 'eassets_bridge_window');
    showToast('Abrindo eAssets conectado...', 'info');
  });
  document.getElementById('btn-pull-tm-cache')?.addEventListener('click', async () => {
    window.postMessage({ type: 'TERMINAL_REQUEST_CACHE' }, location.origin);
    const cached = await loadHeavySnapshotIDB();
    if (cached && cached.rawJson) {
      await ingestEAssetsPayload(cached.rawJson, cached.timestamp, 'indexeddb-cache', { skipSave: true, force: true });
      closeModal();
    } else {
      showToast('Solicitação enviada ao barramento Userscripts.', 'info');
    }
  });
  document.getElementById('btn-copy-userscript')?.addEventListener('click', () => {
    copyTextSafe(buildPreconfiguredUserscript(), 'Script (.user.js) copiado já com a URL deste site!');
  });

  document.getElementById('file-upload-input')?.addEventListener('change', (ev) => {
    const f = ev.target.files && ev.target.files[0];
    if (f) handleUploadedFile(f, closeModal);
    ev.target.value = '';
  });

  const manualTa = document.getElementById('manual-json-textarea');
  manualTa?.addEventListener('paste', (ev) => {
    const pasted = ev.clipboardData ? ev.clipboardData.getData('text') : '';
    if (pasted && pasted.length > 40) {
      ev.preventDefault();
      manualTa.value = `[Recebido ${(pasted.length / 1024).toFixed(0)} KB — processando...]`;
      setTimeout(async () => {
        const ok = await ingestEAssetsPayload(pasted, Date.now(), 'paste-ios', { force: true });
        manualTa.value = '';
        if (ok) closeModal();
      }, 30);
    }
  });

  document.getElementById('btn-process-textarea')?.addEventListener('click', async () => {
    const val = (manualTa?.value || '').trim();
    if (!val) return showToast('Cole o JSON no campo primeiro.', 'warn');
    const ok = await ingestEAssetsPayload(val, Date.now(), 'textarea-manual', { force: true });
    if (ok) {
      manualTa.value = '';
      closeModal();
    }
  });

  document.getElementById('btn-clear-idb')?.addEventListener('click', clearHeavySnapshotIDB);

  const rUrl = document.getElementById('relay-url-input');
  const rTok = document.getElementById('relay-token-input');
  const rInt = document.getElementById('relay-interval-select');
  if (rUrl) rUrl.value = localStorage.getItem('terminal_relay_url') || '';
  if (rTok) rTok.value = localStorage.getItem('terminal_relay_token') || 'quant-sync-2026';
  if (rInt) rInt.value = localStorage.getItem('terminal_relay_interval') || '0';

  document.getElementById('btn-save-relay')?.addEventListener('click', () => {
    localStorage.setItem('terminal_relay_url', (rUrl?.value || '').trim());
    localStorage.setItem('terminal_relay_token', (rTok?.value || '').trim() || 'quant-sync-2026');
    localStorage.setItem('terminal_relay_interval', rInt?.value || '0');
    setupCloudRelayPolling();
    showToast('Relay na Nuvem salvo!', 'success');
  });
}

let bootedOnce = false;

export async function bootIngestBridge() {
  if (bootedOnce) return INGEST_STATE;
  bootedOnce = true;

  hydrateLiquidityStoreFromLocal();

  // Hooks globais p/ compatibilidade total com qualquer versão do Tampermonkey / Userscripts
  const externalHook = (a1, a2) => {
    if (typeof a1 === 'string') return ingestEAssetsPayload(a1, Date.now(), 'window-hook');
    if (typeof a2 === 'string') return ingestEAssetsPayload(a2, Date.now(), 'window-hook');
    if (a1 && typeof a1 === 'object') return ingestEAssetsPayload(JSON.stringify(a1), Date.now(), 'window-object-hook');
  };
  window.onEAssetsSync = externalHook;
  window.processRawJson = externalHook;
  window.handleJsonText = externalHook;
  window.parseEAssetsJson = externalHook;
  window.loadEAssetsPayload = externalHook;
  window.importJsonString = externalHook;

  window.addEventListener('eassets-bridge-payload', (ev) => {
    if (ev?.detail?.payload) ingestEAssetsPayload(ev.detail.payload, Date.now(), 'custom-event-bridge');
  });

  window.addEventListener('message', (event) => {
    const msg = event.data;
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'EASSETS_SYNC_PAYLOAD' && msg.rawJson) {
      ingestEAssetsPayload(msg.rawJson, msg.timestamp || Date.now(), msg.source || 'tampermonkey-bus');
    } else if (msg.type === 'EASSETS_PAYLOAD_PUSH' && msg.payload) {
      ingestEAssetsPayload(msg.payload, msg.timestamp || Date.now(), 'tampermonkey-push');
    } else if (msg.type === 'LEGEND_LIQUIDITY_PUSH' && msg.pack) {
      attachLiquidityPack(msg.pack.symbol, msg.pack);
    }
  });

  const savedSnap = await loadHeavySnapshotIDB();
  if (savedSnap && savedSnap.rawJson) {
    const statusEl = document.getElementById('bridge-idb-status');
    if (statusEl) statusEl.textContent = `IndexedDB: ${savedSnap.sizeMB || '--'} MB restaurados`;
    await ingestEAssetsPayload(savedSnap.rawJson, savedSnap.timestamp, 'indexeddb-restore', { skipSave: true, silent: true });
  } else {
    await ingestEAssetsPayload(getInitialDemoJson(), Date.now(), 'demo-boot', { isDemo: true, skipSave: true, silent: true });
  }

  window.postMessage({ type: 'TERMINAL_REQUEST_CACHE' }, location.origin);
  refreshBinanceFundingAndPrices();
  setInterval(refreshBinanceFundingAndPrices, 60000);
  setupCloudRelayPolling();

  return INGEST_STATE;
}
