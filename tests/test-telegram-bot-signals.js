/**
 * ENCRYPTOS QUANT v5 — Teste & Raio-X do Bot Telegram (tests/test-telegram-bot-signals.js)
 * Node.js 20 puro (zero dependencias externas).
 *
 * O que valida:
 * 1. Conexao e frescor dos nos do Firebase (standardized_latest, ml_top3_tracker, ml_brain_live, config e state).
 * 2. Quais moedas o bot esta puxando (Top 3 + Top 6) e exatamente qual filtro esta aprovando ou vetando cada uma.
 * 3. Leitura real de candles 15m (Binance Vision com fallback OKX Swap) para checar pavio (> 42%) e stop (%).
 * 4. Entrega real de aviso no Telegram (getMe + sendMessage com o resumo do Raio-X no seu iPhone).
 */
'use strict';

const FIREBASE_DB_URL = String(
  process.env.FIREBASE_DB_URL || 'https://encryptos-cloud-default-rtdb.firebaseio.com'
).trim().replace(/\/+$/, '');
const FIREBASE_SECRET = String(process.env.FIREBASE_SECRET || '').trim();
const TELEGRAM_BOT_TOKEN = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
const TELEGRAM_CHAT_ID = String(process.env.TELEGRAM_CHAT_ID || '').trim();
const SEND_TG_TEST = String(process.env.SEND_TG_TEST || 'true').toLowerCase() !== 'false';

const DEFAULT_CFG = {
  direction: 'BOTH',
  minScoreLong: 72,
  minScoreShort: 78,
  minOiTrend: 5.5,
  minTpsRatio: 1.15,
  minRangeLevel: 3,
  maxStopPct: 3.0,
  maxOpenPositions: 6,
  maxOpenLong: 4,
  maxOpenShort: 2,
  mlMinProb: 46
};

function log(tag, msg) {
  const ts = new Date().toISOString().slice(11, 19);
  console.log(`[${ts}] [${tag}] ${msg}`);
}

function num(v, fallback = 0) {
  if (Array.isArray(v) && v.length > 0) {
    const last = v[v.length - 1];
    if (Array.isArray(last) && last.length >= 2) return num(last[1], fallback);
    return num(last, fallback);
  }
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function fmt(n, dec = 2) {
  return Number.isFinite(n) ? n.toFixed(dec) : 'n/a';
}

async function fetchJson(url, opts = {}, timeoutMs = 12000) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...opts, signal: ac.signal });
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch (_) {}
    return { ok: res.ok, status: res.status, json, text };
  } catch (err) {
    return { ok: false, status: 0, json: null, text: String(err && err.message || err) };
  } finally {
    clearTimeout(timer);
  }
}

async function fbGet(path) {
  const clean = String(path || '').replace(/^\/+/, '');
  const auth = FIREBASE_SECRET ? `?auth=${encodeURIComponent(FIREBASE_SECRET)}` : '';
  const url = `${FIREBASE_DB_URL}/encryptos_v5/${clean}.json${auth}`;
  const res = await fetchJson(url);
  if (!res.ok) {
    throw new Error(`Firebase GET ${clean} falhou (HTTP ${res.status}): ${res.text.slice(0, 140)}`);
  }
  return res.json;
}

function extractCoinMetrics(symbol, raw) {
  const price = num(raw.price ?? raw.p, 0);
  const oi5 = num(raw['oi:5m'] ?? raw.oi5, 0);
  const oiTr5 = num(raw['oi_trend:5m'] ?? raw.oiTr5, 0);
  const oiTr4h = num(raw['oi_trend:4h'] ?? raw.oiTr4h, 0);
  const lsr5 = num(raw['lsr:5m'] ?? raw.lsr5, 1);
  const lsrTr5 = num(raw['lsr_trend:5m'] ?? raw.lsrTr5, 0);
  const tps1 = num(raw['trades_second:1m'] ?? raw.tps1, 0);
  const tps5 = num(raw['trades_second:5m'] ?? raw.tps5, 0);
  const tps30 = num(raw['trades_second:30m'] ?? raw.tps30, 0);
  const tpsBase = tps30 > 0 ? tps30 : (tps5 > 0 ? tps5 : 1);
  const tpsR = Number.isFinite(Number(raw.tpsR)) ? Number(raw.tpsR) : (tps1 / tpsBase);
  const e5 = num(raw['exp:5m'] ?? raw.e5, 0);
  const eb5 = num(raw['exp_btc:5m'] ?? raw.eb5, 0);
  const eb15 = num(raw['exp_btc:15m'] ?? raw.eb15, 0);
  const rsi5 = num(raw['rsi:5m'] ?? raw.rsi5, 50);
  const rng5 = num(raw['range_level:5m'] ?? raw.rng5, 0);
  const rng15 = num(raw['range_level:15m'] ?? raw.rng15, 0);
  const rng1h = num(raw['range_level:1h'] ?? raw.rng1h, 0);
  const rng4h = num(raw['range_level:4h'] ?? raw.rng4h, 0);
  const maxRng = Math.max(rng5, rng15, rng1h, rng4h);
  const sc4p = num(raw.sc4p ?? raw.__stageScore ?? raw.score, 0);
  const stage = num(raw.__stage ?? raw.stg, 0);

  return {
    symbol, price, oi5, oiTr5, oiTr4h, lsr5, lsrTr5,
    tps1, tps5, tps30, tpsR, e5, eb5, eb15, rsi5,
    rng5, rng15, rng1h, rng4h, maxRng, sc4p, stage
  };
}

async function fetchCandle15mCheck(symbol) {
  const binanceUrl = `https://data-api.binance.vision/api/v3/klines?symbol=${encodeURIComponent(symbol)}&interval=15m&limit=6`;
  const bRes = await fetchJson(binanceUrl, {}, 8000);
  let rows = null;
  let source = 'binance-vision';

  if (bRes.ok && Array.isArray(bRes.json) && bRes.json.length >= 2) {
    rows = bRes.json.map((k) => ({
      o: Number(k[1]), h: Number(k[2]), l: Number(k[3]), c: Number(k[4])
    }));
  } else {
    const base = symbol.replace(/USDT$/, '');
    const okxInst = `${base}-USDT-SWAP`;
    const okxUrl = `https://www.okx.com/api/v5/market/candles?instId=${encodeURIComponent(okxInst)}&bar=15m&limit=6`;
    const oRes = await fetchJson(okxUrl, {}, 8000);
    if (oRes.ok && oRes.json && Array.isArray(oRes.json.data) && oRes.json.data.length >= 2) {
      source = 'okx-swap';
      rows = oRes.json.data.slice().reverse().map((k) => ({
        o: Number(k[1]), h: Number(k[2]), l: Number(k[3]), c: Number(k[4])
      }));
    }
  }

  if (!rows || rows.length < 2) {
    return { ok: false, source: 'indisponivel', upperWickPct: null, lowerWickPct: null, stopLongPct: null, stopShortPct: null };
  }

  const last = rows[rows.length - 1];
  const fullRange = Math.max(1e-12, last.h - last.l);
  const upperWickPct = ((last.h - Math.max(last.o, last.c)) / fullRange) * 100;
  const lowerWickPct = ((Math.min(last.o, last.c) - last.l) / fullRange) * 100;
  const minLow = Math.min(...rows.map((r) => r.l));
  const maxHigh = Math.max(...rows.map((r) => r.h));
  const stopLongPct = last.c > 0 ? ((last.c - minLow) / last.c) * 100 : null;
  const stopShortPct = last.c > 0 ? ((maxHigh - last.c) / last.c) * 100 : null;

  return { ok: true, source, upperWickPct, lowerWickPct, stopLongPct, stopShortPct };
}

function auditCoinAgainstConfig(m, cfg, candleCheck, btcRsi5, openInfo) {
  const dir = String(cfg.direction || cfg.directionMode || 'BOTH').toUpperCase();
  const minScoreLong = num(cfg.minScoreLong, DEFAULT_CFG.minScoreLong);
  const minScoreShort = num(cfg.minScoreShort, DEFAULT_CFG.minScoreShort);
  const minOiTrend = num(cfg.minOiTrend, DEFAULT_CFG.minOiTrend);
  const minTpsRatio = num(cfg.minTpsRatio, DEFAULT_CFG.minTpsRatio);
  const minRangeLevel = num(cfg.minRangeLevel, DEFAULT_CFG.minRangeLevel);
  const maxStopPct = num(cfg.maxStopPct, DEFAULT_CFG.maxStopPct);

  const longVetos = [];
  const shortVetos = [];

  if (dir === 'SHORT_ONLY') longVetos.push('direcao=SHORT_ONLY');
  if (dir === 'LONG_ONLY') shortVetos.push('direcao=LONG_ONLY');

  if (openInfo.total >= num(cfg.maxOpenPositions, DEFAULT_CFG.maxOpenPositions)) {
    longVetos.push(`limite_total(${openInfo.total})`);
    shortVetos.push(`limite_total(${openInfo.total})`);
  }
  if (openInfo.longs >= num(cfg.maxOpenLong, DEFAULT_CFG.maxOpenLong)) {
    longVetos.push(`limite_long(${openInfo.longs})`);
  }
  if (openInfo.shorts >= num(cfg.maxOpenShort, DEFAULT_CFG.maxOpenShort)) {
    shortVetos.push(`limite_short(${openInfo.shorts})`);
  }
  if (openInfo.cooldownSet.has(m.symbol)) {
    longVetos.push('cooldown_ativo');
    shortVetos.push('cooldown_ativo');
  }

  // Checagem LONG
  if (m.sc4p < minScoreLong) longVetos.push(`score(${m.sc4p}<${minScoreLong})`);
  if (m.oiTr5 < minOiTrend) longVetos.push(`OI5m(${fmt(m.oiTr5)}<${minOiTrend})`);
  if (m.tpsR < minTpsRatio) longVetos.push(`TPS(${fmt(m.tpsR)}x<${minTpsRatio}x)`);
  if (m.maxRng < minRangeLevel) longVetos.push(`Range(R${m.maxRng}<R${minRangeLevel})`);
  if (m.eb5 <= 0) longVetos.push(`EXP_BTC(${fmt(m.eb5)}<=0)`);
  if (m.rsi5 > 73) longVetos.push(`RSI5m(${fmt(m.rsi5, 0)}>73)`);
  if (m.lsr5 >= 1.85 && m.lsrTr5 > 0) longVetos.push(`LongTrap(LSR=${fmt(m.lsr5)})`);
  if (btcRsi5 > 73) longVetos.push(`BTC_esticado(RSI=${fmt(btcRsi5, 0)})`);
  if (candleCheck.ok) {
    if (candleCheck.upperWickPct > 42) longVetos.push(`pavio15m(${fmt(candleCheck.upperWickPct, 0)}%>42%)`);
    if (candleCheck.stopLongPct > maxStopPct) longVetos.push(`stop(${fmt(candleCheck.stopLongPct)}%>${maxStopPct}%)`);
  }

  // Checagem SHORT
  if (m.sc4p < minScoreShort) shortVetos.push(`score(${m.sc4p}<${minScoreShort})`);
  if (m.tpsR < minTpsRatio) shortVetos.push(`TPS(${fmt(m.tpsR)}x<${minTpsRatio}x)`);
  if (m.maxRng < minRangeLevel) shortVetos.push(`Range(R${m.maxRng}<R${minRangeLevel})`);
  if (m.eb5 >= 0) shortVetos.push(`EXP_BTC(${fmt(m.eb5)}>=0)`);
  if (m.rsi5 < 27) shortVetos.push(`RSI5m(${fmt(m.rsi5, 0)}<27)`);
  if (m.lsr5 < 1.5 && m.oiTr5 > 0) shortVetos.push(`sem_LongFlush(LSR=${fmt(m.lsr5)})`);
  if (candleCheck.ok) {
    if (candleCheck.lowerWickPct > 42) shortVetos.push(`pavioInf15m(${fmt(candleCheck.lowerWickPct, 0)}%>42%)`);
    if (candleCheck.stopShortPct > maxStopPct) shortVetos.push(`stop(${fmt(candleCheck.stopShortPct)}%>${maxStopPct}%)`);
  }

  return {
    longPass: longVetos.length === 0,
    shortPass: shortVetos.length === 0,
    longVetos,
    shortVetos
  };
}

async function testTelegramDelivery(summaryLines) {
  if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID) {
    log('TG', 'AVISO: TELEGRAM_BOT_TOKEN ou TELEGRAM_CHAT_ID ausente nas variaveis de ambiente.');
    return { ok: false, reason: 'env_missing' };
  }

  const meRes = await fetchJson(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/getMe`);
  if (!meRes.ok || !meRes.json || !meRes.json.ok) {
    log('TG', `ERRO no getMe (HTTP ${meRes.status}): ${meRes.text.slice(0, 160)}`);
    return { ok: false, reason: 'invalid_token' };
  }

  const botUser = meRes.json.result && meRes.json.result.username ? `@${meRes.json.result.username}` : 'Bot';
  log('TG', `Token valido! Bot autenticado: ${botUser}`);

  if (!SEND_TG_TEST) {
    log('TG', 'SEND_TG_TEST=false -> envio de mensagem pulado.');
    return { ok: true, botUser, sent: false };
  }

  const text = [
    '🧪 *TESTE DE DIAGNOSTICO — ENCRYPTOS BOT*',
    ...summaryLines
  ].join('\n');

  const sendRes = await fetchJson(
    `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: TELEGRAM_CHAT_ID,
        text,
        parse_mode: 'Markdown',
        disable_web_page_preview: true
      })
    }
  );

  if (!sendRes.ok || !sendRes.json || !sendRes.json.ok) {
    log('TG', `ERRO no sendMessage (HTTP ${sendRes.status}): ${sendRes.text.slice(0, 180)}`);
    return { ok: false, reason: 'send_failed' };
  }

  const msgId = sendRes.json.result && sendRes.json.result.message_id;
  log('TG', `SUCESSO! Aviso de teste entregue no Telegram (message_id=${msgId}).`);
  return { ok: true, botUser, sent: true, msgId };
}

async function main() {
  log('TEST', '=== INICIANDO TESTE DE SINAIS E AVISOS DO BOT ===');

  const [latest, top3Tracker, cloudCfg, cloudState, mlBrain] = await Promise.all([
    fbGet('standardized_latest'),
    fbGet('ml_top3_tracker').catch(() => null),
    fbGet('telegram_cloud_config').catch(() => null),
    fbGet('telegram_cloud_state').catch(() => null),
    fbGet('ml_brain_live').catch(() => null)
  ]);

  // 1. Checagem do Snapshot
  const coinsObj = (latest && (latest.coins || latest.symbols)) || {};
  const coinKeys = Object.keys(coinsObj);
  const snapTs = num(latest && (latest.ts || latest.updatedAt || latest.timestamp), 0);
  const ageSec = snapTs > 0 ? Math.max(0, Math.round((Date.now() - snapTs) / 1000)) : -1;

  log('FB', `standardized_latest: ${coinKeys.length} moedas | idade=${ageSec >= 0 ? `${ageSec}s` : 'desconhecida'}`);
  if (coinKeys.length === 0) {
    throw new Error('standardized_latest vazio no Firebase! Verifique se o collector.js esta rodando.');
  }
  if (ageSec > 180) {
    log('ALERTA', `Snapshot com mais de 3 min (${ageSec}s). O coletor pode estar parado ou hidratando.`);
  }

  // 2. Config ativa (Hot-Reload)
  const activeCfg = { ...DEFAULT_CFG, ...(cloudCfg && typeof cloudCfg === 'object' ? cloudCfg : {}) };
  log('CFG', `Config ativa (${cloudCfg ? 'Firebase Hot-Reload' : 'Padrao interno'}): dir=${activeCfg.direction || activeCfg.directionMode}, scoreL=${activeCfg.minScoreLong}, scoreS=${activeCfg.minScoreShort}, OI>=${activeCfg.minOiTrend}, TPS>=${activeCfg.minTpsRatio}x, Range>=R${activeCfg.minRangeLevel}, maxStop<=${activeCfg.maxStopPct}%`);

  // 3. Estado do Bot (posicoes abertas e cooldowns)
  const rawActive = (cloudState && (cloudState.activeSignals || cloudState.openPositions || cloudState.active)) || {};
  const activeList = Array.isArray(rawActive) ? rawActive : Object.values(rawActive);
  let openLongs = 0;
  let openShorts = 0;
  for (const pos of activeList) {
    if (!pos || pos.closed) continue;
    const side = String(pos.side || pos.direction || 'LONG').toUpperCase();
    if (side === 'SHORT') openShorts++;
    else openLongs++;
  }
  const rawCooldowns = (cloudState && cloudState.cooldowns) || {};
  const cooldownSet = new Set();
  const nowMs = Date.now();
  for (const [sym, until] of Object.entries(rawCooldowns)) {
    if (num(until, 0) > nowMs) cooldownSet.add(sym);
  }
  const openInfo = { total: openLongs + openShorts, longs: openLongs, shorts: openShorts, cooldownSet };
  const histCount = Array.isArray(cloudState && cloudState.history) ? cloudState.history.length : 0;
  log('STATE', `Posicoes abertas: ${openInfo.total} (L:${openLongs} / S:${openShorts}) | Em cooldown: ${cooldownSet.size} | Historico: ${histCount} trades`);
  log('ML', `ml_brain_live: ${mlBrain ? 'PRESENTE' : 'AUSENTE'}`);

  // 4. Descobrir Top 3 do tracker + Top 6 por score
  const top3Set = new Set();
  if (top3Tracker && typeof top3Tracker === 'object') {
    const arr = Array.isArray(top3Tracker.currentTop3)
      ? top3Tracker.currentTop3
      : (Array.isArray(top3Tracker.top3) ? top3Tracker.top3 : Object.keys(top3Tracker.active || {}));
    for (const item of arr) {
      const sym = typeof item === 'string' ? item : (item && item.symbol);
      if (sym && coinsObj[sym]) top3Set.add(sym);
    }
  }

  const allMetrics = coinKeys
    .filter((k) => k !== 'BTCUSDT')
    .map((k) => extractCoinMetrics(k, coinsObj[k]))
    .sort((a, b) => b.sc4p - a.sc4p);

  const btcMetrics = coinsObj.BTCUSDT ? extractCoinMetrics('BTCUSDT', coinsObj.BTCUSDT) : null;
  const btcRsi5 = btcMetrics ? btcMetrics.rsi5 : 50;
  log('BTC', btcMetrics ? `BTCUSDT: $${btcMetrics.price} | RSI5m=${fmt(btcRsi5, 0)} | LSR=${fmt(btcMetrics.lsr5)} | OI5m=${fmt(btcMetrics.oiTr5)}%` : 'BTCUSDT ausente no snapshot');

  const inspectList = [];
  for (const sym of top3Set) {
    const found = allMetrics.find((x) => x.symbol === sym);
    if (found) inspectList.push({ ...found, isTop3: true });
  }
  for (const m of allMetrics) {
    if (inspectList.length >= 6) break;
    if (!inspectList.some((x) => x.symbol === m.symbol)) {
      inspectList.push({ ...m, isTop3: false });
    }
  }

  log('SCAN', `Top 3 detectadas no tracker: ${top3Set.size > 0 ? Array.from(top3Set).join(', ') : 'nenhuma (usando Top 6 por score)'}`);

  let passedCount = 0;
  const tgLines = [
    `• *Snapshot:* ${coinKeys.length} moedas (${ageSec >= 0 ? `${ageSec}s atras` : 'sem ts'})`,
    `• *Config:* ${activeCfg.direction || activeCfg.directionMode} | OI>=${activeCfg.minOiTrend} | TPS>=${activeCfg.minTpsRatio}x | R>=${activeCfg.minRangeLevel} | Stop<=${activeCfg.maxStopPct}%`,
    `• *Abertas:* ${openInfo.total}/${activeCfg.maxOpenPositions} (L:${openLongs} S:${openShorts}) | Cooldown: ${cooldownSet.size}`,
    `• *BTC 5m:* RSI ${fmt(btcRsi5, 0)}`,
    '',
    '*Raio-X das Candidatas:*'
  ];

  for (const m of inspectList) {
    const candleCheck = await fetchCandle15mCheck(m.symbol);
    const audit = auditCoinAgainstConfig(m, activeCfg, candleCheck, btcRsi5, openInfo);
    const tagTop = m.isTop3 ? '[TOP3]' : '[SCAN]';
    const candleInfo = candleCheck.ok
      ? `15m(${candleCheck.source}): pavio=${fmt(candleCheck.upperWickPct, 0)}% stopL=${fmt(candleCheck.stopLongPct)}%`
      : '15m: indisponivel';

    let statusTxt = 'VETADA';
    if (audit.longPass) {
      statusTxt = 'APROVADA LONG';
      passedCount++;
    } else if (audit.shortPass) {
      statusTxt = 'APROVADA SHORT';
      passedCount++;
    }

    const motivo = audit.longPass || audit.shortPass
      ? 'PASSOU EM TODOS OS FILTROS'
      : `L:[${audit.longVetos.slice(0, 3).join(', ')}]`;

    log('AUDIT', `${tagTop} ${m.symbol.padEnd(12)} | ${statusTxt.padEnd(14)} | sc=${m.sc4p} OI=${fmt(m.oiTr5)}% TPS=${fmt(m.tpsR)}x R${m.maxRng} | ${candleInfo} | ${motivo}`);
    tgLines.push(`${audit.longPass || audit.shortPass ? '✅' : '⛔'} *${m.symbol}* ${tagTop}: ${statusTxt} (${motivo})`);
  }

  tgLines.push('');
  tgLines.push(`*Resumo:* ${passedCount} aprovada(s) agora de ${inspectList.length} auditadas.`);

  const tgResult = await testTelegramDelivery(tgLines);

  log('TEST', `=== FIM DO TESTE | Aprovadas: ${passedCount}/${inspectList.length} | Telegram: ${tgResult.ok ? 'OK' : 'FALHA (' + tgResult.reason + ')'} ===`);
  if (!tgResult.ok && SEND_TG_TEST) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('[FATAL]', err && err.stack ? err.stack : err);
  process.exit(1);
});
