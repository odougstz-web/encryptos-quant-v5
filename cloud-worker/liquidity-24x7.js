/**
 * ENCRYPTOS QUANT v5 — MOTOR DE LIQUIDEZ, PISCINAS DE ALAVANCAGEM (10x–50x) & LIQUIDAÇÕES 24/7 NA NUVEM
 * Arquivo Oficial: cloud-worker/liquidity-24x7.js (v2.0.0)
 * Node.js 20 Puro (Zero Dependências Externas) • 100% Imune a HTTP 451 nos EUA (GitHub Actions)
 *
 * O que mudou na v2.0.0 (Auditoria Completa de Microestrutura):
 *  1. MAPA MAGNÉTICO DE PISCINAS DE ALAVANCAGEM VIRGENS (5x, 10x, 20x, 25x, 50x, 100x + WIPEOUT TRACKING):
 *     - Respeita o teto real de alavancagem e MMR de cada contrato (ex: 20x/25x em Binance Alpha vs 100x em Majors);
 *     - Ancora clusters de abertura de posições (Candles 15m VWAP + Volume/OI + LSR + EQH/EQL) e APAGA
 *       dinamicamente qualquer piscina cujo preço já foi varrido por pavios posteriores (só sobram piscinas virgens!);
 *     - Entrega shortLiqPoolAbove e longLiqPoolBelow prontos para o Bot (Passos 1–3) e para o Heatmap do chart.html.
 *  2. LIQUIDAÇÕES FORÇADAS EXECUTADAS MULTI-EX + DETECTOR DERIVATIVO (ZERO ERRO 451):
 *     - Coleta ordens reais de liquidação (OKX Swap liquidation-orders + detector de flush por queda de OI + HFT),
 *       mantendo histórico recente (recentEvents) para plotar bolhas de liquidação imediatas ao abrir o gráfico.
 *  3. PROFUNDIDADE EXECUTÁVEL (±1% / ±2% USD) & FILTRO ANTI-SPOOFING POR PERSISTÊNCIA:
 *     - Soma Order Book L2 em USD de 6 fontes (Binance Perp, Binance Vision Spot, OKX Swap+Spot, Bitget Perp,
 *       Hyperliquid Perp e Bybit Perp) com alinhamento automático de escala 1000x/1000000x;
 *     - Rastreia a firmeza de cada parede ao longo dos ciclos: diferencia Parede Institucional Firme (isFirm)
 *       de Ordem Fantasma cancelada antes do toque (spoofingWarning).
 *  4. SEPARAÇÃO ENTRE BOLSÃO DE EXPLOSÃO (AIR POCKET) vs. VÁCUO REAL DE EXAUSTÃO:
 *     - Livro ASK fino COM piscina virgem de Shorts acima = airPocketAbove (combustível explosivo pró-Long, nunca veto!);
 *     - Vácuo perigoso (exhaustionVacuum) só acende quando as piscinas na direção do movimento já foram limpas e o OI para.
 */
'use strict';
const {ACK_ONLY,firebaseRequestUrl,firebaseSuccessBody}=require('./firebase-write-ack');

const fs = require('fs');

const VERSION = '2.0.0';

const FIREBASE_DB_URL = String(
  process.env.FIREBASE_DB_URL || 'https://encryptos-cloud-default-rtdb.firebaseio.com'
).trim().replace(/\/+$/, '');
const FIREBASE_SECRET = String(process.env.FIREBASE_SECRET || '').trim();

const LOCAL_IPC_SNAPSHOT_PATH = String(
  process.env.ENCRYPTOS_LOCAL_SNAPSHOT || '/tmp/eassets_standardized_latest.json'
).trim();
const LOCAL_IPC_LIQ_OUTPUT_PATH = String(
  process.env.ENCRYPTOS_LOCAL_LIQ_PATH || '/tmp/eassets_liquidity_24x7.json'
).trim();

const ROUNDTRIP_COST = 0.0015;      // 0,10% Taker ida/volta + 0,05% slippage
const CACHE_TTL_MS = Math.max(8000, Number(process.env.LIQ_CACHE_TTL_MS || 15000));
const POOLS_TTL_MS = Math.max(25000, Number(process.env.LIQ_POOLS_TTL_MS || 45000));
const POLL_SEC = Math.max(15, Number(process.env.LIQ_POLL_SEC || 22));
const MAX_RUN_MINUTES = Math.max(5, Number(process.env.MAX_RUN_MINUTES || 236));
const MAX_SYNC_COINS = Math.max(10, Math.min(24, Number(process.env.LIQ_MAX_COINS || 18)));

const BIN_STEP_PCT = 0.25;          // Agrupamento granular de paredes a cada 0,25%
const POOL_BIN_STEP_PCT = 0.32;     // Agrupamento de piscinas de liquidação a cada 0,32%
const MAX_SCAN_DIST_PCT = 25.0;     // Raio de varredura do book e alavancagens (±25%)
const FUNDING_TRAP_LIMIT = 0.00045; // +0,045% veto de topo / -0,045% veto de fundo

const MAJOR_HIGH_LEV_BASES = new Set(['BTC', 'ETH']);
const MID_HIGH_LEV_BASES = new Set([
  'SOL', 'BNB', 'XRP', 'DOGE', 'ADA', 'AVAX', 'LINK', 'SUI', 'LTC', 'BCH',
  'DOT', 'NEAR', 'APT', 'ARB', 'OP', 'INJ', 'TRX', 'TON', 'PEPE', 'WIF'
]);

const memoryCache = new Map();
const poolsCache = new Map();
const wallPersistenceMemory = new Map();
const oiRingMemory = new Map();
const liqEventsMemory = new Map();

const CONTRACT_SPECS_CACHE = {
  ts: 0,
  loading: false,
  maxLevBySym: new Map(),
  maxLevSourceBySym: new Map()
};

/* =========================================================================
 * 1. UTILITÁRIOS PUROS & FETCH RESILIENTE COM TIMEOUT
 * ========================================================================= */
function num(v, fallback = 0) {
  if (Array.isArray(v)) {
    if (!v.length) return fallback;
    const last = v[v.length - 1];
    const n = Number(Array.isArray(last) ? last[last.length - 1] : last);
    return Number.isFinite(n) ? n : fallback;
  }
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function clamp(v, min, max) {
  const n = Number(v);
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

function roundPx(px) {
  const n = Number(px);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Number(n.toPrecision(8));
}

async function fetchJsonSafe(url, options = {}, timeoutMs = 4200, responseMode) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(firebaseRequestUrl(url,options.method,responseMode), {
      ...options,
      signal: ctrl.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'EncryptosQuantCloud/5.2',
        ...(options.headers || {})
      }
    });
    if (!res.ok) return null;
    return await firebaseSuccessBody(res,responseMode);
  } catch (_) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function parseSymbolMeta(rawSymbol) {
  const clean = String(rawSymbol || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const noQuote = clean.endsWith('USDT') ? clean.slice(0, -4) : clean;
  let prefixMult = 1;
  let rawBase = noQuote;

  if (noQuote.startsWith('1000000') && noQuote.length > 7) {
    prefixMult = 1000000;
    rawBase = noQuote.slice(7);
  } else if (noQuote.startsWith('1000') && noQuote.length > 4) {
    prefixMult = 1000;
    rawBase = noQuote.slice(4);
  }

  return {
    symbol: clean.endsWith('USDT') ? clean : `${clean}USDT`,
    baseWithPrefix: noQuote,
    rawBase,
    prefixMult
  };
}

/* =========================================================================
 * 2. ESPECIFICAÇÕES REAIS DE ALAVANCAGEM MÁXIMA & MMR POR CONTRATO (US-SAFE)
 * ========================================================================= */
async function refreshGlobalContractSpecsIfNeeded() {
  const now = Date.now();
  if (CONTRACT_SPECS_CACHE.maxLevBySym.size > 30 && (now - CONTRACT_SPECS_CACHE.ts) < 7200000) {
    return;
  }
  if (CONTRACT_SPECS_CACHE.loading) return;
  CONTRACT_SPECS_CACHE.loading = true;

  try {
    // Bitget USDT-FUTURES contracts + Hyperliquid meta funcionam 100% nos EUA (sem HTTP 451)
    const [bgContracts, hlMeta] = await Promise.all([
      fetchJsonSafe('https://api.bitget.com/api/v2/mix/market/contracts?productType=USDT-FUTURES', {}, 5000),
      fetchJsonSafe(
        'https://api.hyperliquid.xyz/info',
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'meta' }) },
        4500
      )
    ]);

    if (Array.isArray(bgContracts?.data)) {
      for (const row of bgContracts.data) {
        const sym = String(row?.symbol || '').toUpperCase();
        const maxLev = num(row?.maxLever, 0);
        if (sym && maxLev >= 2) {
          CONTRACT_SPECS_CACHE.maxLevBySym.set(sym, maxLev);
          CONTRACT_SPECS_CACHE.maxLevSourceBySym.set(sym, 'BITGET_CONTRACT_METADATA');
        }
      }
    }

    if (Array.isArray(hlMeta?.universe)) {
      for (const u of hlMeta.universe) {
        const name = String(u?.name || '').toUpperCase();
        const maxLev = num(u?.maxLeverage, 0);
        if (!name || maxLev < 2) continue;
        const norm = name.startsWith('K') && name.length > 3 ? `1000${name.slice(1)}USDT` : `${name}USDT`;
        if (!CONTRACT_SPECS_CACHE.maxLevBySym.has(norm)) {
          CONTRACT_SPECS_CACHE.maxLevBySym.set(norm, maxLev);
          CONTRACT_SPECS_CACHE.maxLevSourceBySym.set(norm, 'HYPERLIQUID_UNIVERSE_METADATA');
        }
      }
    }

    CONTRACT_SPECS_CACHE.ts = now;
  } catch (_) {
  } finally {
    CONTRACT_SPECS_CACHE.loading = false;
  }
}

async function fetchExchangeMaxLeverageAndMmr(symbol, oiUsd = 0) {
  await refreshGlobalContractSpecsIfNeeded();
  const meta = parseSymbolMeta(symbol);
  const directKey = CONTRACT_SPECS_CACHE.maxLevBySym.has(meta.symbol)
    ? meta.symbol
    : `${meta.rawBase}USDT`;
  const direct = CONTRACT_SPECS_CACHE.maxLevBySym.get(directKey) || 0;

  let maxLeverage = direct;
  const contractLeverageSource = direct > 0
    ? (CONTRACT_SPECS_CACHE.maxLevSourceBySym.get(directKey) || 'EXCHANGE_INSTRUMENT_METADATA')
    : 'HEURISTIC_FALLBACK';
  if (maxLeverage <= 0) {
    if (MAJOR_HIGH_LEV_BASES.has(meta.rawBase)) maxLeverage = 100;
    else if (MID_HIGH_LEV_BASES.has(meta.rawBase)) maxLeverage = 50;
    else if (oiUsd > 35e6) maxLeverage = 50;
    else maxLeverage = 25; // Moedas Binance Alpha / Perp-Only novas geralmente têm teto de 20x–25x
  }

  const mmrFrac = maxLeverage >= 100 ? 0.004 : (maxLeverage >= 50 ? 0.0065 : (maxLeverage >= 25 ? 0.010 : 0.015));
  return {
    maxLeverage: clamp(Math.round(maxLeverage), 5, 125),
    mmrFrac,
    contractLeverageSource,
    contractLeverageScope: 'CROSS_EXCHANGE_REFERENCE',
    mmrSource: 'LEVERAGE_TIER_ESTIMATE'
  };
}

/* =========================================================================
 * 3. COLETORES DE ORDER BOOK L2 EM 6 CORRETORAS + ESCALA 1000x AUTOMÁTICA
 * ========================================================================= */
function normalizeBookSide(rawLevels, refPrice, isAsk) {
  if (!Array.isArray(rawLevels) || rawLevels.length === 0) return [];
  const parsed = [];
  for (let i = 0; i < rawLevels.length; i++) {
    const row = rawLevels[i];
    const p = num(Array.isArray(row) ? row[0] : row?.px, 0);
    const q = num(Array.isArray(row) ? row[1] : row?.sz, 0);
    if (p > 0 && q > 0) {
      parsed.push({ rawPx: p, rawQty: q });
    }
  }
  if (parsed.length === 0) return [];

  let scale = 1;
  if (refPrice > 0) {
    const samplePx = parsed[0].rawPx;
    const ratio = refPrice / samplePx;
    if (ratio >= 0.68 && ratio <= 1.45) scale = 1;
    else if (ratio >= 680 && ratio <= 1450) scale = 1000;
    else if (ratio >= 680000 && ratio <= 1450000) scale = 1000000;
    else if (ratio >= 0.00068 && ratio <= 0.00145) scale = 0.001;
    else if (ratio >= 0.00000068 && ratio <= 0.00000145) scale = 0.000001;
    else return [];
  }

  const out = [];
  for (let i = 0; i < parsed.length; i++) {
    const alignedPx = parsed[i].rawPx * scale;
    const usd = parsed[i].rawPx * parsed[i].rawQty;
    if (usd <= 0) continue;
    if (refPrice > 0) {
      const distPct = Math.abs((alignedPx - refPrice) / refPrice) * 100;
      if (distPct > MAX_SCAN_DIST_PCT) continue;
      if (isAsk && alignedPx < refPrice * 0.999) continue;
      if (!isAsk && alignedPx > refPrice * 1.001) continue;
    }
    out.push({ price: alignedPx, usd });
  }
  return out;
}

async function fetchBinancePerpBook(meta, refPrice) {
  const url = `https://fapi.binance.com/fapi/v1/depth?symbol=${encodeURIComponent(meta.symbol)}&limit=500`;
  const data = await fetchJsonSafe(url, {}, 3200);
  if (!data || !Array.isArray(data.bids) || !Array.isArray(data.asks)) return null;
  const bids = normalizeBookSide(data.bids, refPrice, false);
  const asks = normalizeBookSide(data.asks, refPrice, true);
  if (!bids.length && !asks.length) return null;
  return { source: 'BINANCE_PERP', bids, asks };
}

async function fetchBinanceVisionSpotBook(meta, refPrice) {
  const spotSym = `${meta.rawBase}USDT`;
  const url = `https://data-api.binance.vision/api/v3/depth?symbol=${encodeURIComponent(spotSym)}&limit=500`;
  const data = await fetchJsonSafe(url, {}, 3800);
  if (!data || !Array.isArray(data.bids) || !Array.isArray(data.asks)) return null;
  const bids = normalizeBookSide(data.bids, refPrice, false);
  const asks = normalizeBookSide(data.asks, refPrice, true);
  if (!bids.length && !asks.length) return null;
  return { source: 'BINANCE_SPOT', bids, asks };
}

async function fetchOkxUnifiedBook(meta, refPrice) {
  // Prioriza Spot USD real p/ escala unitária limpa -> fallback SWAP na OKX (100% funcional nos EUA!)
  const spotUrl = `https://www.okx.com/api/v5/market/books?instId=${encodeURIComponent(`${meta.rawBase}-USDT`)}&sz=200`;
  const spotData = await fetchJsonSafe(spotUrl, {}, 3400);
  const sRow = Array.isArray(spotData?.data) ? spotData.data[0] : null;
  if (sRow && Array.isArray(sRow.bids) && Array.isArray(sRow.asks)) {
    const bids = normalizeBookSide(sRow.bids, refPrice, false);
    const asks = normalizeBookSide(sRow.asks, refPrice, true);
    if (bids.length || asks.length) return { source: 'OKX_BOOK', bids, asks };
  }

  const swapUrl = `https://www.okx.com/api/v5/market/books?instId=${encodeURIComponent(`${meta.rawBase}-USDT-SWAP`)}&sz=200`;
  const swapData = await fetchJsonSafe(swapUrl, {}, 3400);
  const row = Array.isArray(swapData?.data) ? swapData.data[0] : null;
  if (row && Array.isArray(row.bids) && Array.isArray(row.asks)) {
    const bids = normalizeBookSide(row.bids, refPrice, false);
    const asks = normalizeBookSide(row.asks, refPrice, true);
    if (bids.length || asks.length) return { source: 'OKX_PERP', bids, asks };
  }
  return null;
}

async function fetchBitgetFuturesBook(meta, refPrice) {
  const candidates = [meta.symbol];
  if (meta.rawBase !== meta.baseWithPrefix) candidates.push(`${meta.rawBase}USDT`);
  for (const sym of candidates) {
    const url = `https://api.bitget.com/api/v2/mix/market/merge-depth?productType=USDT-FUTURES&symbol=${encodeURIComponent(sym)}&limit=100`;
    const data = await fetchJsonSafe(url, {}, 3800);
    const res = data?.data;
    if (res && Array.isArray(res.bids) && Array.isArray(res.asks)) {
      const bids = normalizeBookSide(res.bids, refPrice, false);
      const asks = normalizeBookSide(res.asks, refPrice, true);
      if (bids.length || asks.length) return { source: 'BITGET_PERP', bids, asks };
    }
  }
  return null;
}

async function fetchBybitLinearBook(meta, refPrice) {
  const candidates = [meta.symbol];
  if (meta.rawBase !== meta.baseWithPrefix) candidates.push(`${meta.rawBase}USDT`);
  for (const sym of candidates) {
    const url = `https://api.bybit.com/v5/market/orderbook?category=linear&symbol=${encodeURIComponent(sym)}&limit=200`;
    const data = await fetchJsonSafe(url, {}, 3200);
    const res = data?.result;
    if (res && Array.isArray(res.b) && Array.isArray(res.a)) {
      const bids = normalizeBookSide(res.b, refPrice, false);
      const asks = normalizeBookSide(res.a, refPrice, true);
      if (bids.length || asks.length) return { source: 'BYBIT_PERP', bids, asks };
    }
  }
  return null;
}

async function fetchHyperliquidBook(meta, refPrice) {
  const coins = meta.prefixMult === 1000 ? [`k${meta.rawBase}`, meta.rawBase] : [meta.rawBase];
  for (const coin of coins) {
    const data = await fetchJsonSafe(
      'https://api.hyperliquid.xyz/info',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'l2Book', coin })
      },
      3800
    );
    const lvls = data?.levels;
    if (Array.isArray(lvls) && Array.isArray(lvls[0]) && Array.isArray(lvls[1])) {
      const bids = normalizeBookSide(lvls[0], refPrice, false);
      const asks = normalizeBookSide(lvls[1], refPrice, true);
      if (bids.length || asks.length) return { source: 'HYPERLIQUID', bids, asks };
    }
  }
  return null;
}

async function fetchFundingRateResilient(meta) {
  const bData = await fetchJsonSafe(
    `https://fapi.binance.com/fapi/v1/premiumIndex?symbol=${encodeURIComponent(meta.symbol)}`,
    {},
    2400
  );
  if (bData && bData.lastFundingRate !== undefined) return num(bData.lastFundingRate, 0);

  const bgCandidates = [meta.symbol];
  if (meta.rawBase !== meta.baseWithPrefix) bgCandidates.push(`${meta.rawBase}USDT`);
  for (const sym of bgCandidates) {
    const bgData = await fetchJsonSafe(
      `https://api.bitget.com/api/v2/mix/market/current-fund-rate?symbol=${encodeURIComponent(sym)}&productType=usdt-futures`,
      {},
      2600
    );
    const bgRow = Array.isArray(bgData?.data) ? bgData.data[0] : null;
    if (bgRow && bgRow.fundingRate !== undefined) return num(bgRow.fundingRate, 0);
  }

  const okxData = await fetchJsonSafe(
    `https://www.okx.com/api/v5/public/funding-rate?instId=${encodeURIComponent(`${meta.rawBase}-USDT-SWAP`)}`,
    {},
    2600
  );
  const okxRow = Array.isArray(okxData?.data) ? okxData.data[0] : null;
  if (okxRow && okxRow.fundingRate !== undefined) return num(okxRow.fundingRate, 0);

  const byData = await fetchJsonSafe(
    `https://api.bybit.com/v5/market/tickers?category=linear&symbol=${encodeURIComponent(meta.symbol)}`,
    {},
    2400
  );
  const byRow = byData?.result?.list?.[0];
  if (byRow && byRow.fundingRate !== undefined && byRow.fundingRate !== '') return num(byRow.fundingRate, 0);

  return 0;
}

/* =========================================================================
 * 4. PAREDES INSTITUCIONAIS, PROFUNDIDADE EXECUTÁVEL (±1%/±2%) & ANTI-SPOOFING
 * ========================================================================= */
function buildClusteredWallsAndDepth(books, refPrice, isAsk) {
  const buckets = new Map();
  let totalUsd = 0;
  let nearZoneUsd = 0;
  let depth1PctUsd = 0;
  let depth2PctUsd = 0;

  for (const bk of books) {
    const list = isAsk ? bk.asks : bk.bids;
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      const pctFromRef = ((item.price - refPrice) / refPrice) * 100;
      const absDist = Math.abs(pctFromRef);
      if (absDist > MAX_SCAN_DIST_PCT) continue;

      if (absDist <= 1.0) depth1PctUsd += item.usd;
      if (absDist <= 2.0) depth2PctUsd += item.usd;
      if (absDist < 0.08) continue;

      totalUsd += item.usd;
      if (absDist <= 6.0) nearZoneUsd += item.usd;

      const binIdx = Math.round(pctFromRef / BIN_STEP_PCT);
      let b = buckets.get(binIdx);
      if (!b) {
        b = { binIdx, weightedPxSum: 0, usd: 0, sources: new Set() };
        buckets.set(binIdx, b);
      }
      b.weightedPxSum += item.price * item.usd;
      b.usd += item.usd;
      b.sources.add(bk.source);
    }
  }

  const arr = [];
  for (const b of buckets.values()) {
    if (b.usd <= 0) continue;
    const avgPx = b.weightedPxSum / b.usd;
    const distPct = Math.abs(((avgPx - refPrice) / refPrice) * 100);
    arr.push({
      side: isAsk ? 'ASK' : 'BID',
      price: roundPx(avgPx),
      distPct: Number(distPct.toFixed(2)),
      usd: Math.round(b.usd),
      exchanges: Array.from(b.sources)
    });
  }

  if (arr.length === 0) {
    return {
      totalUsd: 0,
      nearZoneUsd: 0,
      depth1PctUsd: Math.round(depth1PctUsd),
      depth2PctUsd: Math.round(depth2PctUsd),
      heavyThresholdUsd: 15000,
      walls: [],
      nearestWall: null
    };
  }

  const sortedByUsd = [...arr].sort((a, b) => a.usd - b.usd);
  const medianUsd = sortedByUsd[Math.floor(sortedByUsd.length * 0.5)].usd || 1;
  const heavyThreshold = Math.max(12000, medianUsd * 2.5);

  const heavyWalls = arr
    .filter((w) => w.usd >= heavyThreshold || (w.exchanges.length >= 2 && w.usd >= medianUsd * 2.0))
    .sort((a, b) => a.distPct - b.distPct);

  const topWalls = [...heavyWalls]
    .sort((a, b) => b.usd - a.usd)
    .slice(0, 7)
    .sort((a, b) => a.distPct - b.distPct);

  return {
    totalUsd: Math.round(totalUsd),
    nearZoneUsd: Math.round(nearZoneUsd),
    depth1PctUsd: Math.round(depth1PctUsd),
    depth2PctUsd: Math.round(depth2PctUsd),
    medianBinUsd: Math.round(medianUsd),
    heavyThresholdUsd: Math.round(heavyThreshold),
    walls: topWalls,
    nearestWall: heavyWalls.length > 0 ? heavyWalls[0] : null
  };
}

function evaluateWallPersistenceAndSpoofing(symbol, refPrice, askSide, bidSide) {
  const now = Date.now();
  const prevState = wallPersistenceMemory.get(symbol) || {
    lastPrice: refPrice,
    tracked: [],
    recentVanishedAsk: 0,
    recentVanishedBid: 0
  };

  const minTouched = Math.min(prevState.lastPrice, refPrice);
  const maxTouched = Math.max(prevState.lastPrice, refPrice);

  let vanishedAsk = Math.floor(prevState.recentVanishedAsk * 0.65);
  let vanishedBid = Math.floor(prevState.recentVanishedBid * 0.65);

  const allCurrent = [...(askSide.walls || []), ...(bidSide.walls || [])];

  // 1. Verifica paredes grandes do ciclo anterior que estavam perto (< 2,2%) e sumiram SEM o preço tocá-las!
  for (const oldW of prevState.tracked) {
    if (now - oldW.lastSeenTs > 95000) continue;
    const stillThere = allCurrent.some(
      (cw) => cw.side === oldW.side && Math.abs(cw.price - oldW.price) / oldW.price <= 0.0035 && cw.usd >= oldW.usd * 0.45
    );
    if (!stillThere && oldW.distPct <= 2.2) {
      const wasFilledByPrice = oldW.side === 'ASK'
        ? maxTouched >= oldW.price * 0.9985
        : minTouched <= oldW.price * 1.0015;
      if (!wasFilledByPrice) {
        if (oldW.side === 'ASK') vanishedAsk++;
        else vanishedBid++;
      }
    }
  }

  // 2. Atualiza contadores de persistência de cada parede atual
  const nextTracked = [];
  const enrichWall = (w) => {
    const match = prevState.tracked.find(
      (oldW) => oldW.side === w.side && Math.abs(oldW.price - w.price) / w.price <= 0.0035
    );
    const seenCycles = match ? Math.min(20, match.seenCycles + 1) : 1;
    const multiEx = Array.isArray(w.exchanges) && w.exchanges.length >= 2;
    const isFirm = Boolean(seenCycles >= 2 || (multiEx && w.usd >= 35000));
    const sideVanished = w.side === 'ASK' ? vanishedAsk : vanishedBid;
    const isSpoofSuspect = Boolean(!isFirm && seenCycles === 1 && !multiEx && sideVanished >= 2 && w.distPct <= 2.0);

    w.persistenceCycles = seenCycles;
    w.isFirm = isFirm;
    w.isSpoofSuspect = isSpoofSuspect;
    w.mkt = multiEx ? `${w.exchanges.length}Ex` : (w.exchanges?.[0] || 'BOOK').replace(/_PERP|_BOOK/, '');

    nextTracked.push({
      side: w.side,
      price: w.price,
      usd: w.usd,
      distPct: w.distPct,
      seenCycles,
      lastSeenTs: now
    });
  };

  (askSide.walls || []).forEach(enrichWall);
  (bidSide.walls || []).forEach(enrichWall);

  wallPersistenceMemory.set(symbol, {
    lastPrice: refPrice,
    tracked: nextTracked.slice(0, 24),
    recentVanishedAsk: vanishedAsk,
    recentVanishedBid: vanishedBid
  });

  const firmAskCount = (askSide.walls || []).filter((w) => w.isFirm).length;
  const firmBidCount = (bidSide.walls || []).filter((w) => w.isFirm).length;
  const spoofingWarning = (vanishedAsk + vanishedBid) >= 3;
  const spoofingSide = vanishedAsk > vanishedBid ? 'ASK' : (vanishedBid > vanishedAsk ? 'BID' : 'NONE');

  return {
    firmAskCount,
    firmBidCount,
    cancelledWallsRecent: vanishedAsk + vanishedBid,
    spoofingWarning,
    spoofingSide,
    confidencePct: clamp(55 + (firmAskCount + firmBidCount) * 8 - (vanishedAsk + vanishedBid) * 9, 25, 98)
  };
}

/* =========================================================================
 * 5. MAPA MAGNÉTICO DE PISCINAS DE ALAVANCAGEM (10x–50x) + WIPEOUT TRACKING
 * ========================================================================= */
async function fetch15mCandlesUsSafe(meta, limit = 96) {
  // Ordem resiliente e imune a HTTP 451 nos EUA (Bitget Perp -> OKX Swap -> Binance Vision -> FAPI)
  const bgCandidates = [meta.symbol];
  if (meta.rawBase !== meta.baseWithPrefix) bgCandidates.push(`${meta.rawBase}USDT`);

  for (const sym of bgCandidates) {
    const bgUrl = `https://api.bitget.com/api/v2/mix/market/candles?productType=USDT-FUTURES&symbol=${encodeURIComponent(sym)}&granularity=15m&limit=${limit}`;
    const bg = await fetchJsonSafe(bgUrl, {}, 3800);
    if (Array.isArray(bg?.data) && bg.data.length >= 24) {
      return bg.data
        .map((k) => ({
          time: Math.floor(num(k[0], 0) / 1000),
          open: num(k[1], 0),
          high: num(k[2], 0),
          low: num(k[3], 0),
          close: num(k[4], 0),
          volume: num(k[6], 0) || (num(k[5], 0) * num(k[4], 0))
        }))
        .filter((b) => b.time > 0 && b.close > 0)
        .sort((a, b) => a.time - b.time);
    }
  }

  const okxUrl = `https://www.okx.com/api/v5/market/candles?instId=${encodeURIComponent(`${meta.rawBase}-USDT-SWAP`)}&bar=15m&limit=${limit}`;
  const okx = await fetchJsonSafe(okxUrl, {}, 3800);
  if (Array.isArray(okx?.data) && okx.data.length >= 24) {
    return okx.data
      .map((k) => ({
        time: Math.floor(num(k[0], 0) / 1000),
        open: num(k[1], 0),
        high: num(k[2], 0),
        low: num(k[3], 0),
        close: num(k[4], 0),
        volume: num(k[7], 0) || (num(k[5], 0) * num(k[4], 0))
      }))
      .filter((b) => b.time > 0 && b.close > 0)
      .sort((a, b) => a.time - b.time);
  }

  const visUrl = `https://data-api.binance.vision/api/v3/klines?symbol=${encodeURIComponent(`${meta.rawBase}USDT`)}&interval=15m&limit=${limit}`;
  const vis = await fetchJsonSafe(visUrl, {}, 3800);
  if (Array.isArray(vis) && vis.length >= 24) {
    const mult = meta.prefixMult || 1;
    return vis
      .map((k) => ({
        time: Math.floor(num(k[0], 0) / 1000),
        open: num(k[1], 0) * mult,
        high: num(k[2], 0) * mult,
        low: num(k[3], 0) * mult,
        close: num(k[4], 0) * mult,
        volume: num(k[7], 0) || (num(k[5], 0) * num(k[4], 0))
      }))
      .filter((b) => b.time > 0 && b.close > 0)
      .sort((a, b) => a.time - b.time);
  }

  const fapiUrl = `https://fapi.binance.com/fapi/v1/klines?symbol=${encodeURIComponent(meta.symbol)}&interval=15m&limit=${limit}`;
  const fapi = await fetchJsonSafe(fapiUrl, {}, 3200);
  if (Array.isArray(fapi) && fapi.length >= 24) {
    return fapi
      .map((k) => ({
        time: Math.floor(num(k[0], 0) / 1000),
        open: num(k[1], 0),
        high: num(k[2], 0),
        low: num(k[3], 0),
        close: num(k[4], 0),
        volume: num(k[7], 0) || (num(k[5], 0) * num(k[4], 0))
      }))
      .filter((b) => b.time > 0 && b.close > 0)
      .sort((a, b) => a.time - b.time);
  }

  return [];
}

async function buildSyntheticLiquidationPools(symbol, refPrice, opts = {}) {
  const meta = parseSymbolMeta(symbol);
  const now = Date.now();
  const cached = poolsCache.get(meta.symbol);
  if (!opts.forceFreshPools && cached && (now - cached.ts) < POOLS_TTL_MS && Math.abs(cached.refPrice - refPrice) / refPrice < 0.012) {
    return cached.data;
  }

  const oiUsd = Math.max(500000, num(opts.oiUsd, 8e6));
  const lsrVal = clamp(num(opts.lsr, 1.25), 0.15, 6.0);
  const lsrTrend = num(opts.lsrTrend, 0);
  const fundingRate = num(opts.fundingRate, 0);
  const spec = opts.contractSpec || (await fetchExchangeMaxLeverageAndMmr(meta.symbol, oiUsd));

  const candles = Array.isArray(opts.candles15m) && opts.candles15m.length >= 24
    ? opts.candles15m
    : await fetch15mCandlesUsSafe(meta, 96);

  if (!candles.length || refPrice <= 0) {
    return {
      shortPoolsAbove: [],
      longPoolsBelow: [],
      shortLiqPoolAbove: null,
      longLiqPoolBelow: null,
      magnetDirection: 'BALANCED',
      fuelRatioUpVsDown: 1.0
    };
  }

  // Bandas reais de alavancagem filtradas pelo teto real do contrato!
  const candidateTiers = [
    { lev: 100, weight: 0.11 },
    { lev: 50, weight: 0.22 },
    { lev: 25, weight: 0.28 },
    { lev: 20, weight: 0.23 },
    { lev: 10, weight: 0.16 }
  ].filter((t) => t.lev <= spec.maxLeverage);

  if (!candidateTiers.length) {
    candidateTiers.push({ lev: Math.min(10, spec.maxLeverage), weight: 1.0 });
  }
  const tierWeightSum = candidateTiers.reduce((s, t) => s + t.weight, 0) || 1;

  // Proporção global Longs vs Shorts calibrada por LSR + tendência do LSR + Funding Rate
  const rawLongShare = lsrVal / (1 + lsrVal);
  const fundingBias = fundingRate >= 0.00025 ? 0.06 : (fundingRate <= -0.00015 ? -0.06 : 0);
  const trendBias = lsrTrend <= -3.0 ? -0.05 : (lsrTrend >= 3.0 ? 0.05 : 0);
  const baseLongShare = clamp(rawLongShare + fundingBias + trendBias, 0.18, 0.82);

  // Pré-computa a máxima futura e a mínima futura a partir de cada vela i+1..N-1 (Wipeout Tracking O(N)!)
  const n = candles.length;
  const futureMaxHigh = new Array(n).fill(0);
  const futureMinLow = new Array(n).fill(Infinity);
  let runMaxH = refPrice;
  let runMinL = refPrice;
  for (let i = n - 1; i >= 0; i--) {
    futureMaxHigh[i] = runMaxH;
    futureMinLow[i] = runMinL;
    if (candles[i].high > runMaxH) runMaxH = candles[i].high;
    if (candles[i].low > 0 && candles[i].low < runMinL) runMinL = candles[i].low;
  }

  const totalVol = candles.reduce((s, b) => s + Math.max(1, b.volume || 1), 0) || 1;
  const activeLeveragedOiPoolUsd = oiUsd * 0.28;

  const shortBins = new Map();
  const longBins = new Map();

  const addClusterToBin = (binMap, liqPx, usd, levLabel, isStopPool = false) => {
    if (usd < 1500 || liqPx <= 0) return;
    const pctFromRef = ((liqPx - refPrice) / refPrice) * 100;
    const absDist = Math.abs(pctFromRef);
    if (absDist < 0.22 || absDist > MAX_SCAN_DIST_PCT) return;

    const binKey = Math.round(pctFromRef / POOL_BIN_STEP_PCT);
    let b = binMap.get(binKey);
    if (!b) {
      b = { weightedPx: 0, usd: 0, clusters: 0, levCounts: {}, hasStopPool: false };
      binMap.set(binKey, b);
    }
    b.weightedPx += liqPx * usd;
    b.usd += usd;
    b.clusters += 1;
    b.levCounts[levLabel] = (b.levCounts[levLabel] || 0) + usd;
    if (isStopPool) b.hasStopPool = true;
  };

  for (let i = 0; i < n; i++) {
    const bar = candles[i];
    const vwap = (bar.high + bar.low + 2 * bar.close) * 0.25;
    const volShare = Math.max(1, bar.volume || 1) / totalVol;
    const recencyMult = 0.65 + 0.70 * (i / Math.max(1, n - 1));
    const barOiUsd = activeLeveragedOiPoolUsd * volShare * recencyMult;

    const barBullish = bar.close >= bar.open;
    const localLongShare = clamp(baseLongShare + (barBullish ? 0.04 : -0.04), 0.15, 0.85);
    const localShortShare = 1 - localLongShare;

    for (let t = 0; t < candidateTiers.length; t++) {
      const tier = candidateTiers[t];
      const normW = tier.weight / tierWeightSum;
      const lev = tier.lev;

      // 1. Piscina de Shorts abertos na vela i (liquidam ACIMA de P0)
      const shortLiqPx = vwap * (1 + (1 / lev) - spec.mmrFrac - ROUNDTRIP_COST);
      // WIPEOUT CHECK: Se qualquer máxima futura já tocou shortLiqPx, esses shorts JÁ FORAM LIQUIDADOS!
      if (shortLiqPx > refPrice * 1.002 && futureMaxHigh[i] < shortLiqPx * 0.9995) {
        addClusterToBin(shortBins, shortLiqPx, barOiUsd * localShortShare * normW, `${lev}x`, false);
      }

      // 2. Piscina de Longs abertos na vela i (liquidam ABAIXO de P0)
      const longLiqPx = vwap * (1 - (1 / lev) + spec.mmrFrac + ROUNDTRIP_COST);
      // WIPEOUT CHECK: Se qualquer mínima futura já furou longLiqPx, esses longs JÁ FORAM LIQUIDADOS!
      if (longLiqPx > 0 && longLiqPx < refPrice * 0.998 && futureMinLow[i] > longLiqPx * 1.0005) {
        addClusterToBin(longBins, longLiqPx, barOiUsd * localLongShare * normW, `${lev}x`, false);
      }
    }

    // 3. Piscinas de Stops Técnicos em Topos/Fundos de Swing Virgens (EQH / EQL causais c/ 2 velas à direita)
    if (i >= 2 && i <= n - 3) {
      const isSwingHigh = bar.high >= candles[i - 1].high && bar.high >= candles[i - 2].high &&
        bar.high >= candles[i + 1].high && bar.high >= candles[i + 2].high;
      if (isSwingHigh && bar.high > refPrice * 1.003 && futureMaxHigh[i] <= bar.high * 1.001) {
        addClusterToBin(shortBins, bar.high * 1.0025, oiUsd * 0.012 * (1 - baseLongShare), 'EQH', true);
      }

      const isSwingLow = bar.low <= candles[i - 1].low && bar.low <= candles[i - 2].low &&
        bar.low <= candles[i + 1].low && bar.low <= candles[i + 2].low;
      if (isSwingLow && bar.low < refPrice * 0.997 && futureMinLow[i] >= bar.low * 0.999) {
        addClusterToBin(longBins, bar.low * 0.9975, oiUsd * 0.012 * baseLongShare, 'EQL', true);
      }
    }
  }

  const formatPoolList = (binMap, sideTag) => {
    const raw = [];
    for (const b of binMap.values()) {
      if (b.usd < 4000) continue;
      const px = b.weightedPx / b.usd;
      const distPct = Math.abs(((px - refPrice) / refPrice) * 100);
      const topLev = Object.entries(b.levCounts).sort((a, c) => c[1] - a[1])[0]?.[0] || '25x';
      raw.push({
        side: sideTag,
        price: roundPx(px),
        distPct: Number(distPct.toFixed(2)),
        usd: Math.round(b.usd),
        leverageBand: topLev,
        clusterCount: b.clusters,
        isVirgin: true,
        hasStopPool: b.hasStopPool,
        gravityScore: b.usd / Math.pow(Math.max(0.6, distPct), 0.72),
        label: `${sideTag === 'SHORT_LIQ' ? '🧲' : '🩸'} ${topLev} ${sideTag === 'SHORT_LIQ' ? 'SHORTS' : 'LONGS'}`
      });
    }
    return raw.sort((a, c) => c.gravityScore - a.gravityScore).slice(0, 6).sort((a, c) => a.distPct - c.distPct);
  };

  const shortPoolsAbove = formatPoolList(shortBins, 'SHORT_LIQ');
  const longPoolsBelow = formatPoolList(longBins, 'LONG_LIQ');

  const bestShortMagnet = [...shortPoolsAbove].sort((a, c) => c.gravityScore - a.gravityScore)[0] || null;
  const bestLongMagnet = [...longPoolsBelow].sort((a, c) => c.gravityScore - a.gravityScore)[0] || null;

  const totalShortFuelUsd = shortPoolsAbove.reduce((s, p) => s + p.usd, 0);
  const totalLongFuelUsd = longPoolsBelow.reduce((s, p) => s + p.usd, 0);
  const fuelRatioUpVsDown = Number(((totalShortFuelUsd + 1000) / (totalLongFuelUsd + 1000)).toFixed(2));

  const magnetDirection = fuelRatioUpVsDown >= 1.32
    ? 'SHORT_SQUEEZE_UP'
    : (fuelRatioUpVsDown <= 0.75 ? 'LONG_FLUSH_DOWN' : 'BALANCED');

  const stripGravity = (p) => {
    if (!p) return null;
    const copy = Object.assign({}, p);
    delete copy.gravityScore;
    return copy;
  };

  const result = {
    model: 'OHLCV_OI_LSR_FUNDING_LIQUIDATION_POOLS_V1',
    generatedAt: now, referencePrice: refPrice,
    isEstimated: true,
    mmrFrac: spec.mmrFrac,
    contractLeverageSource: spec.contractLeverageSource || 'HEURISTIC_FALLBACK',
    contractLeverageScope: spec.contractLeverageScope || 'CROSS_EXCHANGE_REFERENCE',
    mmrSource: spec.mmrSource || 'LEVERAGE_TIER_ESTIMATE',
    maxContractLeverage: spec.maxLeverage,
    shortPoolsAbove: shortPoolsAbove.map(stripGravity),
    longPoolsBelow: longPoolsBelow.map(stripGravity),
    shortLiqPoolAbove: stripGravity(bestShortMagnet),
    longLiqPoolBelow: stripGravity(bestLongMagnet),
    totalShortFuelUsd: Math.round(totalShortFuelUsd),
    totalLongFuelUsd: Math.round(totalLongFuelUsd),
    fuelRatioUpVsDown,
    magnetDirection
  };

  poolsCache.set(meta.symbol, { ts: now, refPrice, data: result });
  return result;
}

/* =========================================================================
 * 6. LIQUIDAÇÕES REAIS EXECUTADAS MULTI-EX + DETECTOR DE FLUSH POR QUEDA DE OI
 * ========================================================================= */
async function fetchExecutedLiquidationsMultiEx(meta, refPrice, derivCtx = {}) {
  const now = Date.now();
  const sym = meta.symbol;
  let events = (liqEventsMemory.get(sym) || []).filter((e) => (now - e.ts) <= 1800000);
  const seenKeys = new Set(events.map((e) => e.k));

  // 1. OKX Public Swap Liquidation Orders (100% gratuito e sem bloqueio 451 nos EUA!)
  const okxUrl = `https://www.okx.com/api/v5/public/liquidation-orders?instType=SWAP&uly=${encodeURIComponent(`${meta.rawBase}-USDT`)}&state=filled`;
  const okxData = await fetchJsonSafe(okxUrl, {}, 3200);
  const details = Array.isArray(okxData?.data?.[0]?.details) ? okxData.data[0].details : [];

  for (let i = 0; i < details.length; i++) {
    const d = details[i];
    const ts = num(d?.ts, 0);
    if (!ts || (now - ts) > 1800000) continue;
    const bkPx = num(d?.bkPx, 0) * (meta.prefixMult || 1);
    const sz = num(d?.sz, 0);
    if (bkPx <= 0 || sz <= 0) continue;
    const estUsd = Math.round(bkPx * sz);
    if (estUsd < 500) continue;

    const posSide = String(d?.posSide || '').toLowerCase();
    const liqType = posSide === 'short'
      ? 'SHORT_LIQ'
      : (posSide === 'long' ? 'LONG_LIQ' : (String(d?.side || '').toLowerCase() === 'buy' ? 'SHORT_LIQ' : 'LONG_LIQ'));

    const k = `OKX_${ts}_${liqType}_${Math.round(bkPx * 1000)}`;
    if (!seenKeys.has(k)) {
      seenKeys.add(k);
      events.push({ k, ts, px: roundPx(bkPx), usd: estUsd, side: liqType, src: 'OKX', priceType: 'BANKRUPTCY_PRICE' });
    }
  }

  // 2. Detector Derivativo Universal (cobre Binance Alpha / Perp-Only exclusivas da Binance via queda súbita de OI + HFT)
  const curOiUsd = num(derivCtx.oiUsd, 0);
  const trMin1 = num(derivCtx.trMin1, 0);
  if (curOiUsd > 0 && refPrice > 0) {
    const ring = oiRingMemory.get(sym) || [];
    const prev = ring.length ? ring[ring.length - 1] : null;
    if (prev && (now - prev.ts) >= 12000 && (now - prev.ts) <= 180000) {
      const oiDropUsd = prev.oiUsd - curOiUsd;
      const oiDropPct = (oiDropUsd / Math.max(1, prev.oiUsd)) * 100;
      const pxChgPct = ((refPrice - prev.px) / prev.px) * 100;

      if (oiDropUsd >= 25000 && oiDropPct >= 0.35 && (Math.abs(pxChgPct) >= 0.35 || trMin1 >= 900)) {
        const liqType = pxChgPct >= 0 ? 'SHORT_LIQ' : 'LONG_LIQ';
        const bucketTs = Math.floor(now / 15000) * 15000;
        const k = `OI_${bucketTs}_${liqType}`;
        if (!seenKeys.has(k)) {
          seenKeys.add(k);
          events.push({
            k,
            ts: now,
            px: roundPx(refPrice),
            usd: Math.round(oiDropUsd),
            side: liqType,
            src: 'OI_FLUSH',
            priceType: 'OBSERVATION_PRICE_ESTIMATE'
          });
        }
      }
    }
    ring.push({ ts: now, oiUsd: curOiUsd, px: refPrice });
    if (ring.length > 25) ring.shift();
    oiRingMemory.set(sym, ring);
  }

  events.sort((a, b) => b.ts - a.ts);
  if (events.length > 40) events = events.slice(0, 40);
  liqEventsMemory.set(sym, events);

  let shortLiqUsd5m = 0, longLiqUsd5m = 0;
  let shortLiqUsd15m = 0, longLiqUsd15m = 0;
  for (const e of events) {
    const ageMs = now - e.ts;
    if (ageMs <= 900000) {
      if (e.side === 'SHORT_LIQ') shortLiqUsd15m += e.usd;
      else longLiqUsd15m += e.usd;
    }
    if (ageMs <= 300000) {
      if (e.side === 'SHORT_LIQ') shortLiqUsd5m += e.usd;
      else longLiqUsd5m += e.usd;
    }
  }

  let cascadeState = 'CALM';
  if (shortLiqUsd5m >= 35000 && shortLiqUsd5m > longLiqUsd5m * 1.6) {
    cascadeState = 'SHORT_CASCADE_ACTIVE';
  } else if (longLiqUsd5m >= 35000 && longLiqUsd5m > shortLiqUsd5m * 1.6) {
    cascadeState = 'LONG_FLUSH_CASCADE';
  } else if (longLiqUsd15m >= 45000 && longLiqUsd5m < longLiqUsd15m * 0.25) {
    cascadeState = 'POST_FLUSH_ABSORBED';
  }

  return {
    shortLiqUsd5m: Math.round(shortLiqUsd5m),
    longLiqUsd5m: Math.round(longLiqUsd5m),
    shortLiqUsd15m: Math.round(shortLiqUsd15m),
    longLiqUsd15m: Math.round(longLiqUsd15m),
    netSqueezeUsd15m: Math.round(shortLiqUsd15m - longLiqUsd15m),
    cascadeState,
    recentEvents: events.slice(0, 12).map((e) => ({
      ts: e.ts,
      px: e.px,
      usd: e.usd,
      side: e.side,
      src: e.src
    }))
  };
}

/* =========================================================================
 * 7. SNAPSHOT CONSOLIDADO 24/7 POR MOEDA (BOOK 6-EX + POOLS 10x–50x + LIQS)
 * ========================================================================= */
async function getLiquiditySnapshot(symbol, refPrice, opts = {}) {
  const meta = parseSymbolMeta(symbol);
  const px = num(refPrice, 0);
  if (px <= 0) {
    return { ok: false, symbol: meta.symbol, reason: 'invalid_ref_price' };
  }

  const now = Date.now();
  const forceFresh = Boolean(opts.forceFresh);
  const cached = memoryCache.get(meta.symbol);
  if (!forceFresh && cached && (now - cached.ts) < CACHE_TTL_MS) {
    return cached;
  }

  const oiUsd = num(opts.oiUsd, 0);
  const contractSpec = await fetchExchangeMaxLeverageAndMmr(meta.symbol, oiUsd);

  const settled = await Promise.allSettled([
    fetchBinancePerpBook(meta, px),
    fetchBinanceVisionSpotBook(meta, px),
    fetchOkxUnifiedBook(meta, px),
    fetchBitgetFuturesBook(meta, px),
    fetchHyperliquidBook(meta, px),
    fetchBybitLinearBook(meta, px),
    fetchFundingRateResilient(meta),
    fetchExecutedLiquidationsMultiEx(meta, px, { oiUsd, trMin1: opts.trMin1 })
  ]);

  const books = [];
  for (let i = 0; i < 6; i++) {
    const r = settled[i];
    if (r.status === 'fulfilled' && r.value) books.push(r.value);
  }
  const fundingRate = settled[6].status === 'fulfilled' ? num(settled[6].value, 0) : 0;
  const executedLiquidations = settled[7].status === 'fulfilled' && settled[7].value
    ? settled[7].value
    : { shortLiqUsd5m: 0, longLiqUsd5m: 0, shortLiqUsd15m: 0, longLiqUsd15m: 0, netSqueezeUsd15m: 0, cascadeState: 'CALM', recentEvents: [] };

  const leveragePools = await buildSyntheticLiquidationPools(meta.symbol, px, {
    oiUsd,
    lsr: opts.lsr,
    lsrTrend: opts.lsrTrend,
    fundingRate,
    contractSpec,
    candles15m: opts.candles15m,
    forceFreshPools: Boolean(opts.forceFreshPools)
  });

  if (books.length === 0) {
    const emptySnap = {
      ok: false,
      version: VERSION,
      symbol: meta.symbol,
      refPrice: px,
      ts: now,
      sources: [],
      sourceCount: 0,
      fundingRate: Number(fundingRate.toFixed(6)),
      contractSpec,
      leveragePools,
      shortLiqPoolAbove: leveragePools.shortLiqPoolAbove,
      longLiqPoolBelow: leveragePools.longLiqPoolBelow,
      executedLiquidations,
      reason: 'no_orderbook_reachable'
    };
    memoryCache.set(meta.symbol, emptySnap);
    return emptySnap;
  }

  const askSide = buildClusteredWallsAndDepth(books, px, true);
  const bidSide = buildClusteredWallsAndDepth(books, px, false);
  const antiSpoofing = evaluateWallPersistenceAndSpoofing(meta.symbol, px, askSide, bidSide);

  const lsrTrend = num(opts.lsrTrend, 0);
  const oiTrend = num(opts.oiTrend, 0);
  const squeezeBoost = lsrTrend < -0.45 ? 0.35 : (lsrTrend > 0.45 ? -0.20 : 0);

  const distAbove = askSide.nearestWall ? Math.max(0.20, askSide.nearestWall.distPct) : 6.0;
  const distBelow = bidSide.nearestWall ? Math.max(0.20, bidSide.nearestWall.distPct) : 6.0;
  const rawFli = ((askSide.nearZoneUsd * (1 + squeezeBoost) + 1) / (bidSide.nearZoneUsd + 1)) * (distBelow / distAbove);
  const fliRatio = Number(clamp(rawFli, 0.05, 19.99).toFixed(2));

  const sumNear = askSide.nearZoneUsd + bidSide.nearZoneUsd;
  const imbalancePct = sumNear > 0
    ? Number((((bidSide.nearZoneUsd - askSide.nearZoneUsd) / sumNear) * 100).toFixed(1))
    : 0;

  // CORREÇÃO CRÍTICA v2.0.0: Diferencia BOLSÃO DE EXPLOSÃO (Air Pocket) de VÁCUO DE EXAUSTÃO!
  const thinAskBook = askSide.nearZoneUsd < (bidSide.nearZoneUsd * 0.44);
  const thinBidBook = bidSide.nearZoneUsd < (askSide.nearZoneUsd * 0.44);
  const hasShortFuelAbove = Boolean(leveragePools.shortLiqPoolAbove && leveragePools.totalShortFuelUsd >= 25000);
  const hasLongFuelBelow = Boolean(leveragePools.longLiqPoolBelow && leveragePools.totalLongFuelUsd >= 25000);

  const airPocketAbove = Boolean(thinAskBook && hasShortFuelAbove && oiTrend >= 0);
  const airPocketBelow = Boolean(thinBidBook && hasLongFuelBelow);
  const exhaustionVacuumAbove = Boolean(thinAskBook && !airPocketAbove && (!hasShortFuelAbove || oiTrend <= 0));
  const exhaustionVacuumBelow = Boolean(thinBidBook && !airPocketBelow && (!hasLongFuelBelow || oiTrend <= 0));

  const total1PctUsd = askSide.depth1PctUsd + bidSide.depth1PctUsd;
  const total2PctUsd = askSide.depth2PctUsd + bidSide.depth2PctUsd;
  const slippageRiskTag = total1PctUsd >= 120000 ? 'DEEP_LIQUID' : (total1PctUsd >= 25000 ? 'NORMAL' : 'THIN_SLIPPAGE_RISK');

  const snap = {
    ok: true,
    version: VERSION,
    symbol: meta.symbol,
    refPrice: px,
    ts: now,
    sources: books.map((b) => b.source),
    sourceCount: books.length,
    contractSpec,
    fundingRate: Number(fundingRate.toFixed(6)),
    askTotalUsd: askSide.totalUsd,
    bidTotalUsd: bidSide.totalUsd,
    askNearUsd: askSide.nearZoneUsd,
    bidNearUsd: bidSide.nearZoneUsd,
    executableDepth: {
      ask1PctUsd: askSide.depth1PctUsd,
      bid1PctUsd: bidSide.depth1PctUsd,
      ask2PctUsd: askSide.depth2PctUsd,
      bid2PctUsd: bidSide.depth2PctUsd,
      total1PctUsd,
      total2PctUsd,
      slippageSafe1kUsd: total1PctUsd >= 18000,
      slippageRiskTag
    },
    antiSpoofing,
    imbalancePct,
    fliRatio,
    nearestAskWall: askSide.nearestWall,
    nearestBidWall: bidSide.nearestWall,
    topAskWalls: askSide.walls,
    topBidWalls: bidSide.walls,
    leveragePools,
    shortLiqPoolAbove: leveragePools.shortLiqPoolAbove,
    longLiqPoolBelow: leveragePools.longLiqPoolBelow,
    executedLiquidations,
    pocketState: {
      airPocketAbove,
      airPocketBelow,
      exhaustionVacuumAbove,
      exhaustionVacuumBelow
    },
    vacuumAbove: exhaustionVacuumAbove,
    vacuumBelow: exhaustionVacuumBelow
  };

  memoryCache.set(meta.symbol, snap);
  return snap;
}

/* =========================================================================
 * 8. REGRAS TÁTICAS: CORREDOR >= 1.25R (C/ ANTI-SPOOF), FRONT-RUN & VÁCUO REAL
 * ========================================================================= */
function evaluateEntryCorridor(side, entryPrice, stopPrice, liqSnap, minNetRR = 1.25) {
  const dir = String(side || 'LONG').toUpperCase();
  const entry = num(entryPrice, 0);
  const stop = num(stopPrice, 0);
  if (entry <= 0 || stop <= 0) {
    return { allowed: true, reason: 'no_price_ref', corridorRR: null };
  }

  const riskPct = (Math.abs(entry - stop) / entry) * 100;
  const costPct = ROUNDTRIP_COST * 100; // 0,15%

  if (!liqSnap || !liqSnap.ok) {
    return { allowed: true, reason: 'liq_fallback_neutral', corridorRR: null };
  }

  // 1. Veto de Livro Deserto (evita entrar onde 0,15% estimado viraria > 1,2% de slippage!)
  if (liqSnap.executableDepth && liqSnap.executableDepth.total2PctUsd > 0 && liqSnap.executableDepth.total2PctUsd < 9000) {
    return {
      allowed: false,
      reason: `illiquid_book_slippage($${liqSnap.executableDepth.total2PctUsd}<9k)`,
      corridorRR: 0
    };
  }

  // 2. Veto absoluto de Funding extremo na direção da manada
  if (dir === 'LONG' && liqSnap.fundingRate >= FUNDING_TRAP_LIMIT) {
    return {
      allowed: false,
      reason: `funding_long_trap(${(liqSnap.fundingRate * 100).toFixed(3)}%)`,
      corridorRR: 0
    };
  }
  if (dir === 'SHORT' && liqSnap.fundingRate <= -FUNDING_TRAP_LIMIT) {
    return {
      allowed: false,
      reason: `funding_short_trap(${(liqSnap.fundingRate * 100).toFixed(3)}%)`,
      corridorRR: 0
    };
  }

  // 3. Ignora parede suspeita de Spoofing; avalia primeira barreira FIRME oposta
  const wallList = dir === 'LONG' ? (liqSnap.topAskWalls || []) : (liqSnap.topBidWalls || []);
  const blockingWall = wallList.find((w) => !w.isSpoofSuspect) || (dir === 'LONG' ? liqSnap.nearestAskWall : liqSnap.nearestBidWall);
  if (!blockingWall) {
    return { allowed: true, reason: 'open_sky_corridor', corridorRR: 9.9 };
  }

  const netRoomPct = Math.max(0, blockingWall.distPct - costPct);
  const effectiveRiskPct = Math.max(0.25, riskPct + costPct);
  const corridorRR = Number((netRoomPct / effectiveRiskPct).toFixed(2));

  const supportUsd = dir === 'LONG' ? liqSnap.bidNearUsd : liqSnap.askNearUsd;
  const magPool = dir === 'LONG' ? liqSnap.shortLiqPoolAbove : liqSnap.longLiqPoolBelow;
  const cascadePunchBoost = (magPool && magPool.usd > blockingWall.usd * 1.4) ? 1.35 : 1.0;
  const isDominantBarrier = Boolean(
    blockingWall.isFirm !== false &&
    blockingWall.usd > Math.max(45000, supportUsd * 0.58 * cascadePunchBoost)
  );

  if (corridorRR < minNetRR && isDominantBarrier) {
    return {
      allowed: false,
      reason: `firm_wall_blocks_corridor(${corridorRR}R < ${minNetRR}R @ $${blockingWall.price})`,
      corridorRR,
      wall: blockingWall
    };
  }

  return {
    allowed: true,
    reason: (dir === 'LONG' && liqSnap.pocketState?.airPocketAbove) ? 'air_pocket_squeeze_corridor' : 'corridor_ok',
    corridorRR,
    wall: blockingWall
  };
}

function resolveSmartPartialTarget(side, entryPrice, targetRoePct, leverage, liqSnap) {
  const dir = String(side || 'LONG').toUpperCase();
  const entry = num(entryPrice, 0);
  const lev = Math.max(1, num(leverage, 6));
  const costPct = ROUNDTRIP_COST * 100;
  const baseMovePct = (num(targetRoePct, 20) / lev) + costPct;

  const rawTargetPrice = dir === 'LONG'
    ? entry * (1 + baseMovePct / 100)
    : entry * (1 - baseMovePct / 100);

  if (!liqSnap || !liqSnap.ok || entry <= 0) {
    return {
      targetPrice: roundPx(rawTargetPrice),
      effectiveRoePct: num(targetRoePct, 20),
      frontRunApplied: false,
      wall: null
    };
  }

  const walls = (dir === 'LONG' ? (liqSnap.topAskWalls || []) : (liqSnap.topBidWalls || []))
    .filter((w) => !w.isSpoofSuspect);
  const minFrontRunMovePct = baseMovePct * 0.82;
  const maxFrontRunMovePct = baseMovePct * 1.03;
  const frontRunBufferPct = 0.15;

  let candidateWall = null;
  for (const w of walls) {
    const wallMovePct = Math.abs(((w.price - entry) / entry) * 100);
    if (wallMovePct >= minFrontRunMovePct && wallMovePct <= maxFrontRunMovePct) {
      if (!candidateWall || w.usd > candidateWall.usd) {
        candidateWall = { ...w, wallMovePct };
      }
    }
  }

  if (!candidateWall) {
    return {
      targetPrice: roundPx(rawTargetPrice),
      effectiveRoePct: num(targetRoePct, 20),
      frontRunApplied: false,
      wall: null
    };
  }

  const adjPrice = dir === 'LONG'
    ? candidateWall.price * (1 - frontRunBufferPct / 100)
    : candidateWall.price * (1 + frontRunBufferPct / 100);
  const adjMovePct = Math.abs(((adjPrice - entry) / entry) * 100);
  const effectiveRoePct = Number(Math.max(5, (adjMovePct - costPct) * lev).toFixed(1));

  return {
    targetPrice: roundPx(adjPrice),
    effectiveRoePct,
    frontRunApplied: true,
    wall: candidateWall
  };
}

function detectLiquidityVacuum(side, liqSnap, coinTelemetry = {}) {
  const dir = String(side || 'LONG').toUpperCase();
  if (!liqSnap || !liqSnap.ok) {
    return { isVacuum: false, isAirPocket: false, score: 0, signals: [] };
  }

  if (dir === 'LONG' && liqSnap.pocketState?.airPocketAbove && liqSnap.executedLiquidations?.cascadeState === 'SHORT_CASCADE_ACTIVE') {
    return { isVacuum: false, isAirPocket: true, score: 0, fliRatio: liqSnap.fliRatio, signals: ['AIR_POCKET_SQUEEZE_ALIVE'] };
  }
  if (dir === 'SHORT' && liqSnap.pocketState?.airPocketBelow && liqSnap.executedLiquidations?.cascadeState === 'LONG_FLUSH_CASCADE') {
    return { isVacuum: false, isAirPocket: true, score: 0, fliRatio: liqSnap.fliRatio, signals: ['AIR_POCKET_FLUSH_ALIVE'] };
  }

  const rsi5 = num(coinTelemetry['rsi:5m'] ?? coinTelemetry.rsi, 50);
  const oi5 = num(coinTelemetry['oi_trend:5m'] ?? coinTelemetry.oi_trend, 0.5);
  const lsr5 = num(coinTelemetry['lsr_trend:5m'] ?? coinTelemetry.lsr_trend, 0);
  const signals = [];

  if (dir === 'LONG') {
    if (liqSnap.vacuumAbove) signals.push('PISCINA_ACIMA_ESGOTADA');
    if (oi5 <= 0) signals.push('OI_PAROU');
    if (lsr5 > 0.45 && rsi5 >= 74) signals.push('VAREJO_EUFORICO_TOPO');
    if (liqSnap.fundingRate >= FUNDING_TRAP_LIMIT) signals.push('FUNDING_EXTREMO');
    if (liqSnap.antiSpoofing?.spoofingWarning && liqSnap.antiSpoofing.spoofingSide === 'BID') signals.push('SPOOFING_SUPORTE_FALSO');
  } else {
    if (liqSnap.vacuumBelow) signals.push('PISCINA_ABAIXO_ESGOTADA');
    if (oi5 <= 0) signals.push('OI_PAROU');
    if (lsr5 < -0.45 && rsi5 <= 26) signals.push('VAREJO_PANICO_FUNDO');
    if (liqSnap.fundingRate <= -FUNDING_TRAP_LIMIT) signals.push('FUNDING_NEG_EXTREMO');
    if (liqSnap.antiSpoofing?.spoofingWarning && liqSnap.antiSpoofing.spoofingSide === 'ASK') signals.push('SPOOFING_RESIST_FALSA');
  }

  const hasExhaustedPool = signals[0] === 'PISCINA_ACIMA_ESGOTADA' || signals[0] === 'PISCINA_ABAIXO_ESGOTADA';
  const isVacuum = (hasExhaustedPool && signals.length >= 2) || signals.length >= 3;

  return {
    isVacuum,
    isAirPocket: false,
    score: signals.length,
    fliRatio: liqSnap.fliRatio,
    signals
  };
}

/* =========================================================================
 * 9. DAEMON 24/7: SINCRONIZA /encryptos_v5/liquidity_24x7 + IPC LOCAL 0ms
 * ========================================================================= */
function buildFbUrl(nodePath) {
  const clean = String(nodePath || '').replace(/^\/+/, '');
  const auth = FIREBASE_SECRET ? `?auth=${encodeURIComponent(FIREBASE_SECRET)}` : '';
  return `${FIREBASE_DB_URL}/${clean}.json${auth}`;
}

async function fbGet(nodePath) {
  return fetchJsonSafe(buildFbUrl(nodePath), { method: 'GET' }, 6500);
}

async function fbPut(nodePath, payload) {
  return fetchJsonSafe(
    buildFbUrl(nodePath),
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    },
    8000, ACK_ONLY
  );
}

function readLocalStandardizedIfFresh() {
  try {
    if (!LOCAL_IPC_SNAPSHOT_PATH || !fs.existsSync(LOCAL_IPC_SNAPSHOT_PATH)) return null;
    const st = fs.statSync(LOCAL_IPC_SNAPSHOT_PATH);
    if (Date.now() - st.mtimeMs > 30000) return null;
    return JSON.parse(fs.readFileSync(LOCAL_IPC_SNAPSHOT_PATH, 'utf8'));
  } catch (_) {
    return null;
  }
}

function unpackCoinsMap(std) {
  const out = {};
  if (!std || typeof std !== 'object') return out;
  const direct = std.coins || std.data || {};
  for (const [k, v] of Object.entries(direct)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) out[String(k).toUpperCase()] = v;
  }
  const mat = std.matrix;
  if (mat && Array.isArray(mat.cols) && mat.rows && typeof mat.rows === 'object') {
    const idx = {};
    mat.cols.forEach((c, i) => { idx[c] = i; });
    for (const [rawSym, row] of Object.entries(mat.rows)) {
      if (!Array.isArray(row)) continue;
      const sym = String(rawSym).toUpperCase().endsWith('USDT') ? String(rawSym).toUpperCase() : `${String(rawSym).toUpperCase()}USDT`;
      const p = num(row[idx.p], 0);
      if (p <= 0) continue;
      out[sym] = Object.assign({}, out[sym] || {}, {
        price: p,
        'oi:5m': num(row[idx.oi5], 0),
        'oi_trend:5m': num(row[idx.oiTr5], 0),
        'oi_trend:4h': num(row[idx.oiTr4h], 0),
        'lsr:5m': num(row[idx.lsr5], 1.30),
        'lsr_trend:5m': num(row[idx.lsrTr5], 0),
        'trades_second:1m': num(row[idx.tps1], 0)
      });
    }
  }
  return out;
}

async function syncHotCoinsLiquidityOnce() {
  const localStd = readLocalStandardizedIfFresh();
  const [std, watching, top3, radar] = await Promise.all([
    localStd ? Promise.resolve(localStd) : fbGet('encryptos_v5/standardized_latest'),
    fbGet('encryptos_v5/telegram_cloud_state/watching'),
    fbGet('encryptos_v5/ml_top3_tracker'),
    fbGet('encryptos_v5/desk_live_radar')
  ]);

  const coinsMap = unpackCoinsMap(std);
  const prioritySymbols = new Set(['BTCUSDT']);

  if (watching && typeof watching === 'object') {
    for (const sym of Object.keys(watching)) prioritySymbols.add(String(sym).toUpperCase());
  }
  const activeTop3 = Array.isArray(top3?.top3Now)
    ? top3.top3Now
    : (Array.isArray(top3?.active) ? top3.active : Object.values(top3?.active || {}));
  for (const item of activeTop3) {
    const s = item?.symbol || item?.s;
    if (s) prioritySymbols.add(String(s).toUpperCase());
  }
  if (Array.isArray(radar?.scannedQueue)) {
    for (const r of radar.scannedQueue.slice(0, 8)) {
      if (r?.symbol) prioritySymbols.add(String(r.symbol).toUpperCase());
    }
  }

  // Inclui líderes tanto de Short Squeeze (OI↑ + LSR baixo) quanto de Long Trap (LSR >= 1.80 + OI caindo)!
  const ranked = Object.entries(coinsMap)
    .filter(([sym, c]) => sym.endsWith('USDT') && num(c?.price, 0) > 0)
    .map(([sym, c]) => {
      const oi5 = num(c['oi_trend:5m'], 0);
      const lsr = num(c['lsr:5m'], 1.3);
      const trapHeat = Math.abs(oi5) + (lsr <= 0.95 ? 18 : (lsr >= 1.85 ? 16 : 0));
      return { sym, trapHeat };
    })
    .sort((a, b) => b.trapHeat - a.trapHeat);

  for (const item of ranked) {
    if (prioritySymbols.size >= MAX_SYNC_COINS) break;
    prioritySymbols.add(item.sym);
  }

  const symList = Array.from(prioritySymbols);
  const pack = {};

  for (let off = 0; off < symList.length; off += 4) {
    const chunk = symList.slice(off, off + 4);
    const snaps = await Promise.all(
      chunk.map(async (sym) => {
        const c = coinsMap[sym] || watching?.[sym] || {};
        const px = num(c?.price ?? c?.lastPrice ?? c?.entry, 0);
        if (px <= 0) return null;
        return getLiquiditySnapshot(sym, px, {
          oiUsd: num(c?.['oi:5m'], 0),
          oiTrend: num(c?.['oi_trend:5m'], 0),
          lsr: num(c?.['lsr:5m'], 1.25),
          lsrTrend: num(c?.['lsr_trend:5m'] ?? c?.lsr_trend, 0),
          trMin1: num(c?.['trades_minute:1m'], num(c?.['trades_second:1m'], 0) * 60),
          forceFresh: true
        });
      })
    );
    for (const snap of snaps) {
      if (snap && (snap.ok || snap.shortLiqPoolAbove || snap.longLiqPoolBelow)) {
        pack[snap.symbol] = snap;
      }
    }
  }

  const payload = {
    version: VERSION,
    updatedAt: Date.now(),
    count: Object.keys(pack).length,
    coins: pack
  };

  try {
    if (LOCAL_IPC_LIQ_OUTPUT_PATH) {
      fs.writeFileSync(LOCAL_IPC_LIQ_OUTPUT_PATH, JSON.stringify(payload), 'utf8');
    }
  } catch (_) {}

  await fbPut('encryptos_v5/liquidity_24x7', payload);
  return Object.keys(pack).length;
}

async function runStandaloneLiquidityDaemon() {
  const onceMode = process.argv.includes('--once');
  const startedAt = Date.now();
  const maxMs = MAX_RUN_MINUTES * 60 * 1000;
  console.log(`[LIQ-24x7:START] v${VERSION} Coletor 6-Ex + Piscinas 10x-50x + Liquidações ativo (ciclo=${POLL_SEC}s, turno=${MAX_RUN_MINUTES}m)`);

  while ((Date.now() - startedAt) < maxMs) {
    try {
      const count = await syncHotCoinsLiquidityOnce();
      console.log(`[LIQ-24x7:SYNC] ${count} moedas sincronizadas (Book 6-Ex + Pools Virgens + Anti-Spoofing)`);
      if (onceMode) break;
    } catch (err) {
      console.error('[LIQ-24x7:ERR]', err?.message || err);
      if (onceMode) throw err;
    }
    await new Promise((r) => setTimeout(r, POLL_SEC * 1000));
  }
  console.log('[LIQ-24x7:END] Turno encerrado com segurança.');
}

if (require.main === module) {
  runStandaloneLiquidityDaemon().catch((err) => {
    console.error('[LIQ-24x7:FATAL]', err?.stack || err?.message || err);
    process.exit(1);
  });
}

module.exports = {
  VERSION,
  getLiquiditySnapshot,
  buildSyntheticLiquidationPools,
  fetchExecutedLiquidationsMultiEx,
  fetchExchangeMaxLeverageAndMmr,
  evaluateEntryCorridor,
  resolveSmartPartialTarget,
  detectLiquidityVacuum,
  syncHotCoinsLiquidityOnce,
  runStandaloneLiquidityDaemon
};
