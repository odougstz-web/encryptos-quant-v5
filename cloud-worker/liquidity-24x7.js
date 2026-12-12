/**
 * ENCRYPTOS QUANT v5 — MOTOR DE LIQUIDEZ & ORDER BOOK 24/7 NA NUVEM
 * Arquivo: cloud-worker/liquidity-24x7.js (v1.0.0)
 * Node.js 20 Puro (Zero Dependências Externas) • Imune a HTTP 451 nos EUA
 *
 * Funções:
 * 1. Consolida Order Book L2 real em USD (Binance Perp + Vision Spot, Bybit, Bitget, OKX e Hyperliquid)
 * 2. Busca Funding Rate real com fallback triplo (Binance -> Bybit -> Bitget)
 * 3. Calcula Corredor Livre >= 1.25R pós-custos (0.15%) antes de grandes paredes opostas
 * 4. Faz Front-Run inteligente de paredões antes das parciais (+75% ROE e +150% ROE)
 * 5. Calcula Bússola de Favorabilidade (F_liq) e Vácuo de Liquidez para proteger os 50% finais
 */
'use strict';

const FIREBASE_DB_URL = String(
  process.env.FIREBASE_DB_URL || 'https://encryptos-cloud-default-rtdb.firebaseio.com'
).trim().replace(/\/+$/, '');
const FIREBASE_SECRET = String(process.env.FIREBASE_SECRET || '').trim();

const ROUNDTRIP_COST = 0.0015; // 0.10% Taker ida/volta + 0.05% slippage
const CACHE_TTL_MS = Math.max(8000, Number(process.env.LIQ_CACHE_TTL_MS || 15000));
const POLL_SEC = Math.max(15, Number(process.env.LIQ_POLL_SEC || 25));
const MAX_RUN_MINUTES = Math.max(5, Number(process.env.MAX_RUN_MINUTES || 236));

const BIN_STEP_PCT = 0.25;      // Agrupamento granular de paredes a cada 0.25%
const MAX_SCAN_DIST_PCT = 25.0; // Raio útil p/ parciais de +75% ROE (7.5%) e +150% ROE (15%)
const FUNDING_TRAP_LIMIT = 0.00045; // +0.045% veto de topo / -0.045% veto de fundo

const memoryCache = new Map();

function num(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

async function fetchJsonSafe(url, options = {}, timeoutMs = 4200) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...options,
      signal: ctrl.signal,
      headers: {
        'Accept': 'application/json',
        'User-Agent': 'EncryptosQuantCloud/5.0',
        ...(options.headers || {})
      }
    });
    if (!res.ok) return null;
    return await res.json();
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

/**
 * Alinha preços de corretoras onde o ativo não usa prefixo 1000/1000000
 * e converte cada nível [rawPrice, rawCoinQty] em { price, usd } exato.
 */
function normalizeBookSide(rawLevels, refPrice, isAsk) {
  if (!Array.isArray(rawLevels) || rawLevels.length === 0) return [];
  const parsed = [];
  for (let i = 0; i < rawLevels.length; i++) {
    const row = rawLevels[i];
    const p = num(Array.isArray(row) ? row[0] : row?.px, 0);
    const q = num(Array.isArray(row) ? row[1] : row?.sz, 0);
    if (p > 0 && q > 0) {
      parsed.push({ rawPx: p, usd: p * q });
    }
  }
  if (parsed.length === 0) return [];

  let scale = 1;
  if (refPrice > 0) {
    const samplePx = parsed[0].rawPx;
    const ratio = refPrice / samplePx;
    if (ratio >= 0.68 && ratio <= 1.45) {
      scale = 1;
    } else if (ratio >= 680 && ratio <= 1450) {
      scale = 1000;
    } else if (ratio >= 680000 && ratio <= 1450000) {
      scale = 1000000;
    } else if (ratio >= 0.00068 && ratio <= 0.00145) {
      scale = 0.001;
    } else if (ratio >= 0.00000068 && ratio <= 0.00000145) {
      scale = 0.000001;
    } else {
      // Fonte com par diferente ou cotação desalinhada: descarta com segurança
      return [];
    }
  }

  const out = [];
  for (let i = 0; i < parsed.length; i++) {
    const alignedPx = parsed[i].rawPx * scale;
    if (refPrice > 0) {
      const distPct = Math.abs((alignedPx - refPrice) / refPrice) * 100;
      if (distPct > MAX_SCAN_DIST_PCT) continue;
      if (isAsk && alignedPx < refPrice * 0.999) continue;
      if (!isAsk && alignedPx > refPrice * 1.001) continue;
    }
    out.push({ price: alignedPx, usd: parsed[i].usd });
  }
  return out;
}

/* =========================================================================
 * COLETORES INDIVIDUAIS POR CORRETORA (TODOS EM USD REAL)
 * ========================================================================= */

async function fetchBinancePerpBook(meta, refPrice) {
  const url = `https://fapi.binance.com/fapi/v1/depth?symbol=${encodeURIComponent(meta.symbol)}&limit=500`;
  const data = await fetchJsonSafe(url);
  if (!data || !Array.isArray(data.bids) || !Array.isArray(data.asks)) return null;
  const bids = normalizeBookSide(data.bids, refPrice, false);
  const asks = normalizeBookSide(data.asks, refPrice, true);
  if (!bids.length && !asks.length) return null;
  return { source: 'BINANCE_PERP', bids, asks };
}

async function fetchBinanceVisionSpotBook(meta, refPrice) {
  const spotSym = `${meta.rawBase}USDT`;
  const url = `https://data-api.binance.vision/api/v3/depth?symbol=${encodeURIComponent(spotSym)}&limit=500`;
  const data = await fetchJsonSafe(url);
  if (!data || !Array.isArray(data.bids) || !Array.isArray(data.asks)) return null;
  const bids = normalizeBookSide(data.bids, refPrice, false);
  const asks = normalizeBookSide(data.asks, refPrice, true);
  if (!bids.length && !asks.length) return null;
  return { source: 'BINANCE_SPOT', bids, asks };
}

async function fetchBybitLinearBook(meta, refPrice) {
  const candidates = [meta.symbol];
  if (meta.rawBase !== meta.baseWithPrefix) candidates.push(`${meta.rawBase}USDT`);
  for (const sym of candidates) {
    const url = `https://api.bybit.com/v5/market/orderbook?category=linear&symbol=${encodeURIComponent(sym)}&limit=200`;
    const data = await fetchJsonSafe(url);
    const res = data?.result;
    if (res && Array.isArray(res.b) && Array.isArray(res.a)) {
      const bids = normalizeBookSide(res.b, refPrice, false);
      const asks = normalizeBookSide(res.a, refPrice, true);
      if (bids.length || asks.length) return { source: 'BYBIT_PERP', bids, asks };
    }
  }
  return null;
}

async function fetchBitgetFuturesBook(meta, refPrice) {
  const candidates = [meta.symbol];
  if (meta.rawBase !== meta.baseWithPrefix) candidates.push(`${meta.rawBase}USDT`);
  for (const sym of candidates) {
    const url = `https://api.bitget.com/api/v2/mix/market/merge-depth?productType=USDT-FUTURES&symbol=${encodeURIComponent(sym)}&limit=100`;
    const data = await fetchJsonSafe(url);
    const res = data?.data;
    if (res && Array.isArray(res.bids) && Array.isArray(res.asks)) {
      const bids = normalizeBookSide(res.bids, refPrice, false);
      const asks = normalizeBookSide(res.asks, refPrice, true);
      if (bids.length || asks.length) return { source: 'BITGET_PERP', bids, asks };
    }
  }
  return null;
}

async function fetchOkxSpotBook(meta, refPrice) {
  const instId = `${meta.rawBase}-USDT`;
  const url = `https://www.okx.com/api/v5/market/books?instId=${encodeURIComponent(instId)}&sz=200`;
  const data = await fetchJsonSafe(url);
  const row = Array.isArray(data?.data) ? data.data[0] : null;
  if (!row || !Array.isArray(row.bids) || !Array.isArray(row.asks)) return null;
  const bids = normalizeBookSide(row.bids, refPrice, false);
  const asks = normalizeBookSide(row.asks, refPrice, true);
  if (!bids.length && !asks.length) return null;
  return { source: 'OKX_BOOK', bids, asks };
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
  // 1. Binance FAPI
  const bData = await fetchJsonSafe(
    `https://fapi.binance.com/fapi/v1/premiumIndex?symbol=${encodeURIComponent(meta.symbol)}`,
    {},
    2800
  );
  if (bData && bData.lastFundingRate !== undefined) {
    return num(bData.lastFundingRate, 0);
  }

  // 2. Bybit V5 Tickers
  const byData = await fetchJsonSafe(
    `https://api.bybit.com/v5/market/tickers?category=linear&symbol=${encodeURIComponent(meta.symbol)}`,
    {},
    2800
  );
  const byRow = byData?.result?.list?.[0];
  if (byRow && byRow.fundingRate !== undefined && byRow.fundingRate !== '') {
    return num(byRow.fundingRate, 0);
  }

  // 3. Bitget V2 Funding
  const bgData = await fetchJsonSafe(
    `https://api.bitget.com/api/v2/mix/market/current-fund-rate?symbol=${encodeURIComponent(meta.symbol)}&productType=usdt-futures`,
    {},
    2800
  );
  const bgRow = Array.isArray(bgData?.data) ? bgData.data[0] : null;
  if (bgRow && bgRow.fundingRate !== undefined) {
    return num(bgRow.fundingRate, 0);
  }

  return 0;
}

/* =========================================================================
 * CLUSTERIZAÇÃO DE PAREDES INSTITUCIONAIS & BÚSSOLA DE LIQUIDEZ (F_liq)
 * ========================================================================= */

function buildClusteredWalls(books, refPrice, isAsk) {
  const buckets = new Map();
  let totalUsd = 0;
  let nearZoneUsd = 0; // Liquidez dentro de 6% p/ medir pressão e vácuo imediato

  for (const bk of books) {
    const list = isAsk ? bk.asks : bk.bids;
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      const pctFromRef = ((item.price - refPrice) / refPrice) * 100;
      const absDist = Math.abs(pctFromRef);
      if (absDist < 0.08 || absDist > MAX_SCAN_DIST_PCT) continue;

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
      price: Number(avgPx.toPrecision(8)),
      distPct: Number(distPct.toFixed(2)),
      usd: Math.round(b.usd),
      exchanges: Array.from(b.sources)
    });
  }

  if (arr.length === 0) {
    return { totalUsd: 0, nearZoneUsd: 0, walls: [], nearestWall: null };
  }

  const sortedByUsd = [...arr].sort((a, b) => a.usd - b.usd);
  const medianUsd = sortedByUsd[Math.floor(sortedByUsd.length * 0.5)].usd || 1;
  const heavyThreshold = Math.max(15000, medianUsd * 2.6);

  const heavyWalls = arr
    .filter((w) => w.usd >= heavyThreshold || (w.exchanges.length >= 2 && w.usd >= medianUsd * 2.1))
    .sort((a, b) => a.distPct - b.distPct);

  const topWalls = [...heavyWalls]
    .sort((a, b) => b.usd - a.usd)
    .slice(0, 5)
    .sort((a, b) => a.distPct - b.distPct);

  return {
    totalUsd: Math.round(totalUsd),
    nearZoneUsd: Math.round(nearZoneUsd),
    medianBinUsd: Math.round(medianUsd),
    heavyThresholdUsd: Math.round(heavyThreshold),
    walls: topWalls,
    nearestWall: heavyWalls.length > 0 ? heavyWalls[0] : null
  };
}

/**
 * Busca e consolida a liquidez 24/7 de um ativo (com cache TTL de 15s).
 */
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

  const settled = await Promise.allSettled([
    fetchBinancePerpBook(meta, px),
    fetchBinanceVisionSpotBook(meta, px),
    fetchBybitLinearBook(meta, px),
    fetchBitgetFuturesBook(meta, px),
    fetchOkxSpotBook(meta, px),
    fetchHyperliquidBook(meta, px),
    fetchFundingRateResilient(meta)
  ]);

  const books = [];
  for (let i = 0; i < 6; i++) {
    const r = settled[i];
    if (r.status === 'fulfilled' && r.value) {
      books.push(r.value);
    }
  }
  const fundingRate = settled[6].status === 'fulfilled' ? num(settled[6].value, 0) : 0;

  if (books.length === 0) {
    const emptySnap = {
      ok: false,
      symbol: meta.symbol,
      refPrice: px,
      ts: now,
      sources: [],
      sourceCount: 0,
      fundingRate,
      reason: 'no_orderbook_reachable'
    };
    memoryCache.set(meta.symbol, emptySnap);
    return emptySnap;
  }

  const askSide = buildClusteredWalls(books, px, true);
  const bidSide = buildClusteredWalls(books, px, false);

  const lsrTrend = num(opts.lsrTrend, 0);
  const squeezeBoost = lsrTrend < -0.45 ? 0.35 : (lsrTrend > 0.45 ? -0.20 : 0);

  const distAbove = askSide.nearestWall ? Math.max(0.20, askSide.nearestWall.distPct) : 6.0;
  const distBelow = bidSide.nearestWall ? Math.max(0.20, bidSide.nearestWall.distPct) : 6.0;

  const rawFli = ((askSide.nearZoneUsd * (1 + squeezeBoost) + 1) / (bidSide.nearZoneUsd + 1)) *
    (distBelow / distAbove);
  const fliRatio = Number(clamp(rawFli, 0.05, 19.99).toFixed(2));

  const sumNear = askSide.nearZoneUsd + bidSide.nearZoneUsd;
  const imbalancePct = sumNear > 0
    ? Number((((bidSide.nearZoneUsd - askSide.nearZoneUsd) / sumNear) * 100).toFixed(1))
    : 0;

  const snap = {
    ok: true,
    symbol: meta.symbol,
    refPrice: px,
    ts: now,
    sources: books.map((b) => b.source),
    sourceCount: books.length,
    fundingRate: Number(fundingRate.toFixed(6)),
    askTotalUsd: askSide.totalUsd,
    bidTotalUsd: bidSide.totalUsd,
    askNearUsd: askSide.nearZoneUsd,
    bidNearUsd: bidSide.nearZoneUsd,
    imbalancePct,
    fliRatio,
    nearestAskWall: askSide.nearestWall,
    nearestBidWall: bidSide.nearestWall,
    topAskWalls: askSide.walls,
    topBidWalls: bidSide.walls,
    vacuumAbove: askSide.nearZoneUsd < (bidSide.nearZoneUsd * 0.42),
    vacuumBelow: bidSide.nearZoneUsd < (askSide.nearZoneUsd * 0.42)
  };

  memoryCache.set(meta.symbol, snap);
  return snap;
}

/* =========================================================================
 * REGRAS TÁTICAS P/ ENTRADA (1.25R), FRONT-RUN DE PARCIAL E VÁCUO DE TOPO
 * ========================================================================= */

/**
 * Valida se há Corredor Livre >= 1.25R líquido pós-custos (0.15%) e Funding seguro.
 */
function evaluateEntryCorridor(side, entryPrice, stopPrice, liqSnap, minNetRR = 1.25) {
  const dir = String(side || 'LONG').toUpperCase();
  const entry = num(entryPrice, 0);
  const stop = num(stopPrice, 0);
  if (entry <= 0 || stop <= 0) {
    return { allowed: true, reason: 'no_price_ref', corridorRR: null };
  }

  const riskPct = (Math.abs(entry - stop) / entry) * 100;
  const costPct = ROUNDTRIP_COST * 100; // 0.15%

  if (!liqSnap || !liqSnap.ok) {
    return { allowed: true, reason: 'liq_fallback_neutral', corridorRR: null };
  }

  // 1. Veto absoluto de Funding extremo (Anti-Trap)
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

  // 2. Checagem de parede institucional bloqueando o corredor < 1.25R
  const blockingWall = dir === 'LONG' ? liqSnap.nearestAskWall : liqSnap.nearestBidWall;
  if (!blockingWall) {
    return { allowed: true, reason: 'open_sky_corridor', corridorRR: 9.9 };
  }

  const netRoomPct = Math.max(0, blockingWall.distPct - costPct);
  const effectiveRiskPct = Math.max(0.25, riskPct + costPct);
  const corridorRR = Number((netRoomPct / effectiveRiskPct).toFixed(2));

  // Só bloqueia se a parede for dominante frente ao suporte oposto e estiver < minNetRR
  const supportUsd = dir === 'LONG' ? liqSnap.bidNearUsd : liqSnap.askNearUsd;
  const isDominantBarrier = blockingWall.usd > Math.max(45000, supportUsd * 0.55);

  if (corridorRR < minNetRR && isDominantBarrier) {
    return {
      allowed: false,
      reason: `wall_blocks_corridor(${corridorRR}R < ${minNetRR}R @ $${blockingWall.price})`,
      corridorRR,
      wall: blockingWall
    };
  }

  return { allowed: true, reason: 'corridor_ok', corridorRR, wall: blockingWall };
}

/**
 * Calcula o preço da parcial (+75% ROE ou +150% ROE) aplicando Front-Run
 * caso exista um paredão institucional entre 82% e 101% da distância do alvo.
 */
function resolveSmartPartialTarget(side, entryPrice, targetRoePct, leverage, liqSnap) {
  const dir = String(side || 'LONG').toUpperCase();
  const entry = num(entryPrice, 0);
  const lev = Math.max(1, num(leverage, 10));
  const costPct = ROUNDTRIP_COST * 100;
  const baseMovePct = (num(targetRoePct, 75) / lev) + costPct;

  const rawTargetPrice = dir === 'LONG'
    ? entry * (1 + baseMovePct / 100)
    : entry * (1 - baseMovePct / 100);

  if (!liqSnap || !liqSnap.ok || entry <= 0) {
    return {
      targetPrice: rawTargetPrice,
      effectiveRoePct: num(targetRoePct, 75),
      frontRunApplied: false,
      wall: null
    };
  }

  const walls = dir === 'LONG' ? (liqSnap.topAskWalls || []) : (liqSnap.topBidWalls || []);
  const minFrontRunMovePct = baseMovePct * 0.82; // Ex: p/ +75% ROE (7.65%), olha paredes a partir de +6.27%
  const maxFrontRunMovePct = baseMovePct * 1.01;
  const frontRunBufferPct = 0.15; // Antecipa 0.15% antes do paredão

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
      targetPrice: rawTargetPrice,
      effectiveRoePct: num(targetRoePct, 75),
      frontRunApplied: false,
      wall: null
    };
  }

  const adjPrice = dir === 'LONG'
    ? candidateWall.price * (1 - frontRunBufferPct / 100)
    : candidateWall.price * (1 + frontRunBufferPct / 100);

  const adjMovePct = Math.abs(((adjPrice - entry) / entry) * 100);
  const effectiveRoePct = Number(Math.max(10, (adjMovePct - costPct) * lev).toFixed(1));

  return {
    targetPrice: Number(adjPrice.toPrecision(8)),
    effectiveRoePct,
    frontRunApplied: true,
    wall: candidateWall
  };
}

/**
 * Detecta Vácuo de Liquidez no topo/fundo para proteger os 50% finais da Mega-Onda.
 */
function detectLiquidityVacuum(side, liqSnap, coinTelemetry = {}) {
  const dir = String(side || 'LONG').toUpperCase();
  if (!liqSnap || !liqSnap.ok) {
    return { isVacuum: false, score: 0, signals: [] };
  }

  const rsi5 = num(coinTelemetry['rsi:5m'] ?? coinTelemetry.rsi, 50);
  const oi5 = num(coinTelemetry['oi_trend:5m'] ?? coinTelemetry.oi_trend, 1);
  const lsr5 = num(coinTelemetry['lsr_trend:5m'] ?? coinTelemetry.lsr_trend, 0);

  const signals = [];

  if (dir === 'LONG') {
    if (liqSnap.vacuumAbove || liqSnap.fliRatio < 0.72) signals.push('VACUO_BOOK_ACIMA');
    if (oi5 <= 0) signals.push('OI_PAROU');
    if (lsr5 > 0.45 && rsi5 >= 74) signals.push('VAREJO_EUFORICO_TOPO');
    if (liqSnap.fundingRate >= FUNDING_TRAP_LIMIT) signals.push('FUNDING_EXTREMO');
  } else {
    if (liqSnap.vacuumBelow || liqSnap.fliRatio > 1.38) signals.push('VACUO_BOOK_ABAIXO');
    if (oi5 <= 0) signals.push('OI_PAROU');
    if (lsr5 < -0.45 && rsi5 <= 26) signals.push('VAREJO_PANICO_FUNDO');
    if (liqSnap.fundingRate <= -FUNDING_TRAP_LIMIT) signals.push('FUNDING_NEG_EXTREMO');
  }

  const hasBookVacuum = signals[0] === 'VACUO_BOOK_ACIMA' || signals[0] === 'VACUO_BOOK_ABAIXO';
  const isVacuum = (hasBookVacuum && signals.length >= 2) || signals.length >= 3;

  return {
    isVacuum,
    score: signals.length,
    fliRatio: liqSnap.fliRatio,
    signals
  };
}

/* =========================================================================
 * DAEMON OPCIONAL 24/7 P/ SINCRONIZAR /encryptos_v5/liquidity_24x7 NO FIREBASE
 * ========================================================================= */

function buildFbUrl(nodePath) {
  const clean = String(nodePath || '').replace(/^\/+/, '');
  const auth = FIREBASE_SECRET ? `?auth=${encodeURIComponent(FIREBASE_SECRET)}` : '';
  return `${FIREBASE_DB_URL}/${clean}.json${auth}`;
}

async function fbGet(nodePath) {
  return fetchJsonSafe(buildFbUrl(nodePath), { method: 'GET' }, 6000);
}

async function fbPut(nodePath, payload) {
  return fetchJsonSafe(
    buildFbUrl(nodePath),
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    },
    7000
  );
}

async function syncHotCoinsLiquidityOnce() {
  const [std, watching, top3] = await Promise.all([
    fbGet('encryptos_v5/standardized_latest'),
    fbGet('encryptos_v5/telegram_cloud_state/watching'),
    fbGet('encryptos_v5/ml_top3_tracker')
  ]);

  const coinsMap = std?.coins && typeof std.coins === 'object' ? std.coins : {};
  const prioritySymbols = new Set(['BTCUSDT']);

  if (watching && typeof watching === 'object') {
    for (const sym of Object.keys(watching)) prioritySymbols.add(sym);
  }
  const activeTop3 = Array.isArray(top3?.active) ? top3.active : [];
  for (const item of activeTop3) {
    if (item?.symbol) prioritySymbols.add(String(item.symbol).toUpperCase());
  }

  const ranked = Object.entries(coinsMap)
    .filter(([sym, c]) => sym.endsWith('USDT') && num(c?.price, 0) > 0)
    .sort((a, b) => num(b[1]?.['oi_trend:5m'], 0) - num(a[1]?.['oi_trend:5m'], 0));

  for (const [sym] of ranked) {
    if (prioritySymbols.size >= 12) break;
    prioritySymbols.add(sym);
  }

  const pack = {};
  for (const sym of prioritySymbols) {
    const c = coinsMap[sym] || watching?.[sym];
    const px = num(c?.price ?? c?.entry, 0);
    if (px <= 0) continue;
    const snap = await getLiquiditySnapshot(sym, px, {
      lsrTrend: num(c?.['lsr_trend:5m'] ?? c?.lsr_trend, 0),
      forceFresh: true
    });
    if (snap && snap.ok) {
      pack[sym] = snap;
    }
  }

  await fbPut('encryptos_v5/liquidity_24x7', {
    updatedAt: Date.now(),
    count: Object.keys(pack).length,
    coins: pack
  });

  return Object.keys(pack).length;
}

async function runStandaloneLiquidityDaemon() {
  const startedAt = Date.now();
  const maxMs = MAX_RUN_MINUTES * 60 * 1000;
  console.log(`[LIQ-24x7:START] Coletor Multi-Ex 24/7 ativo (ciclo=${POLL_SEC}s, turno=${MAX_RUN_MINUTES}m)`);

  while ((Date.now() - startedAt) < maxMs) {
    try {
      const count = await syncHotCoinsLiquidityOnce();
      console.log(`[LIQ-24x7:SYNC] ${count} moedas sincronizadas em /encryptos_v5/liquidity_24x7`);
    } catch (err) {
      console.error('[LIQ-24x7:ERR]', err?.message || err);
    }
    await new Promise((r) => setTimeout(r, POLL_SEC * 1000));
  }
  console.log('[LIQ-24x7:END] Turno encerrado com sucesso.');
}

if (require.main === module) {
  runStandaloneLiquidityDaemon();
}

module.exports = {
  getLiquiditySnapshot,
  evaluateEntryCorridor,
  resolveSmartPartialTarget,
  detectLiquidityVacuum,
  syncHotCoinsLiquidityOnce
};