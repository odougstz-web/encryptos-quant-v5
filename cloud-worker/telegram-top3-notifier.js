/**
 * ENCRYPTOS CLOUD TOP 3 TELEGRAM NOTIFIER — cloud-worker/telegram-top3-notifier.js (v1.0.0)
 * Node.js 20 Puro (Zero Dependências Externas) • 24/7 Sidecar Daemon ou One-Shot
 * Lê standardized_latest + ml_top3_tracker + ml_brain_live no Firebase RTDB, aplica os 6 Pilares
 * (OI_Trend >= 5.5, Anti-Topo RSI <= 73, TPS HFT, Range R3-R5, Filtro BTC e ML 16D), envia alertas
 * A+ com link 1-toque para o chart.html no iPhone e monitora 0x0 (+5% ROE 10x) e Vácuo de Liquidez.
 */
'use strict';

const FIREBASE_DB_URL = String(
  process.env.FIREBASE_DB_URL || 'https://encryptos-cloud-default-rtdb.firebaseio.com'
).trim().replace(/\/+$/, '');
const FIREBASE_SECRET = String(process.env.FIREBASE_SECRET || '').trim();

const TELEGRAM_BOT_TOKEN = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
let TELEGRAM_CHAT_ID = String(process.env.TELEGRAM_CHAT_ID || '').trim();

const SITE_BASE_URL = String(
  process.env.ENCRYPTOS_SITE_URL || 'https://odougstz-web.github.io/encryptos-quant-v5'
).trim().replace(/\/+$/, '');

const POLL_SEC = Math.max(12, Number(process.env.TG_POLL_SEC || 20));
const MAX_RUN_MINUTES = Math.max(5, Number(process.env.MAX_RUN_MINUTES || 236));
const MIN_SCORE = Number(process.env.TG_MIN_SCORE || 72);
const MIN_OI_TREND = Number(process.env.TG_MIN_OI_TREND || 5.5);
const MIN_TPS_RATIO = Number(process.env.TG_MIN_TPS_RATIO || 1.15);
const COOLDOWN_SEC = Math.max(900, Number(process.env.TG_COOLDOWN_MIN || 60) * 60);
const LEVERAGE = Math.max(1, Number(process.env.TG_PRESET_LEVERAGE || 10));
const BE_TRIGGER_ROE_PCT = Math.max(2, Number(process.env.TG_BE_ROE_PCT || 5));
const ROUNDTRIP_COST = 0.0015; // 0.10% Taker ida/volta + 0.05% slippage
const NOTIFY_UPDATES = String(process.env.TG_NOTIFY_UPDATES || 'true').toLowerCase() !== 'false';

/* =========================================================================
   1. UTILITÁRIOS PUROS (LOG, ESCAPE HTML, FIREBASE REST & TELEGRAM API)
   ========================================================================= */
function log(tag, msg) {
  const ts = new Date().toISOString().slice(11, 19);
  console.log(`[${ts}] [TG-CLOUD:${tag}] ${msg}`);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

function numScalar(v, fb = null) {
  if (Array.isArray(v)) {
    if (!v.length) return fb;
    const last = v[v.length - 1];
    const n = parseFloat(Array.isArray(last) ? last[last.length - 1] : last);
    return Number.isFinite(n) ? n : fb;
  }
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : fb;
}

function fmtPrice(p) {
  const n = Number(p);
  if (!Number.isFinite(n) || n <= 0) return '--';
  if (n >= 1000) return n.toFixed(2);
  if (n >= 10) return n.toFixed(3);
  if (n >= 1) return n.toFixed(4);
  return n.toFixed(5);
}

function fmtSigned(v, d = 2, suf = '') {
  const n = Number(v) || 0;
  return `${n >= 0 ? '+' : ''}${n.toFixed(d)}${suf}`;
}

async function fbReq(path, method = 'GET', bodyObj = null) {
  if (!FIREBASE_DB_URL.startsWith('https://')) return null;
  const clean = String(path || '').replace(/^\/+/, '');
  const authQ = FIREBASE_SECRET ? `?auth=${encodeURIComponent(FIREBASE_SECRET)}` : '';
  const url = `${FIREBASE_DB_URL}/encryptos_v5/${clean}.json${authQ}`;
  try {
    const opts = {
      method,
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(12000)
    };
    if (bodyObj !== null) opts.body = JSON.stringify(bodyObj);
    const res = await fetch(url, opts);
    if (!res.ok) return null;
    return await res.json();
  } catch (_) {
    return null;
  }
}

async function resolveChatIdIfMissing() {
  if (TELEGRAM_CHAT_ID || !TELEGRAM_BOT_TOKEN) return TELEGRAM_CHAT_ID;
  try {
    const res = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/getUpdates?limit=10`, {
      signal: AbortSignal.timeout(10000)
    });
    const data = await res.json();
    if (data?.ok && Array.isArray(data.result)) {
      for (let i = data.result.length - 1; i >= 0; i--) {
        const u = data.result[i];
        const chat = u?.message?.chat || u?.channel_post?.chat || u?.my_chat_member?.chat;
        if (chat?.id) {
          TELEGRAM_CHAT_ID = String(chat.id);
          log('AUTO-ID', 'Chat ID descoberto automaticamente via /start no bot.');
          return TELEGRAM_CHAT_ID;
        }
      }
    }
  } catch (_) {}
  return '';
}

async function sendTelegramHtml(htmlText) {
  if (!TELEGRAM_BOT_TOKEN) return { ok: false, reason: 'missing-token' };
  const chatId = await resolveChatIdIfMissing();
  if (!chatId) return { ok: false, reason: 'missing-chat-id' };

  try {
    const res = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(12000),
      body: JSON.stringify({
        chat_id: chatId,
        text: htmlText,
        parse_mode: 'HTML',
        disable_web_page_preview: true
      })
    });
    const data = await res.json().catch(() => ({}));
    return { ok: Boolean(res.ok && data?.ok), description: data?.description || '' };
  } catch (err) {
    return { ok: false, reason: err?.message || 'network-error' };
  }
}

/* =========================================================================
   2. CANDLES GLOBAIS SEM BLOQUEIO HTTP 451 (BINANCE VISION + FALLBACK OKX)
   ========================================================================= */
async function fetch15mStructure(symbol, fallbackPrice) {
  const sym = String(symbol || '').toUpperCase();
  let highs = [];
  let lows = [];
  let closes = [];

  // Tentativa 1: Binance Vision (sem geo-block nos runners US do GitHub Actions)
  try {
    const url = `https://data-api.binance.vision/api/v3/klines?symbol=${sym}&interval=15m&limit=32`;
    const r = await fetch(url, { signal: AbortSignal.timeout(6500) });
    if (r.ok) {
      const arr = await r.json();
      if (Array.isArray(arr) && arr.length >= 10) {
        highs = arr.map((k) => parseFloat(k[2]));
        lows = arr.map((k) => parseFloat(k[3]));
        closes = arr.map((k) => parseFloat(k[4]));
      }
    }
  } catch (_) {}

  // Tentativa 2: OKX Swap (cobre microcaps exclusivas de Futuros Perpétuos)
  if (closes.length < 10) {
    try {
      const base = sym.replace(/USDT$/, '');
      const url = `https://www.okx.com/api/v5/market/candles?instId=${base}-USDT-SWAP&bar=15m&limit=32`;
      const r = await fetch(url, { signal: AbortSignal.timeout(6500) });
      if (r.ok) {
        const d = await r.json();
        if (Array.isArray(d?.data) && d.data.length >= 10) {
          const rev = d.data.slice().reverse();
          highs = rev.map((k) => parseFloat(k[2]));
          lows = rev.map((k) => parseFloat(k[3]));
          closes = rev.map((k) => parseFloat(k[4]));
        }
      }
    } catch (_) {}
  }

  const px = Number(fallbackPrice) || (closes.length ? closes[closes.length - 1] : 0);
  if (closes.length < 10 || px <= 0) {
    return {
      atrPct: 1.25,
      boxLow: px * 0.985,
      boxHigh: px * 1.015,
      upperWickRatio: 0.2
    };
  }

  let trSum = 0;
  let cnt = 0;
  for (let i = 1; i < closes.length; i++) {
    const tr = Math.max(
      highs[i] - lows[i],
      Math.abs(highs[i] - closes[i - 1]),
      Math.abs(lows[i] - closes[i - 1])
    );
    if (Number.isFinite(tr)) { trSum += tr; cnt++; }
  }
  const atr = cnt > 0 ? trSum / cnt : px * 0.0125;
  const atrPct = Math.max(0.35, Math.min(8.0, (atr / px) * 100));

  const recentH = highs.slice(-16, -1);
  const recentL = lows.slice(-16, -1);
  const boxHigh = Math.max(...recentH);
  const boxLow = Math.min(...recentL);

  const lastIdx = closes.length - 1;
  const rng = Math.max(1e-9, highs[lastIdx] - lows[lastIdx]);
  const upperWickRatio = (highs[lastIdx] - closes[lastIdx]) / rng;

  return { atrPct, boxLow, boxHigh, upperWickRatio };
}

/* =========================================================================
   3. FILTRO MESTRE BTC + AVALIAÇÃO DOS 6 PILARES ENCRYPTOS NA NUVEM
   ========================================================================= */
function evaluateBtcContext(btcObj) {
  if (!btcObj || typeof btcObj !== 'object') {
    return { label: 'NEUTRO', favorsLong: true, favorsShort: true };
  }
  const exp5 = numScalar(btcObj['exp:5m'] ?? btcObj.exp, 0);
  const exp15 = numScalar(btcObj['exp:15m'], exp5);
  const oi5 = numScalar(btcObj['oi_trend:5m'] ?? btcObj.oi_trend, 0);
  const rsi5 = numScalar(btcObj['rsi:5m'] ?? btcObj.rsi, 50);
  const r4h = numScalar(btcObj['range_level:4h'], 0);

  const sharpFlush = exp5 < -2.5 && rsi5 < 34;
  const favorsLong = !sharpFlush || r4h >= 3;
  const favorsShort = exp15 < 1.8 || rsi5 >= 68;
  const label = sharpFlush
    ? '⚠️ FLUSH INTRADAY'
    : (exp15 >= 0 && oi5 >= 0 ? '🟢 FAVORÁVEL' : '🟡 LATERAL/CAUTELA');

  return { label, favorsLong, favorsShort, exp5, exp15 };
}

function scoreCoin6Pillars(sym, c, btcCtx, top3Meta, mlBrain) {
  if (!c || typeof c !== 'object' || sym === 'BTCUSDT') return null;
  const price = numScalar(c.price, 0);
  if (!Number.isFinite(price) || price <= 0) return null;

  const exp1 = numScalar(c['exp:1m'], 0);
  const exp5 = numScalar(c['exp:5m'] ?? c.exp, 0);
  const exp15 = numScalar(c['exp:15m'], exp5);
  const eb1 = numScalar(c['exp_btc:1m'], exp1 - (btcCtx.exp5 || 0));
  const eb5 = numScalar(c['exp_btc:5m'] ?? c.exp_btc, exp5 - (btcCtx.exp5 || 0));
  const eb15 = numScalar(c['exp_btc:15m'], exp15 - (btcCtx.exp15 || 0));
  const eb1h = numScalar(c['exp_btc:1h'], eb15);

  const oi5 = numScalar(c['oi_trend:5m'] ?? c.oi_trend, 0);
  const lsrVal = numScalar(c['lsr:5m'] ?? c.lsr, 1.0);
  const lsr5 = numScalar(c['lsr_trend:5m'] ?? c.lsr_trend, 0);

  const tps1 = numScalar(c['trades_second:1m'] ?? c.trades_second, 0);
  const tps5 = numScalar(c['trades_second:5m'], 0);
  const tps30 = numScalar(c['trades_second:30m'], 0);
  const basalTps = Math.max(0.5, tps30 > 0 ? tps30 : (tps5 > 0 ? tps5 : tps1));
  const tpsRatio = tps1 > 0 ? (tps1 / basalTps) : 1.0;
  const trdLvl1 = numScalar(c['trades_level:1m'] ?? c['trades_level:5m'], 0);

  const rng5 = numScalar(c['range_level:5m'], 0);
  const rng15 = numScalar(c['range_level:15m'], 0);
  const rng1h = numScalar(c['range_level:1h'], 0);
  const rng4h = numScalar(c['range_level:4h'], 0);
  const rangeMax = Math.max(rng5, rng15, rng1h, rng4h);

  const rsi5 = numScalar(c['rsi:5m'] ?? c.rsi, 52);
  const ema1 = numScalar(c['ema_trend:1m'] ?? c['ema_trend:5m'], 0);

  // Checa Simetria: LONG (Ignição / Squeeze) vs SHORT (Long Flush de Topo)
  const isShortFlush = (
    lsrVal >= 1.85 &&
    oi5 <= -2.0 &&
    eb5 < -0.5 &&
    exp5 < 0 &&
    rsi5 >= 32 &&
    rsi5 <= 66 &&
    (tpsRatio >= MIN_TPS_RATIO || trdLvl1 >= 1)
  );

  const side = isShortFlush ? 'SHORT' : 'LONG';

  if (side === 'LONG') {
    if (oi5 < MIN_OI_TREND) return null; // Veta moedas sem entrada real de dinheiro novo
    if (rsi5 > 73 || rsi5 < 38) return null; // Veto absoluto anti-exaustão de topo
    if (lsrVal >= 2.15 && lsr5 > 0) return null; // Veto Long Trap de varejo lotado
    if (eb5 <= 0 && eb15 <= 0) return null; // Exige força relativa vs BTC
    if (!btcCtx.favorsLong && !(eb5 > 1.5 && eb15 > 1.5)) return null;
    if (tpsRatio < MIN_TPS_RATIO && trdLvl1 < 1) return null;
  }

  let pillars = 0;
  let score = 0;

  if (side === 'LONG') {
    if (eb5 > 0 && exp5 > 0) { pillars++; score += Math.min(20, 10 + eb5 * 1.4); }
    if (oi5 >= MIN_OI_TREND) { pillars++; score += Math.min(24, 12 + oi5 * 0.45); }
    if (lsr5 < 0) { pillars++; score += Math.min(16, 10 + Math.abs(lsr5) * 1.5); }
    else if (lsrVal < 1.65) { score += 6; }
    if (tpsRatio >= MIN_TPS_RATIO || trdLvl1 >= 1) { pillars++; score += Math.min(18, 9 + (tpsRatio - 1) * 10 + trdLvl1 * 2); }
    if (rangeMax >= 3) { pillars++; score += rangeMax >= 4 ? 14 : 10; }
    if (rsi5 >= 45 && rsi5 <= 70 && ema1 >= 0) { pillars++; score += 10; }
  } else {
    pillars = 5;
    score = 74 + Math.min(20, Math.abs(oi5) * 0.8 + (lsrVal - 1.85) * 12 + (tpsRatio - 1) * 8);
  }

  const mlProb = Number(top3Meta?.ml ?? mlBrain?.defaultProb ?? Math.min(88, Math.round(score * 0.88)));
  if (Number.isFinite(mlProb) && mlProb <= 42) return null; // Veto ML 16D Trap

  const finalScore = Math.max(0, Math.min(99, Math.round(score)));
  if (finalScore < MIN_SCORE || pillars < 4) return null;

  return {
    symbol: sym,
    side,
    price,
    score: finalScore,
    pillars,
    mlProb,
    rankTop3: top3Meta?.rk || null,
    rangeMax,
    oi5,
    lsrVal,
    lsr5,
    tps1,
    tpsRatio,
    eb1,
    eb5,
    eb15,
    eb1h,
    rsi5
  };
}

function buildTacticalPlan10x(cand, struct) {
  const px = cand.price;
  const structRiskPct = Math.max(0.9, Math.min(9.85, struct.atrPct * 1.45));
  const margin100Pct = 98.5 / LEVERAGE; // ~9.85% em 10x antes da liquidação isolada
  const stopDistPct = Math.min(margin100Pct, Math.max(structRiskPct, 1.1));
  const rDist = px * (stopDistPct / 100);

  const beMovePct = (BE_TRIGGER_ROE_PCT / LEVERAGE) + (ROUNDTRIP_COST * 100); // +0.65% preço = +5% ROE líq em 10x
  const stop = cand.side === 'LONG' ? px - rDist : px + rDist;
  const liq1 = cand.side === 'LONG' ? px * (1 + beMovePct / 100) : px * (1 - beMovePct / 100);
  const liq2 = cand.side === 'LONG' ? px + rDist * 2.2 : px - rDist * 2.2;
  const target = cand.side === 'LONG' ? px + rDist * 4.2 : px - rDist * 4.2;

  return { entry: px, stop, liq1, liq2, target, stopDistPct, beMovePct };
}

/* =========================================================================
   4. MONITORAMENTO PÓS-SINAL NA NUVEM (0x0 +5% ROE & VÁCUO DE TOPO)
   ========================================================================= */
async function checkOpenVirtualSignals(stdCoins, tgState) {
  if (!NOTIFY_UPDATES || !tgState.watching || typeof tgState.watching !== 'object') return false;
  let changed = false;
  const nowSec = Math.floor(Date.now() / 1000);

  for (const [sym, w] of Object.entries(tgState.watching)) {
    if (nowSec - (w.openedSec || 0) > 4 * 3600) {
      delete tgState.watching[sym];
      changed = true;
      continue;
    }
    const c = stdCoins[sym];
    const px = numScalar(c?.price, 0);
    if (!px || !w.entry) continue;

    const movePct = w.side === 'LONG'
      ? ((px - w.entry) / w.entry) * 100
      : ((w.entry - px) / w.entry) * 100;
    const roePct = (movePct - (ROUNDTRIP_COST * 100)) * LEVERAGE;

    // 1. Atingiu Stop antes do 0x0
    const hitStop = (w.side === 'LONG' && px <= w.stop) || (w.side === 'SHORT' && px >= w.stop);
    if (hitStop) {
      await sendTelegramHtml([
        `${w.beLocked ? '🛡️' : '🛑'} <b>${w.beLocked ? 'SAÍDA NO 0x0 PROTEGIDO' : 'STOP ATINGIDO NA NUVEM'} — ${esc(sym)}</b>`,
        `🎯 Entrada: <code>$${fmtPrice(w.entry)}</code> ➔ Agora: <code>$${fmtPrice(px)}</code> (<b>${fmtSigned(roePct, 1, '% ROE')}</b>)`
      ].join('\n'));
      delete tgState.watching[sym];
      changed = true;
      continue;
    }

    // 2. Travou 0x0 (+5% ROE em 10x pós-0.15%)
    if (!w.beLocked && roePct >= BE_TRIGGER_ROE_PCT) {
      w.beLocked = true;
      w.stop = w.side === 'LONG' ? w.entry * (1 + ROUNDTRIP_COST) : w.entry * (1 - ROUNDTRIP_COST);
      changed = true;
      await sendTelegramHtml([
        `🛡️ <b>0x0 TRAVADO NA NUVEM (+${BE_TRIGGER_ROE_PCT}% ROE) — ${esc(sym)}</b>`,
        `📈 Preço: <code>$${fmtPrice(px)}</code> (<b>${fmtSigned(movePct, 2, '%')}</b> | <b>${fmtSigned(roePct, 1, '% ROE ' + LEVERAGE + 'x')}</b>)`,
        `🔒 Stop subiu p/ <code>$${fmtPrice(w.stop)}</code> (cobre 0,15% taxas+slip)`
      ].join('\n'));
    }

    // 3. Detector de Vácuo de Liquidez / Exaustão de Topo no 15s eAssets
    if (w.beLocked && !w.vacWarned && movePct >= 1.8 && c) {
      const rsi5 = numScalar(c['rsi:5m'] ?? c.rsi, 50);
      const oi5 = numScalar(c['oi_trend:5m'] ?? c.oi_trend, 1);
      const lsr5 = numScalar(c['lsr_trend:5m'] ?? c.lsr_trend, 0);
      const vacLong = w.side === 'LONG' && rsi5 >= 75 && oi5 <= 0 && lsr5 > 0;
      const vacShort = w.side === 'SHORT' && rsi5 <= 25 && oi5 <= 0 && lsr5 < 0;
      if (vacLong || vacShort) {
        w.vacWarned = true;
        changed = true;
        const chartUrl = `${SITE_BASE_URL}/chart.html?symbol=${encodeURIComponent(sym)}&tf=15m`;
        await sendTelegramHtml([
          `⚠️ <b>VÁCUO DE LIQUIDEZ / EXAUSTÃO — ${esc(sym)}</b>`,
          `📊 Lucro atual: <b>${fmtSigned(movePct, 2, '%')}</b> (<b>${fmtSigned(roePct, 1, '% ROE')}</b>) • RSI 5m: <b>${rsi5.toFixed(1)}</b>`,
          `📉 OI_Trend parou (<b>${oi5.toFixed(2)}</b>) com varejo entrando contra — proteja o bolso em escada!`,
          `🔗 <a href="${chartUrl}">Abrir ${esc(sym)} no Supergráfico</a>`
        ].join('\n'));
      }
    }
  }
  return changed;
}

/* =========================================================================
   5. CICLO DE VARREDURA DAS TOP 3 NA NUVEM (PERSISTIDO ENTRE TURNOS 4H)
   ========================================================================= */
async function runCloudAlertCycle() {
  if (!TELEGRAM_BOT_TOKEN) {
    log('SKIP', 'TELEGRAM_BOT_TOKEN ausente nos Secrets do GitHub.');
    return { ok: false, reason: 'no-token' };
  }

  const [stdPack, top3Pack, mlBrain, savedState] = await Promise.all([
    fbReq('standardized_latest', 'GET'),
    fbReq('ml_top3_tracker', 'GET'),
    fbReq('ml_brain_live', 'GET'),
    fbReq('telegram_cloud_state', 'GET')
  ]);

  const stdCoins = stdPack?.coins || stdPack?.data;
  if (!stdCoins || typeof stdCoins !== 'object') return { ok: false, reason: 'no-coins' };

  const nowSec = Math.floor(Date.now() / 1000);
  const tgState = Object.assign({ cooldownBySym: {}, watching: {}, totalSent: 0 }, savedState || {});
  tgState.cooldownBySym = tgState.cooldownBySym || {};
  tgState.watching = tgState.watching || {};

  let stateDirty = await checkOpenVirtualSignals(stdCoins, tgState);
  for (const [k, ts] of Object.entries(tgState.cooldownBySym)) {
    if (nowSec - Number(ts) > 21600) { delete tgState.cooldownBySym[k]; stateDirty = true; }
  }

  const btcCtx = evaluateBtcContext(stdCoins.BTCUSDT);
  const top3Map = {};
  if (Array.isArray(top3Pack?.top3Now)) {
    top3Pack.top3Now.forEach((t) => { if (t?.s) top3Map[t.s] = t; });
  }

  const candidatePool = [];
  for (const [sym, coinObj] of Object.entries(stdCoins)) {
    const scored = scoreCoin6Pillars(sym, coinObj, btcCtx, top3Map[sym], mlBrain);
    if (scored) candidatePool.push(scored);
  }

  candidatePool.sort((a, b) => {
    const aTop = a.rankTop3 ? 1 : 0;
    const bTop = b.rankTop3 ? 1 : 0;
    if (aTop !== bTop) return bTop - aTop;
    return b.score - a.score;
  });

  const top3Approved = candidatePool.slice(0, 3);
  let sentNow = 0;

  for (const cand of top3Approved) {
    const lastSent = Number(tgState.cooldownBySym[cand.symbol] || 0);
    if (nowSec - lastSent < COOLDOWN_SEC) continue;

    const struct = await fetch15mStructure(cand.symbol, cand.price);
    if (cand.side === 'LONG' && struct.upperWickRatio > 0.42) {
      log('VETO-WICK', `${cand.symbol} vetada por pavio superior de rejeição (${(struct.upperWickRatio * 100).toFixed(0)}%).`);
      continue;
    }

    const plan = buildTacticalPlan10x(cand, struct);
    const chartUrl = `${SITE_BASE_URL}/chart.html?symbol=${encodeURIComponent(cand.symbol)}&tf=15m`;
    const badgeRank = cand.rankTop3 ? `🏆 TOP #${cand.rankTop3} NUVEM` : '⚡ IGNIÇÃO TOP 3';
    const dirEmoji = cand.side === 'LONG' ? '🟢' : '🔴';

    const msg = [
      `${dirEmoji} <b>${badgeRank} — ${esc(cand.symbol)} (${cand.side} ${LEVERAGE}x)</b>`,
      `🏛️ Sincronia: <b>${cand.pillars}/6 Pilares</b> • Score: <b>${cand.score}/100</b> • 🧠 ML: <b>${cand.mlProb}%</b>`,
      `📦 Range Máx: <b>R${cand.rangeMax}</b> • ⚡ TPS 1m: <b>${cand.tps1.toFixed(1)}/s (${cand.tpsRatio.toFixed(2)}x)</b>`,
      `💵 OI_Trend: <b>${fmtSigned(cand.oi5, 2)}</b> • LSR: <b>${cand.lsrVal.toFixed(2)} (${fmtSigned(cand.lsr5, 2)})</b>`,
      `🚀 EXP_BTC (5m/15m/1h): <b>${fmtSigned(cand.eb5, 1)} / ${fmtSigned(cand.eb15, 1)} / ${fmtSigned(cand.eb1h, 1)}</b>`,
      `📊 RSI 5m: <b>${cand.rsi5.toFixed(1)}</b> • BTC: <b>${btcCtx.label}</b>`,
      `━━━━━━━━━━━━━━`,
      `🎯 Entrada Ref.: <code>$${fmtPrice(plan.entry)}</code>`,
      `🛑 Stop (${plan.stopDistPct.toFixed(2)}%): <code>$${fmtPrice(plan.stop)}</code>`,
      `🛡️ Liq 1 (0x0 +${BE_TRIGGER_ROE_PCT}% ROE): <code>$${fmtPrice(plan.liq1)}</code>`,
      `🧲 Liq 2 (Parcial): <code>$${fmtPrice(plan.liq2)}</code> | 🌊 Surf: <code>$${fmtPrice(plan.target)}</code>`,
      `🔗 <a href="${chartUrl}">Abrir ${esc(cand.symbol)} no Supergráfico (iPhone)</a>`
    ].join('\n');

    const sent = await sendTelegramHtml(msg);
    if (sent.ok) {
      sentNow++;
      tgState.totalSent = (tgState.totalSent || 0) + 1;
      tgState.cooldownBySym[cand.symbol] = nowSec;
      tgState.watching[cand.symbol] = {
        side: cand.side,
        entry: plan.entry,
        stop: plan.stop,
        liq1: plan.liq1,
        beLocked: false,
        vacWarned: false,
        openedSec: nowSec
      };
      stateDirty = true;
      log('ALERT-OK', `📲 Sinal enviado p/ iPhone: ${cand.symbol} (${cand.side} · Score ${cand.score} · OI ${cand.oi5})`);
    } else {
      log('ALERT-ERR', `Falha Telegram (${sent.reason || sent.description || 'erro'}).`);
    }
  }

  if (stateDirty) {
    tgState.updatedAt = Date.now();
    await fbReq('telegram_cloud_state', 'PUT', tgState);
  }

  return { ok: true, evaluated: Object.keys(stdCoins).length, approved: top3Approved.length, sentNow };
}

async function startDaemon() {
  if (!TELEGRAM_BOT_TOKEN) {
    log('OFF', 'TELEGRAM_BOT_TOKEN não configurado; daemon encerrado sem interferir no collector.');
    return;
  }
  const deadline = Date.now() + MAX_RUN_MINUTES * 60 * 1000;
  log('START', `Vigília Top 3 iniciada 24/7 (ciclo ${POLL_SEC}s · OI_Trend >= ${MIN_OI_TREND} · Score >= ${MIN_SCORE}).`);

  while (Date.now() < deadline) {
    await runCloudAlertCycle().catch((err) => log('WARN', err?.message || 'erro no ciclo'));
    await sleep(POLL_SEC * 1000);
  }
  log('END', 'Turno do notificador Telegram concluído junto com o workflow.');
}

if (require.main === module) {
  if (process.argv.includes('--test')) {
    sendTelegramHtml('⚡ <b>ENCRYPTOS CLOUD 24/7 ATIVO</b>\nVigília das Top 3 conectada ao GitHub Actions!').then((r) => {
      log('TEST', JSON.stringify(r));
      process.exit(r.ok ? 0 : 1);
    });
  } else if (process.argv.includes('--once')) {
    runCloudAlertCycle().then((r) => {
      log('ONCE', JSON.stringify(r));
      process.exit(0);
    });
  } else {
    startDaemon();
  }
}

module.exports = {
  scoreCoin6Pillars,
  evaluateBtcContext,
  buildTacticalPlan10x,
  runCloudAlertCycle,
  startDaemon
};
