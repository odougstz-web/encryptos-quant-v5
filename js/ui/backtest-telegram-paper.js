/**
 * ENCRYPTOS BACKTEST — ABA PAPER TRADE (BOT TELEGRAM) + ESCADA 0-4 + TELEMETRIA LIQUIDITY 24x7 + AUTÓPSIA 16D
 * Arquivo: js/ui/backtest-telegram-paper.js (v3.3.0)
 * Padrão IIFE Zero-Build • 100% Compatível com Safari iOS (iPhone) & Desktop
 *
 * Evolução aditiva sobre a v3.2.0 (mantendo 100% intactos Fechamento Manual + Autópsia IA 16D,
 * cálculo sobre $50 USD, Placar Vencedoras/Perdedoras, Seletor Manual 16D e Recuperação de Órfãos):
 * 1. Barra & Selo da Nova Escada (stageLadder 0–4):
 *    - [0] 100% Lote | [1] 🛡️ Escudo 0x0 (+35%) | [2] 💰 P1 25% (+75%)
 *    - [3] 💰💰 P2 25% (+150%) | [4] 🏛️ 50% Mega-Surf Estrutural (>+350%)
 *    Exibe em tempo real shieldPrice, liq1, liq2, remWeight (%) e barra de progresso em 5 estágios.
 * 2. Telemetria /encryptos_v5/liquidity_24x7.json direto no Card:
 *    - Exibe Bússola F_liq, Funding Rate (com alerta >= +0,045%), Parede Institucional mais próxima
 *      (ASK/BID, preço, distância % e volume USD) e Alerta visual de Vácuo / Spoofing no iPhone.
 * 3. Colunas Extras Auditáveis no .CSV + Controles Remotos Hot-Reload da Escada:
 *    - Mantém as 18 colunas originais na mesma ordem e adiciona no final 12 colunas auditáveis
 *      (Stage_Ladder, Stage_Label, Lote_Livre_Pct, Shield_0x0_Px, Liq1_P1_Px, Liq2_P2_Px, Parcial2_25,
 *      Realizado_Parciais_ROE, F_Liq, Funding_Pct, Parede_Prox, Alerta_Vacuo).
 */
(function () {
  'use strict';

  const VERSION = '3.3.0';
  const PANEL_ID = 'eq-tg-paper-panel-v3';
  const SWITCH_BAR_ID = 'eq-tg-paper-switchbar-v3';
  const STYLE_ID = 'eq-tg-paper-style-v3';
  const TOAST_HOST_ID = 'eq-tg-paper-toasts-v3';
  const MODAL_ID = 'eq-tg-paper-forensic-modal-v3';

  const DEFAULT_FB_URL = 'https://encryptos-cloud-default-rtdb.firebaseio.com';
  const DEFAULT_SB_URL = 'https://aenhisptimkzdhgbxdeg.supabase.co';
  const ROUNDTRIP_COST = 0.0015; // 0.10% Taker ida/volta + 0.05% slippage

  const LS_HISTORY_KEY = 'eq5_tg_paper_history_v3';
  const LS_LEGACY_HIST_KEYS = ['eq5_tg_paper_history_v2', 'eq5_tg_paper_history_v1', 'eq_tg_paper_history_v1'];
  const LS_KNOWN_WATCH_KEY = 'eq5_tg_paper_known_watching_v3';
  const LS_DISMISSED_ORPHANS_KEY = 'eq5_tg_paper_dismissed_orphans_v3';
  const LS_MARGIN_USD_KEY = 'eq5_tg_paper_margin_usd_v3';

  const VEC8_NAMES = [
    'OI_Fluxo',
    'LSR_Squeeze',
    'Compressao_R3_R5',
    'Salto_TPS_HFT',
    'Forca_vs_BTC',
    'RSI_Reversao',
    'OOS_Engine',
    'WinRate_Engine'
  ];

  // Ordem Canônica Inviolável dos 16 Índices de vec16 (Seção 6.1)
  const VEC16_NAMES = [
    '0. OI_Fluxo',
    '1. LSR_Squeeze',
    '2. Compressao_R3_R5',
    '3. Salto_TPS_HFT',
    '4. CVD_Agressor_4v',
    '5. Forca_vs_BTC',
    '6. Sweep_Reload_LPS',
    '7. Saida_Caixa_SOS',
    '8. Fechamento_AntiTrap',
    '9. Proximidade_Base_ATR',
    '10. Aceleracao_EXP_USD',
    '11. RSI_Saudavel',
    '12. Regime_BTC_Seguro',
    '13. Ima_vs_Vacuo_Liq',
    '14. Expansao_Volume',
    '15. Alinhamento_EMAs'
  ];

  const state = {
    activeTab: 'LAB', // 'LAB' | 'TG_PAPER'
    marginUsd: 50,
    watching: {},
    cloudHistory: [],
    localHistory: [],
    mergedHistory: [],
    cooldownBySym: {},
    orphanSymbols: [],
    mlModel: null,
    mlBrain16: null,
    liquidity24x7: {},
    liquidityUpdatedAt: 0,
    cloudCfg: {
      sideMode: 'BOTH',
      mtfEnabled: true,
      macroTf: '1h',
      entryTf: '5m',
      manageTf: '15m',
      maxStopPct: 4.5,
      shieldTriggerRoePct: 35,
      partialTakePct: 25,
      partialTriggerRoePct: 75,
      partial2TakePct: 25,
      partial2TriggerRoePct: 150,
      megaSurfRoePct: 350,
      minOiTrend: 1.2,
      maxOpenPositions: 6,
      mlMinProb: 46,
      enableReversals: true,
      autoTightenVacuum: false,
      mlEnabled: true
    },
    stdCoins: {},
    livePrices: {},
    ws: null,
    wsConnected: false,
    pollTimer: null,
    closingSyms: new Set(),
    openingBusy: false,
    training16Busy: false,
    historyFilter: 'ALL', // 'ALL' | 'WINNERS' | 'LOSERS' | 'BE'
    lastSyncTs: 0
  };

  /* =========================================================================
     1. UTILITÁRIOS SEGUROS (SAFARI iOS, FORMATAÇÃO, SUPABASE & FIREBASE REST)
     ========================================================================= */
  function lsGet(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function lsSet(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
      return true;
    } catch (_) {
      return false;
    }
  }

  function loadLocalHistoryCompat() {
    const main = lsGet(LS_HISTORY_KEY, []);
    const out = Array.isArray(main) ? main.slice() : [];
    for (const k of LS_LEGACY_HIST_KEYS) {
      const old = lsGet(k, []);
      if (Array.isArray(old) && old.length) {
        for (const item of old) out.push(item);
      }
    }
    return out;
  }

  function clamp(v, lo, hi) {
    const n = Number(v);
    if (!Number.isFinite(n)) return 0;
    return n < lo ? lo : (n > hi ? hi : n);
  }

  function num(v, fb = 0) {
    if (Array.isArray(v)) {
      if (!v.length) return fb;
      const last = v[v.length - 1];
      const n = parseFloat(Array.isArray(last) ? last[last.length - 1] : last);
      return Number.isFinite(n) ? n : fb;
    }
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : fb;
  }

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  }

  function fmtPx(p) {
    const n = Number(p);
    if (!Number.isFinite(n) || n <= 0) return '--';
    if (n >= 1000) return n.toFixed(2);
    if (n >= 10) return n.toFixed(3);
    if (n >= 1) return n.toFixed(4);
    return n.toFixed(5);
  }

  function fmtCompactUsd(v) {
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) return '--';
    if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
    if (n >= 1e3) return `$${(n / 1e3).toFixed(0)}K`;
    return `$${n.toFixed(0)}`;
  }

  function fmtSigned(v, dec = 2, suf = '') {
    const n = Number(v) || 0;
    return `${n >= 0 ? '+' : ''}${n.toFixed(dec)}${suf}`;
  }

  function fmtDateTime(ts) {
    const n = Number(ts);
    if (!Number.isFinite(n) || n <= 0) return '--';
    const ms = n < 1e12 ? n * 1000 : n;
    const d = new Date(ms);
    const pad = (x) => String(x).padStart(2, '0');
    return `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function normSymbol(raw) {
    let s = String(raw || '').toUpperCase().trim().replace(/[^A-Z0-9]/g, '');
    if (!s) return '';
    if (!/(USDT|USDC|BUSD|FDUSD)$/.test(s)) s += 'USDT';
    return /^[A-Z0-9]{5,22}$/.test(s) ? s : '';
  }

  function toast(msg, tone = 'great') {
    let host = document.getElementById(TOAST_HOST_ID);
    if (!host) {
      host = document.createElement('div');
      host.id = TOAST_HOST_ID;
      host.style.cssText = 'position:fixed;top:16px;right:16px;z-index:9999;display:flex;flex-direction:column;gap:8px;max-width:92vw;pointer-events:none;';
      document.body.appendChild(host);
    }
    const colors = {
      great: 'background:rgba(0,255,136,0.14);color:#00ff88;border:1px solid rgba(0,255,136,0.4);',
      good: 'background:rgba(34,197,94,0.14);color:#22c55e;border:1px solid rgba(34,197,94,0.4);',
      warn: 'background:rgba(249,115,22,0.16);color:#f97316;border:1px solid rgba(249,115,22,0.4);',
      bad: 'background:rgba(255,30,66,0.16);color:#ff1e42;border:1px solid rgba(255,30,66,0.4);'
    };
    const el = document.createElement('div');
    el.style.cssText = `pointer-events:auto;padding:9px 14px;border-radius:10px;font:600 12px Inter,system-ui,sans-serif;backdrop-filter:blur(12px);box-shadow:0 10px 28px rgba(0,0,0,0.45);${colors[tone] || colors.great}`;
    el.textContent = msg;
    host.appendChild(el);
    setTimeout(() => { try { el.remove(); } catch (_) {} }, 4200);
  }

  function getConnections() {
    const fb = lsGet('eq_cloud_sync_cfg_v1', {}) || {};
    let fbUrl = String(fb.url || fb.dbUrl || DEFAULT_FB_URL).trim().replace(/\/+$/, '');
    if (!/^https:\/\/[a-z0-9.-]+(firebaseio\.com|firebasedatabase\.app)/i.test(fbUrl)) {
      fbUrl = DEFAULT_FB_URL;
    }
    const fbSecret = String(fb.secret || fb.auth || '').trim();

    const sb = lsGet('eq_supabase_direct_cfg_v1', {}) || {};
    let sbUrl = String(sb.url || DEFAULT_SB_URL).trim();
    let sbKey = String(sb.key || '').trim();
    if (sbUrl.startsWith('sb_publishable_') || sbUrl.startsWith('sb_secret_') || sbUrl.startsWith('eyJ')) {
      if (!sbKey) sbKey = sbUrl;
      sbUrl = DEFAULT_SB_URL;
    }
    const m = sbUrl.match(/https:\/\/[a-z0-9-]+\.supabase\.co/i);
    sbUrl = m ? m[0].toLowerCase() : DEFAULT_SB_URL;

    return { fbUrl, fbSecret, sbUrl, sbKey };
  }

  async function fbReq(pathName, method = 'GET', bodyObj = undefined) {
    const { fbUrl, fbSecret } = getConnections();
    const clean = String(pathName || '').replace(/^\/+/, '');
    const authQ = fbSecret ? `?auth=${encodeURIComponent(fbSecret)}` : '';
    const url = `${fbUrl}/encryptos_v5/${clean}.json${authQ}`;
    try {
      const opts = { method, headers: { 'Content-Type': 'application/json' }, cache: 'no-store' };
      if (bodyObj !== undefined) opts.body = JSON.stringify(bodyObj);
      const res = await fetch(url, opts);
      if (!res.ok) return null;
      if (method === 'DELETE') return true;
      return await res.json();
    } catch (_) {
      return null;
    }
  }

  function buildSbHeaders(sbKey, extra) {
    const h = Object.assign({ apikey: sbKey }, extra || {});
    if (String(sbKey || '').startsWith('eyJ')) {
      h.Authorization = `Bearer ${sbKey}`;
    }
    return h;
  }

  /* =========================================================================
     2. ESCADA DE SURF 0–4 (stageLadder), TELEMETRIA LIQUIDITY_24x7 & PNL/ROE
     ========================================================================= */
  function getLadderThresholds(w) {
    const cfg = state.cloudCfg || {};
    const shieldRoe = num(w?.shieldRoePct ?? cfg.shieldTriggerRoePct ?? cfg.shieldRoePct ?? cfg.beTriggerRoePct, 35);
    const p1Roe = num(w?.p1RoePct ?? cfg.p1TriggerRoePct ?? cfg.partialTriggerRoePct, 75);
    const p2Roe = num(w?.p2RoePct ?? cfg.p2TriggerRoePct ?? cfg.partial2TriggerRoePct, 150);
    const megaRoe = num(w?.megaSurfRoePct ?? cfg.megaSurfRoePct, 350);
    const p1Pct = clamp(num(w?.p1TakePct ?? cfg.partialTakePct ?? cfg.p1TakePct, 25), 5, 60);
    const p2Pct = clamp(num(w?.p2TakePct ?? cfg.partial2TakePct ?? cfg.p2TakePct, 25), 5, 60);
    return { shieldRoe, p1Roe, p2Roe, megaRoe, p1Pct, p2Pct };
  }

  function calcRoeTargetPrice(entry, side, lev, targetRoePct) {
    if (!entry || entry <= 0) return 0;
    const movePct = (targetRoePct / Math.max(1, lev)) + (ROUNDTRIP_COST * 100);
    return side === 'SHORT'
      ? entry * (1 - movePct / 100)
      : entry * (1 + movePct / 100);
  }

  function resolveStageLadderMeta(w, side, entry, lev, currentLegRoePct) {
    const th = getLadderThresholds(w);
    const shieldPrice = num(w?.shieldPrice, 0) > 0
      ? num(w.shieldPrice, 0)
      : calcRoeTargetPrice(entry, side, lev, th.shieldRoe);
    const liq1 = num(w?.liq1, 0) > 0
      ? num(w.liq1, 0)
      : calcRoeTargetPrice(entry, side, lev, th.p1Roe);
    const liq2 = num(w?.liq2, 0) > 0
      ? num(w.liq2, 0)
      : calcRoeTargetPrice(entry, side, lev, th.p2Roe);

    const p2Taken = Boolean(w?.partial2Taken || w?.p2Taken || (Number(w?.stageLadder) >= 3));
    const p1Taken = Boolean(w?.partialTaken || w?.p1Taken || p2Taken || (Number(w?.stageLadder) >= 2));
    const beLocked = Boolean(w?.beLocked || w?.shieldLocked || p1Taken || (Number(w?.stageLadder) >= 1));

    let stage = 0;
    if (w && w.stageLadder !== undefined && w.stageLadder !== null && Number.isFinite(Number(w.stageLadder))) {
      stage = clamp(Math.round(Number(w.stageLadder)), 0, 4);
    } else if (w?.megaSurf || (p2Taken && currentLegRoePct >= th.megaRoe)) {
      stage = 4;
    } else if (p2Taken || (Number.isFinite(Number(w?.remWeight)) && Number(w.remWeight) <= 0.55)) {
      stage = 3;
    } else if (p1Taken || (Number.isFinite(Number(w?.remWeight)) && Number(w.remWeight) <= 0.80)) {
      stage = 2;
    } else if (beLocked) {
      stage = 1;
    }

    if (stage === 3 && currentLegRoePct >= th.megaRoe) {
      stage = 4;
    }

    const defaultRem = stage >= 3
      ? Math.max(0.1, (100 - th.p1Pct - th.p2Pct) / 100)
      : (stage === 2 ? Math.max(0.2, (100 - th.p1Pct) / 100) : 1.0);
    const remWeight = Number.isFinite(Number(w?.remWeight)) ? Number(w.remWeight) : defaultRem;
    const remPct = Math.round(remWeight * 100);

    const stageCatalog = [
      { stage: 0, short: 'S0 · 100% Lote', label: '100% Lote', badgeCls: 'eq-bdg-neutral' },
      { stage: 1, short: `S1 · 🛡️ 0x0 (+${th.shieldRoe}%)`, label: `🛡️ Escudo 0x0 (+${th.shieldRoe}%)`, badgeCls: 'eq-bdg-good' },
      { stage: 2, short: `S2 · 💰 P1 ${th.p1Pct}% (+${th.p1Roe}%)`, label: `💰 P1 ${th.p1Pct}% (+${th.p1Roe}%)`, badgeCls: 'eq-bdg-great' },
      { stage: 3, short: `S3 · 💰💰 P2 ${th.p2Pct}% (+${th.p2Roe}%)`, label: `💰💰 P2 ${th.p2Pct}% (+${th.p2Roe}%)`, badgeCls: 'eq-bdg-great' },
      { stage: 4, short: `S4 · 🏛️ ${remPct}% Mega-Surf`, label: `🏛️ ${remPct}% Mega-Surf Estrutural (>+${th.megaRoe}%)`, badgeCls: 'eq-bdg-great' }
    ];

    const meta = stageCatalog[stage] || stageCatalog[0];
    return {
      stage,
      label: meta.label,
      shortLabel: meta.short,
      badgeCls: meta.badgeCls,
      shieldPrice,
      liq1,
      liq2,
      remWeight,
      remPct,
      p1Taken,
      p2Taken,
      beLocked,
      thresholds: th
    };
  }

  /**
   * Extrai telemetria normalizada de /encryptos_v5/liquidity_24x7.json para um símbolo
   */
  function getCoinLiquidityTelemetry(sym, side, px, w) {
    const root = state.liquidity24x7 || {};
    const container = root.coins || root.symbols || root.data || root;
    const raw = (container && typeof container === 'object') ? container[sym] : null;

    if (!raw || typeof raw !== 'object') {
      const vacFallback = Boolean(w?.vacWarned);
      return {
        available: false,
        fLiq: null,
        fLiqText: '--',
        fLiqCls: 'eq-sem-neutral',
        fundingPct: null,
        fundingText: '--',
        fundingDanger: false,
        wallText: 'Sem leitura 24x7',
        wallSide: '',
        wallPrice: 0,
        wallUsd: 0,
        wallDistPct: null,
        vacuumAlert: vacFallback,
        vacuumLabel: vacFallback ? '⚠️ VÁCUO / EXAUSTÃO' : '',
        spoofing: false
      };
    }

    // 1. Bússola F_liq
    const rawFLiq = num(raw.fLiq ?? raw.fliq ?? raw.f_liq ?? raw.liqCompass ?? raw.favorability ?? raw.magnetRatio, NaN);
    const hasFLiq = Number.isFinite(rawFLiq) && rawFLiq > 0;
    let fLiqCls = 'eq-sem-neutral';
    if (hasFLiq) {
      if (side === 'SHORT') {
        fLiqCls = rawFLiq <= 0.80 ? 'eq-sem-great' : (rawFLiq <= 0.98 ? 'eq-sem-good' : (rawFLiq >= 1.25 ? 'eq-sem-warn' : 'eq-sem-neutral'));
      } else {
        fLiqCls = rawFLiq >= 1.25 ? 'eq-sem-great' : (rawFLiq >= 1.02 ? 'eq-sem-good' : (rawFLiq < 0.78 ? 'eq-sem-warn' : 'eq-sem-neutral'));
      }
    }

    // 2. Funding Rate (suporta decimal 0.0001 -> +0.0100% ou percentual já multiplicado)
    const rawFr = num(raw.fundingRate ?? raw.funding ?? raw.fr ?? raw.funding_rate, NaN);
    let fundingPct = null;
    let fundingText = '--';
    let fundingDanger = false;
    if (Number.isFinite(rawFr)) {
      fundingPct = Math.abs(rawFr) <= 0.05 ? rawFr * 100 : rawFr;
      fundingText = `${fundingPct >= 0 ? '+' : ''}${fundingPct.toFixed(4)}%`;
      if (side === 'LONG' && fundingPct >= 0.045) fundingDanger = true;
      if (side === 'SHORT' && fundingPct <= -0.045) fundingDanger = true;
    }

    // 3. Parede Institucional Mais Próxima
    let wallObj = raw.nearestWall || raw.closestWall || null;
    if (!wallObj) {
      const pool = []
        .concat(Array.isArray(raw.walls) ? raw.walls : [])
        .concat(Array.isArray(raw.askWalls) ? raw.askWalls.map((x) => Object.assign({ side: 'ASK' }, x)) : [])
        .concat(Array.isArray(raw.bidWalls) ? raw.bidWalls.map((x) => Object.assign({ side: 'BID' }, x)) : []);
      if (raw.topAskWall && typeof raw.topAskWall === 'object') pool.push(Object.assign({ side: 'ASK' }, raw.topAskWall));
      if (raw.topBidWall && typeof raw.topBidWall === 'object') pool.push(Object.assign({ side: 'BID' }, raw.topBidWall));

      const refPx = px > 0 ? px : num(raw.price, 0);
      let bestDist = Infinity;
      for (const cand of pool) {
        const wp = num(cand?.price ?? cand?.px ?? cand?.[0], 0);
        if (wp <= 0) continue;
        const d = refPx > 0 ? Math.abs((wp - refPx) / refPx) * 100 : num(cand?.distPct, 99);
        if (d < bestDist) {
          bestDist = d;
          wallObj = cand;
        }
      }
    }

    let wallText = 'Corredor Livre';
    let wallSide = '';
    let wallPrice = 0;
    let wallUsd = 0;
    let wallDistPct = null;

    if (wallObj && typeof wallObj === 'object') {
      wallPrice = num(wallObj.price ?? wallObj.px ?? wallObj[0], 0);
      wallUsd = num(wallObj.usd ?? wallObj.sizeUsd ?? wallObj.notional ?? wallObj.volUsd ?? wallObj.valueUsd ?? wallObj[1], 0);
      const refPx = px > 0 ? px : num(raw.price, 0);
      wallSide = String(wallObj.side || (refPx > 0 && wallPrice >= refPx ? 'ASK' : 'BID')).toUpperCase();
      wallDistPct = (refPx > 0 && wallPrice > 0)
        ? ((wallPrice - refPx) / refPx) * 100
        : num(wallObj.distPct, null);
      const distStr = wallDistPct !== null && Number.isFinite(wallDistPct) ? ` (${fmtSigned(wallDistPct, 1, '%')})` : '';
      const usdStr = wallUsd > 0 ? ` · ${fmtCompactUsd(wallUsd)}` : '';
      wallText = wallPrice > 0 ? `${wallSide} $${fmtPx(wallPrice)}${distStr}${usdStr}` : 'Corredor Livre';
    } else if (typeof raw.nearestWallText === 'string' && raw.nearestWallText.trim()) {
      wallText = raw.nearestWallText.trim();
    }

    // 4. Alerta de Vácuo & Spoofing
    const rawVac = Boolean(
      w?.vacWarned ||
      raw.vacuumAlert ||
      raw.isVacuum ||
      (side === 'LONG' && (raw.vacuumAbove || (hasFLiq && rawFLiq < 0.75))) ||
      (side === 'SHORT' && (raw.vacuumBelow || (hasFLiq && rawFLiq > 1.35)))
    );
    const spoofing = Boolean(raw.spoofingWarning || raw.spoofing || raw.spoofAlert);

    return {
      available: true,
      fLiq: hasFLiq ? Number(rawFLiq.toFixed(2)) : null,
      fLiqText: hasFLiq ? rawFLiq.toFixed(2) : '--',
      fLiqCls,
      fundingPct: fundingPct !== null ? Number(fundingPct.toFixed(4)) : null,
      fundingText,
      fundingDanger,
      wallText,
      wallSide,
      wallPrice,
      wallUsd,
      wallDistPct: wallDistPct !== null && Number.isFinite(wallDistPct) ? Number(wallDistPct.toFixed(2)) : null,
      vacuumAlert: rawVac,
      vacuumLabel: rawVac ? '⚠️ VÁCUO LIQUIDEZ' : '',
      spoofing
    };
  }

  function classifyTradeOutcome(roePct, mfePct) {
    const roe = Number(roePct) || 0;
    const mfe = Number(mfePct) || 0;
    if (roe >= 25 || (roe > 0 && mfe >= 6.0)) return 'MEGA_WIN';
    if (roe > 0.25) return 'WIN';
    if (roe < -0.25) return 'LOSS_TRAP';
    return 'BE_SCRATCH';
  }

  function isWinnerTrade(rec) {
    const roe = Number(rec?.roePct) || 0;
    return roe > 0.25 || rec?.mlOutcome === 'WIN' || rec?.mlOutcome === 'MEGA_WIN';
  }

  function isLoserTrade(rec) {
    const roe = Number(rec?.roePct) || 0;
    return roe < -0.25 || rec?.mlOutcome === 'LOSS_TRAP';
  }

  function computeLiveTradeMetrics(sym, w) {
    const entry = num(w?.entry, 0);
    const px = num(state.livePrices[sym], num(state.stdCoins[sym]?.price, entry));
    const lev = Math.max(1, num(w?.leverage, 10));
    const side = String(w?.side || 'LONG').toUpperCase() === 'SHORT' ? 'SHORT' : 'LONG';

    const rawPct = entry > 0
      ? (side === 'SHORT' ? ((entry - px) / entry) * 100 : ((px - entry) / entry) * 100)
      : 0;
    const remRoePct = (rawPct - (ROUNDTRIP_COST * 100)) * lev;
    const ladder = resolveStageLadderMeta(w, side, entry, lev, remRoePct);
    const remWeight = ladder.remWeight;
    const realizedRoePct = num(w?.realizedRoePct, 0);
    const totalRoePct = realizedRoePct + (remWeight * remRoePct);
    const netPct = totalRoePct / lev;
    const pnlUsd = (state.marginUsd * totalRoePct) / 100;

    const mfePct = Math.max(num(w?.mfePct, 0), rawPct);
    const maePct = Math.min(num(w?.maePct, 0), rawPct);
    const liqTelemetry = getCoinLiquidityTelemetry(sym, side, px, w);

    return {
      px,
      entry,
      lev,
      side,
      rawPct,
      remRoePct,
      remWeight,
      realizedRoePct,
      totalRoePct,
      netPct,
      pnlUsd,
      mfePct,
      maePct,
      ladder,
      liqTelemetry
    };
  }

  /* =========================================================================
     3. FEED RESILIENTE DE CANDLES (5m / 15m / 1h) + RECONSTRUÇÃO CAUSAL 16D
        Zero Look-Ahead Bias: vec16 da entrada usa APENAS velas <= openedSec!
     ========================================================================= */
  function parseSymScale(symbol) {
    const sym = normSymbol(symbol);
    const baseRaw = sym.replace(/USDT$/, '');
    const m = baseRaw.match(/^(1000000|10000|1000)(.+)$/);
    return {
      sym,
      baseRaw,
      cleanBase: m ? m[2] : baseRaw,
      mult: m ? Number(m[1]) : 1
    };
  }

  async function fetchKlinesPublic(symbol, tf, limit = 160) {
    const { sym, baseRaw, cleanBase, mult } = parseSymScale(symbol);
    const minRows = tf === '1h' ? 24 : 35;

    const bTargets = mult > 1
      ? [
          { url: `https://fapi.binance.com/fapi/v1/klines?symbol=${sym}&interval=${tf}&limit=${limit}`, scale: 1 },
          { url: `https://data-api.binance.vision/api/v3/klines?symbol=${sym}&interval=${tf}&limit=${limit}`, scale: 1 },
          { url: `https://data-api.binance.vision/api/v3/klines?symbol=${cleanBase}USDT&interval=${tf}&limit=${limit}`, scale: mult }
        ]
      : [
          { url: `https://data-api.binance.vision/api/v3/klines?symbol=${sym}&interval=${tf}&limit=${limit}`, scale: 1 },
          { url: `https://fapi.binance.com/fapi/v1/klines?symbol=${sym}&interval=${tf}&limit=${limit}`, scale: 1 }
        ];

    for (const t of bTargets) {
      try {
        const res = await fetch(t.url);
        if (res.ok) {
          const arr = await res.json();
          if (Array.isArray(arr) && arr.length >= minRows) {
            return arr.map((k) => ({
              time: Math.floor(Number(k[0]) / 1000),
              open: parseFloat(k[1]) * t.scale,
              high: parseFloat(k[2]) * t.scale,
              low: parseFloat(k[3]) * t.scale,
              close: parseFloat(k[4]) * t.scale,
              volume: parseFloat(k[5]) || 0,
              quoteVolume: parseFloat(k[7]) || 0,
              takerBuyVol: parseFloat(k[9]) || ((parseFloat(k[5]) || 0) * (parseFloat(k[4]) >= parseFloat(k[1]) ? 0.56 : 0.44))
            }));
          }
        }
      } catch (_) {}
    }

    const barMap = { '5m': '5m', '15m': '15m', '1h': '1H' };
    const okxTargets = mult > 1
      ? [{ b: baseRaw, scale: 1 }, { b: cleanBase, scale: mult }]
      : [{ b: baseRaw, scale: 1 }];
    for (const t of okxTargets) {
      try {
        const res = await fetch(`https://www.okx.com/api/v5/market/candles?instId=${t.b}-USDT-SWAP&bar=${barMap[tf] || '15m'}&limit=${Math.min(limit, 200)}`);
        if (res.ok) {
          const d = await res.json();
          if (Array.isArray(d?.data) && d.data.length >= minRows) {
            return d.data.slice().reverse().map((k) => {
              const o = parseFloat(k[1]) * t.scale;
              const h = parseFloat(k[2]) * t.scale;
              const l = parseFloat(k[3]) * t.scale;
              const c = parseFloat(k[4]) * t.scale;
              const v = parseFloat(k[5]) || 1;
              return {
                time: Math.floor(Number(k[0]) / 1000),
                open: o, high: h, low: l, close: c, volume: v,
                quoteVolume: v * c,
                takerBuyVol: v * (c >= o ? 0.56 : 0.44)
              };
            });
          }
        }
      } catch (_) {}
    }

    const ivMap = { '5m': '5', '15m': '15', '1h': '60' };
    try {
      const res = await fetch(`https://api.bybit.com/v5/market/kline?category=linear&symbol=${sym}&interval=${ivMap[tf] || '15'}&limit=${Math.min(limit, 200)}`);
      if (res.ok) {
        const d = await res.json();
        const list = d?.result?.list;
        if (Array.isArray(list) && list.length >= minRows) {
          return list.slice().reverse().map((k) => {
            const o = parseFloat(k[1]);
            const h = parseFloat(k[2]);
            const l = parseFloat(k[3]);
            const c = parseFloat(k[4]);
            const v = parseFloat(k[5]) || 1;
            return {
              time: Math.floor(Number(k[0]) / 1000),
              open: o, high: h, low: l, close: c, volume: v,
              quoteVolume: parseFloat(k[6]) || (v * c),
              takerBuyVol: v * (c >= o ? 0.56 : 0.44)
            };
          });
        }
      }
    } catch (_) {}

    return [];
  }

  function calcEma(vals, period) {
    if (!vals.length) return [];
    const k = 2 / (period + 1);
    const out = [vals[0]];
    for (let i = 1; i < vals.length; i++) {
      out.push(vals[i] * k + out[i - 1] * (1 - k));
    }
    return out;
  }

  function calcRsiLast(closes, period = 14) {
    if (!Array.isArray(closes) || closes.length < period + 1) return 52;
    let gains = 0;
    let losses = 0;
    for (let i = closes.length - period; i < closes.length; i++) {
      const diff = closes[i] - closes[i - 1];
      if (diff >= 0) gains += diff;
      else losses -= diff;
    }
    if (losses <= 1e-12) return 75;
    const rs = (gains / period) / (losses / period);
    return 100 - (100 / (1 + rs));
  }

  function reconstructEntryVectorsAndContext(side, entrySnapshot, entryCandles, btcEntryCandles) {
    const isLong = side !== 'SHORT';
    const dir = isLong ? 1 : -1;
    const cObj = entrySnapshot || {};
    const sym = String(cObj.symbol || '');
    const liqNow = sym ? getCoinLiquidityTelemetry(sym, side, num(cObj.price, 0), null) : null;

    let engineVec16 = null;
    try {
      const eng = window.EncryptosBacktestEngine;
      if (eng && typeof eng.buildFeatureMatrix === 'function' && entryCandles.length >= 40) {
        const feats = eng.buildFeatureMatrix({
          symbol: sym || 'UNKNOWN',
          tf: '15m',
          candles: entryCandles,
          btcCandles: btcEntryCandles,
          oiPoints: [],
          lsrPoints: [],
          fundingRate: liqNow && liqNow.fundingPct !== null ? (liqNow.fundingPct / 100) : 0,
          eassetsSnapshot: cObj,
          timelineRows: []
        });
        const lastF = Array.isArray(feats) && feats.length ? feats[feats.length - 1] : null;
        if (lastF && Array.isArray(lastF.vec16) && lastF.vec16.length === 16) {
          engineVec16 = lastF.vec16.map((v) => Number(clamp(v, -1, 1).toFixed(4)));
        } else if (window.EncryptosVec16 && typeof window.EncryptosVec16.buildCanonicalVec16 === 'function' && lastF) {
          const v = window.EncryptosVec16.buildCanonicalVec16(lastF, side);
          if (Array.isArray(v) && v.length === 16) {
            engineVec16 = v.map((x) => Number(clamp(x, -1, 1).toFixed(4)));
          }
        }
      }
    } catch (_) {}

    const oi5 = num(cObj['oi_trend:5m'] ?? cObj.oiTr5 ?? cObj.oi_trend, 0);
    const oi4h = num(cObj['oi_trend:4h'] ?? cObj.oiTr4h, 0);
    const lsrVal = num(cObj['lsr:5m'] ?? cObj.lsr5 ?? cObj.lsr, 1.1);
    const lsrTr5 = num(cObj['lsr_trend:5m'] ?? cObj.lsrTr5 ?? cObj.lsr_trend, 0);
    const rngMax = Math.max(
      num(cObj['range_level:5m'] ?? cObj.rng5, 0),
      num(cObj['range_level:15m'] ?? cObj.rng15, 0),
      num(cObj['range_level:1h'] ?? cObj.rng1h, 0),
      num(cObj['range_level:4h'] ?? cObj.rng4h, 0)
    );
    const tps1 = num(cObj['trades_second:1m'] ?? cObj.tps1 ?? cObj.trades_second, 0);
    const tps30 = num(cObj['trades_second:30m'] ?? cObj['trades_second:5m'] ?? cObj.tps30, 1);
    const tpsRatio = tps1 > 0 ? tps1 / Math.max(0.5, tps30) : 1.0;
    const eb5 = num(cObj['exp_btc:5m'] ?? cObj.eb5 ?? cObj.exp_btc, 0);
    const eb1h = num(cObj['exp_btc:1h'] ?? cObj.eb1h, 0);
    const e5 = num(cObj['exp:5m'] ?? cObj.e5 ?? cObj.exp, 0);

    const closes = entryCandles.map((c) => c.close);
    const rsiCalc = closes.length >= 15 ? calcRsiLast(closes, 14) : num(cObj['rsi:5m'] ?? cObj.rsi5, 53);
    const rsi5 = num(cObj['rsi:5m'] ?? cObj.rsi5, rsiCalc);

    let cvd4 = 0;
    let volRatio = 1.0;
    let sweepScore = 0;
    let sosScore = 0;
    let antiTrapWick = 0.4;
    let baseAtrScore = 0.3;
    let liqCorridorScore = 0.35;
    let emaAlignScore = 0;
    let relBtcCandle = 0;

    if (entryCandles.length >= 22) {
      const last = entryCandles[entryCandles.length - 1];
      const prev4 = entryCandles.slice(-4);
      let buySum = 0;
      let totSum = 0;
      for (const k of prev4) {
        buySum += num(k.takerBuyVol, k.volume * 0.5);
        totSum += Math.max(1e-9, k.volume);
      }
      const deltaFrac = ((buySum / Math.max(1e-9, totSum)) - 0.5) * 4.0;
      cvd4 = clamp(deltaFrac * dir, -1, 1);

      const prev16 = entryCandles.slice(-17, -1);
      const avgVol = prev16.reduce((a, b) => a + b.volume, 0) / Math.max(1, prev16.length);
      volRatio = avgVol > 0 ? last.volume / avgVol : 1.0;

      const atr = prev16.reduce((a, b) => a + (b.high - b.low), 0) / Math.max(1, prev16.length);
      const boxHigh = Math.max(...prev16.map((b) => b.high));
      const boxLow = Math.min(...prev16.map((b) => b.low));
      const fullRng = Math.max(1e-12, last.high - last.low);
      const bodyFrac = Math.abs(last.close - last.open) / fullRng;
      const upperWick = (last.high - Math.max(last.open, last.close)) / fullRng;
      const lowerWick = (Math.min(last.open, last.close) - last.low) / fullRng;

      if (isLong) {
        sweepScore = lowerWick >= 0.35 ? 0.65 : (last.low <= boxLow * 1.003 && last.close > boxLow ? 0.75 : 0.15);
        sosScore = (last.close >= boxHigh * 0.998 && bodyFrac >= 0.55) ? 0.8 : clamp((bodyFrac - 0.35) * 1.6, -0.6, 0.7);
      } else {
        sweepScore = upperWick >= 0.35 ? 0.65 : (last.high >= boxHigh * 0.997 && last.close < boxHigh ? 0.75 : 0.15);
        sosScore = (last.close <= boxLow * 1.002 && bodyFrac >= 0.55) ? 0.8 : clamp((bodyFrac - 0.35) * 1.6, -0.6, 0.7);
      }

      const rejWick = isLong ? upperWick : lowerWick;
      antiTrapWick = rejWick > 0.42 ? clamp(-((rejWick - 0.42) * 3.0), -1, -0.1) : clamp(0.85 - rejWick * 1.5, 0, 1);

      const distBaseAtr = atr > 0
        ? (isLong ? (last.close - boxLow) / atr : (boxHigh - last.close) / atr)
        : 1.5;
      baseAtrScore = clamp(1.0 - (distBaseAtr / 4.5), -1, 1);

      const roomPct = isLong
        ? ((boxHigh * 1.025 - last.close) / Math.max(1e-9, last.close)) * 100
        : ((last.close - boxLow * 0.975) / Math.max(1e-9, last.close)) * 100;
      liqCorridorScore = clamp((roomPct - 0.6) / 3.0, -1, 1);

      const e9 = calcEma(closes, 9);
      const e21 = calcEma(closes, 21);
      const e50 = calcEma(closes, Math.min(50, closes.length));
      const idx = closes.length - 1;
      let align = 0;
      if (e9[idx] > e21[idx]) align += 0.5; else align -= 0.5;
      if (e21[idx] > e50[idx]) align += 0.5; else align -= 0.5;
      emaAlignScore = clamp(align * dir, -1, 1);

      if (btcEntryCandles.length >= 6) {
        const cRet = ((last.close - entryCandles[entryCandles.length - 5].close) / entryCandles[entryCandles.length - 5].close) * 100;
        const bLast = btcEntryCandles[btcEntryCandles.length - 1].close;
        const bPrev = btcEntryCandles[btcEntryCandles.length - 5].close;
        const bRet = bPrev > 0 ? ((bLast - bPrev) / bPrev) * 100 : 0;
        relBtcCandle = cRet - bRet;
      }
    }

    if (liqNow && liqNow.fLiq !== null) {
      liqCorridorScore = isLong
        ? clamp((liqNow.fLiq - 1.0) * 1.4, -1, 1)
        : clamp((1.0 - liqNow.fLiq) * 1.4, -1, 1);
    }

    const effEb5 = Math.abs(eb5) > 0.01 ? eb5 : relBtcCandle;
    const effExp = Math.abs(e5) > 0.01 ? e5 : effEb5;

    const btcObj = state.stdCoins.BTCUSDT || {};
    const btcRsi5 = num(btcObj['rsi:5m'] ?? btcObj.rsi5, 55);
    let btcSafe = isLong ? (btcRsi5 <= 73 ? 0.55 : -0.55) : (btcRsi5 >= 27 ? 0.55 : -0.55);
    if (liqNow && liqNow.fundingDanger) btcSafe = -0.85;

    const vec16 = engineVec16 || [
      isLong ? clamp((oi5 - 1.5) / 15.0, -1, 1) : clamp((-oi5 - 1.0) / 14.0, -1, 1),
      isLong
        ? clamp((-lsrTr5 / 5.0) + (lsrVal < 1.45 ? 0.3 : -0.25), -1, 1)
        : clamp(((lsrVal - 1.80) * 1.3) + (lsrTr5 > 0 ? 0.25 : -0.15), -1, 1),
      clamp((rngMax - 2.0) / 3.0, -0.6, 1),
      clamp((tpsRatio - 1.0) / 0.9, -0.6, 1),
      cvd4,
      clamp((effEb5 * dir) / 5.0, -1, 1),
      sweepScore,
      sosScore,
      antiTrapWick,
      baseAtrScore,
      clamp((effExp * dir) / 6.0, -1, 1),
      isLong
        ? (rsi5 > 73 ? -0.85 : clamp(1.0 - Math.abs(rsi5 - 57) / 22.0, -1, 1))
        : (rsi5 < 27 ? -0.85 : clamp(1.0 - Math.abs(rsi5 - 45) / 22.0, -1, 1)),
      btcSafe,
      liqCorridorScore,
      clamp((volRatio - 1.0) / 1.8, -0.7, 1),
      emaAlignScore
    ].map((x) => Number(clamp(x, -1, 1).toFixed(4)));

    const vec8 = [
      vec16[0],
      vec16[1],
      vec16[2],
      vec16[3],
      vec16[5],
      vec16[11],
      0.25,
      0.25
    ].map((x) => Number(clamp(x, -1, 1).toFixed(3)));

    return {
      vec16,
      vec8,
      snapshotSummary: {
        oi5: Number(oi5.toFixed(2)),
        oi4h: Number(oi4h.toFixed(2)),
        lsr5: Number(lsrVal.toFixed(2)),
        lsrTr5: Number(lsrTr5.toFixed(2)),
        rngMax,
        tps1: Number(tps1.toFixed(1)),
        tpsRatio: Number(tpsRatio.toFixed(2)),
        eb5: Number(effEb5.toFixed(2)),
        eb1h: Number(eb1h.toFixed(2)),
        rsi5: Number(rsi5.toFixed(1)),
        volRatio: Number(volRatio.toFixed(2)),
        cvdScore: Number(cvd4.toFixed(2)),
        fLiq: liqNow ? liqNow.fLiq : null,
        fundingPct: liqNow ? liqNow.fundingPct : null
      }
    };
  }

  function analyzeTradeTrajectory(side, entryPx, exitPx, openedSec, closedSec, candles5m, btc5m, prevMfe, prevMae) {
    const isLong = side !== 'SHORT';
    const windowBars = candles5m.filter((c) => c.time >= (openedSec - 300) && c.time <= (closedSec + 300));
    let mfePct = Math.max(0, num(prevMfe, 0));
    let maePct = Math.min(0, num(prevMae, 0));
    let peakTimeSec = openedSec;
    let barsToBe = null;
    let buyVol = 0;
    let totalVol = 0;

    if (entryPx > 0 && windowBars.length > 0) {
      windowBars.forEach((b, idx) => {
        const favPct = isLong ? ((b.high - entryPx) / entryPx) * 100 : ((entryPx - b.low) / entryPx) * 100;
        const advPct = isLong ? ((b.low - entryPx) / entryPx) * 100 : ((entryPx - b.high) / entryPx) * 100;
        if (favPct > mfePct) {
          mfePct = favPct;
          peakTimeSec = b.time;
        }
        if (advPct < maePct) {
          maePct = advPct;
        }
        if (barsToBe === null && favPct >= 2.0) {
          barsToBe = idx + 1;
        }
        buyVol += num(b.takerBuyVol, b.volume * 0.5);
        totalVol += Math.max(1e-9, b.volume);
      });
    } else if (entryPx > 0 && exitPx > 0) {
      const fin = isLong ? ((exitPx - entryPx) / entryPx) * 100 : ((entryPx - exitPx) / entryPx) * 100;
      mfePct = Math.max(mfePct, fin);
      maePct = Math.min(maePct, fin);
    }

    let btcDeltaPct = 0;
    const btcWin = btc5m.filter((c) => c.time >= (openedSec - 300) && c.time <= (closedSec + 300));
    if (btcWin.length >= 2 && btcWin[0].open > 0) {
      btcDeltaPct = ((btcWin[btcWin.length - 1].close - btcWin[0].open) / btcWin[0].open) * 100;
    }

    const holdMin = Math.max(1, Math.round((closedSec - openedSec) / 60));
    const takerBuySharePct = totalVol > 0 ? (buyVol / totalVol) * 100 : 50;
    const rawFinalPct = entryPx > 0
      ? (isLong ? ((exitPx - entryPx) / entryPx) * 100 : ((entryPx - exitPx) / entryPx) * 100)
      : 0;

    let diagnosis = 'Operação encerrada dentro do plano.';
    if (mfePct >= 6.0 && rawFinalPct >= 2.5) {
      diagnosis = `Mega-Expansão capturada (+${mfePct.toFixed(2)}% de pico em ${holdMin}m, agressão compradora ${takerBuySharePct.toFixed(0)}%).`;
    } else if (rawFinalPct > 0.3 && mfePct > rawFinalPct * 2.2 && mfePct >= 3.0) {
      diagnosis = `Gain garantido (+${rawFinalPct.toFixed(2)}%), mas devolveu parte do pico de +${mfePct.toFixed(2)}% (exaustão pós-topo).`;
    } else if (rawFinalPct <= -0.3 && mfePct >= 1.8) {
      diagnosis = `Teve +${mfePct.toFixed(2)}% a favor antes de reverter para perda (${rawFinalPct.toFixed(2)}%) — faltou proteção/vácuo.`;
    } else if (rawFinalPct <= -0.3 && mfePct < 0.6) {
      diagnosis = `Armadilha / Trap na largada (nunca andou acima de +0,6%, calor de ${maePct.toFixed(2)}%, BTC ${fmtSigned(btcDeltaPct, 2, '%')}).`;
    } else if (Math.abs(rawFinalPct) <= 0.3) {
      diagnosis = `Saída protegida no 0x0 pós-custos após pico de +${mfePct.toFixed(2)}% e calor de ${maePct.toFixed(2)}%.`;
    }

    return {
      mfePct: Number(mfePct.toFixed(3)),
      maePct: Number(maePct.toFixed(3)),
      holdMin,
      barsToBe,
      minToPeak: Math.max(0, Math.round((peakTimeSec - openedSec) / 60)),
      takerBuySharePct: Number(takerBuySharePct.toFixed(1)),
      btcDeltaPct: Number(btcDeltaPct.toFixed(2)),
      barsAnalyzed: windowBars.length,
      diagnosis
    };
  }

  /* =========================================================================
     4. MACHINE LEARNING ONLINE (8D) + TREINADOR SGD 16D DA IA DE ENTRADAS
     ========================================================================= */
  function createDefaultSideBucket() {
    return {
      samples: 0,
      wins: 0,
      megaWins: 0,
      losses: 0,
      breakevens: 0,
      lossStreak: 0,
      totalRoePct: 0,
      bias: 0.15,
      weights: [0.55, 0.35, 0.40, 0.45, 0.45, 0.30, 0.50, 0.40],
      updatedAt: 0
    };
  }

  function ensureMlModel(raw) {
    const m = (raw && typeof raw === 'object') ? raw : {};
    const norm = (s) => {
      const base = createDefaultSideBucket();
      const out = Object.assign(base, (s && typeof s === 'object') ? s : {});
      if (!Array.isArray(out.weights) || out.weights.length !== VEC8_NAMES.length) {
        out.weights = base.weights.slice();
      }
      return out;
    };
    return {
      version: VERSION,
      featureNames: VEC8_NAMES,
      long: norm(m.long),
      short: norm(m.short),
      symbolMemory: (m.symbolMemory && typeof m.symbolMemory === 'object') ? m.symbolMemory : {},
      trainedTradeIds: (m.trainedTradeIds && typeof m.trainedTradeIds === 'object') ? m.trainedTradeIds : {}
    };
  }

  function applyClosedTradeToOnlineMl(mlModel, tradeRec) {
    if (!mlModel || !tradeRec) return 'BE_SCRATCH';
    const tradeId = String(tradeRec.id || `${tradeRec.symbol}_${tradeRec.closedAt || Date.now()}`);
    const outcome = classifyTradeOutcome(tradeRec.roePct, tradeRec.mfePct);

    if (mlModel.trainedTradeIds[tradeId]) {
      return outcome;
    }
    mlModel.trainedTradeIds[tradeId] = Date.now();

    const sideKey = String(tradeRec.side || 'LONG').toUpperCase() === 'SHORT' ? 'short' : 'long';
    const bucket = mlModel[sideKey];
    const roe = Number(tradeRec.roePct) || 0;

    let y = null;
    let lr = 0.09;

    if (outcome === 'MEGA_WIN') {
      y = 1.0; lr = 0.14;
      bucket.wins += 1;
      bucket.megaWins += 1;
      bucket.lossStreak = 0;
    } else if (outcome === 'WIN') {
      y = 1.0; lr = 0.10;
      bucket.wins += 1;
      bucket.lossStreak = 0;
    } else if (outcome === 'LOSS_TRAP') {
      y = 0.0; lr = 0.12;
      bucket.losses += 1;
      bucket.lossStreak = (bucket.lossStreak || 0) + 1;
    } else {
      bucket.breakevens += 1;
    }

    bucket.totalRoePct = Number(((bucket.totalRoePct || 0) + roe).toFixed(2));
    bucket.updatedAt = Date.now();

    const vec8 = Array.isArray(tradeRec.vec8) && tradeRec.vec8.length === VEC8_NAMES.length
      ? tradeRec.vec8
      : [0, 0, 0, 0, 0, 0, 0, 0];

    if (y !== null) {
      let z = Number(bucket.bias) || 0;
      for (let i = 0; i < VEC8_NAMES.length; i++) z += (Number(vec8[i]) || 0) * (Number(bucket.weights[i]) || 0);
      const pred = 1 / (1 + Math.exp(-clamp(z, -6, 6)));
      const err = y - pred;
      bucket.bias = Number(clamp(bucket.bias + lr * err * 0.5, -1.5, 1.5).toFixed(4));
      for (let i = 0; i < VEC8_NAMES.length; i++) {
        const nextW = bucket.weights[i] + lr * err * (Number(vec8[i]) || 0) - 0.008 * (bucket.weights[i] - 0.35);
        bucket.weights[i] = Number(clamp(nextW, -0.6, 2.4).toFixed(4));
      }
      bucket.samples += 1;

      const prevMem = mlModel.symbolMemory[tradeRec.symbol] || { wins: 0, losses: 0, lastTs: 0 };
      if (y === 1.0) prevMem.wins += 1;
      else prevMem.losses += 1;
      prevMem.lastTs = Date.now();
      mlModel.symbolMemory[tradeRec.symbol] = prevMem;
    }

    return outcome;
  }

  function reconcileMlScoreboardFromHistory() {
    if (!state.mlModel) state.mlModel = ensureMlModel(null);
    let dirty = false;
    for (const rec of state.mergedHistory) {
      if (!rec || !rec.id) continue;
      if (!state.mlModel.trainedTradeIds[rec.id]) {
        applyClosedTradeToOnlineMl(state.mlModel, rec);
        dirty = true;
      }
    }
    for (const side of ['LONG', 'SHORT']) {
      const key = side === 'SHORT' ? 'short' : 'long';
      const list = state.mergedHistory.filter((h) => String(h.side || 'LONG').toUpperCase() === side);
      if (list.length > 0) {
        const wCount = list.filter(isWinnerTrade).length;
        const lCount = list.filter(isLoserTrade).length;
        const mCount = list.filter((h) => classifyTradeOutcome(h.roePct, h.mfePct) === 'MEGA_WIN').length;
        const bCount = Math.max(0, list.length - wCount - lCount);
        const sumRoe = Number(list.reduce((a, b) => a + (Number(b.roePct) || 0), 0).toFixed(2));
        if (state.mlModel[key].wins < wCount || state.mlModel[key].losses < lCount) {
          state.mlModel[key].wins = wCount;
          state.mlModel[key].losses = lCount;
          state.mlModel[key].megaWins = mCount;
          state.mlModel[key].breakevens = bCount;
          state.mlModel[key].totalRoePct = sumRoe;
          state.mlModel[key].samples = Math.max(state.mlModel[key].samples, wCount + lCount);
          dirty = true;
        }
      }
    }
    return dirty;
  }

  async function retrainEntryAi16D(triggerSample) {
    if (state.training16Busy) return null;
    state.training16Busy = true;

    try {
      const { sbUrl, sbKey } = getConnections();
      const samplesMap = new Map();

      const pushSample = (id, ts, vec16, yWin, yMega) => {
        if (!Array.isArray(vec16) || vec16.length !== 16) return;
        samplesMap.set(String(id), {
          id: String(id),
          ts: Number(ts) || Date.now(),
          vec16: vec16.map((v) => clamp(v, -1, 1)),
          yWin: yWin ? 1 : 0,
          yMega: yMega ? 1 : 0
        });
      };

      if (triggerSample && Array.isArray(triggerSample.vec16)) {
        pushSample(
          triggerSample.id,
          triggerSample.closedAt || Date.now(),
          triggerSample.vec16,
          isWinnerTrade(triggerSample),
          classifyTradeOutcome(triggerSample.roePct, triggerSample.mfePct) === 'MEGA_WIN'
        );
      }

      for (const h of state.mergedHistory) {
        if (Array.isArray(h?.vec16) && h.vec16.length === 16) {
          pushSample(
            h.id,
            h.closedAt || (h.openedSec ? h.openedSec * 1000 : Date.now()),
            h.vec16,
            isWinnerTrade(h),
            classifyTradeOutcome(h.roePct, h.mfePct) === 'MEGA_WIN'
          );
        }
      }

      if (sbKey) {
        try {
          const res = await fetch(`${sbUrl}/rest/v1/ml_samples?select=id,candle_time,y_win,y_mega,vec16&order=candle_time.asc&limit=1200`, {
            headers: buildSbHeaders(sbKey)
          });
          if (res.ok) {
            const rows = await res.json();
            if (Array.isArray(rows)) {
              for (const r of rows) {
                pushSample(r.id, num(r.candle_time, 0) * 1000, r.vec16, Number(r.y_win) === 1, Number(r.y_mega) === 1);
              }
            }
          }
        } catch (_) {}
      }

      if (samplesMap.size < 25) {
        const vault = await fbReq('neural_pattern_vault', 'GET');
        if (vault && typeof vault === 'object') {
          for (const [k, v] of Object.entries(vault)) {
            if (v && Array.isArray(v.vec16) && v.vec16.length === 16) {
              const win = v.outcome === 'WIN' || num(v.netPct, 0) > 0;
              const mega = Boolean(v.isGold || v.kind === 'MEGA_ROOT' || num(v.mfePct, 0) >= 15);
              pushSample(v.id || k, num(v.savedAt, num(v.time, 0) * 1000), v.vec16, win, mega);
            }
          }
        }
      }

      const dataset = Array.from(samplesMap.values()).sort((a, b) => a.ts - b.ts);
      if (dataset.length < 4) {
        return { ok: false, reason: 'poucas_amostras', count: dataset.length };
      }

      const prevBrain = (await fbReq('ml_brain_live', 'GET')) || lsGet('eq_real_ml_brain_live_v1', {}) || {};
      const initWin = Array.isArray(prevBrain.weights_win) && prevBrain.weights_win.length === 16
        ? prevBrain.weights_win.map((x) => Number(x) || 0)
        : [0.45, 0.35, 0.35, 0.40, 0.38, 0.42, 0.35, 0.35, 0.30, 0.25, 0.30, 0.28, 0.30, 0.32, 0.25, 0.28];
      const initMega = Array.isArray(prevBrain.weights_mega) && prevBrain.weights_mega.length === 16
        ? prevBrain.weights_mega.map((x) => Number(x) || 0)
        : [0.50, 0.42, 0.45, 0.42, 0.40, 0.45, 0.40, 0.38, 0.30, 0.25, 0.35, 0.25, 0.28, 0.38, 0.35, 0.30];

      function trainSgd16(records, targetKey, baseWeights, baseBias) {
        const splitIdx = Math.max(2, Math.floor(records.length * 0.7));
        const trainSet = records.slice(0, splitIdx);
        const oosSet = records.slice(splitIdx);

        const posCount = trainSet.filter((r) => r[targetKey] === 1).length;
        const negCount = Math.max(1, trainSet.length - posCount);
        const wPos = posCount > 0 ? trainSet.length / (2 * posCount) : 1.0;
        const wNeg = trainSet.length / (2 * negCount);

        const w = baseWeights.slice();
        let bias = Number(baseBias) || 0.05;

        const calcLoss = (arr) => {
          if (!arr.length) return 0.693;
          let sum = 0;
          for (const r of arr) {
            let z = bias;
            for (let i = 0; i < 16; i++) z += r.vec16[i] * w[i];
            const p = clamp(1 / (1 + Math.exp(-clamp(z, -8, 8))), 1e-6, 1 - 1e-6);
            sum += -(r[targetKey] * Math.log(p) + (1 - r[targetKey]) * Math.log(1 - p));
          }
          return sum / arr.length;
        };

        const lossBefore = calcLoss(trainSet);
        const epochs = Math.min(45, Math.max(12, Math.round(180 / Math.sqrt(trainSet.length))));

        for (let ep = 0; ep < epochs; ep++) {
          const lr = 0.06 / (1 + ep * 0.05);
          for (const r of trainSet) {
            let z = bias;
            for (let i = 0; i < 16; i++) z += r.vec16[i] * w[i];
            const p = 1 / (1 + Math.exp(-clamp(z, -8, 8)));
            const sampleW = r[targetKey] === 1 ? clamp(wPos, 0.5, 3.0) : clamp(wNeg, 0.5, 3.0);
            const err = (r[targetKey] - p) * sampleW;
            bias = clamp(bias + lr * err * 0.5, -2.0, 2.0);
            for (let i = 0; i < 16; i++) {
              w[i] = clamp(w[i] + lr * err * r.vec16[i] - 0.003 * w[i], -1.5, 2.8);
            }
          }
        }

        const lossAfter = calcLoss(trainSet);
        const evalSet = oosSet.length >= 2 ? oosSet : trainSet;
        let correct = 0;
        for (const r of evalSet) {
          let z = bias;
          for (let i = 0; i < 16; i++) z += r.vec16[i] * w[i];
          const pred = (1 / (1 + Math.exp(-clamp(z, -8, 8)))) >= 0.5 ? 1 : 0;
          if (pred === r[targetKey]) correct++;
        }
        const oosAcc = (correct / Math.max(1, evalSet.length)) * 100;

        return {
          weights: w.map((x) => Number(x.toFixed(4))),
          bias: Number(bias.toFixed(4)),
          lossBefore: Number(lossBefore.toFixed(4)),
          lossAfter: Number(lossAfter.toFixed(4)),
          oosAcc: Number(oosAcc.toFixed(1))
        };
      }

      const winRes = trainSgd16(dataset, 'yWin', initWin, prevBrain.bias_win || 0.05);
      const megaRes = trainSgd16(dataset, 'yMega', initMega, prevBrain.bias_mega || -0.35);

      const newBrain = {
        schema: 'encryptos.ml.brain16.v2',
        trainedAt: Date.now(),
        trainedIso: new Date().toISOString(),
        source: 'paperbot_forensic_close_v3.3',
        sampleCount: dataset.length,
        oosAccuracyPct: winRes.oosAcc,
        lossBefore: winRes.lossBefore,
        lossAfter: winRes.lossAfter,
        bias_win: winRes.bias,
        bias_mega: megaRes.bias,
        weights_win: winRes.weights,
        weights_mega: megaRes.weights
      };

      await fbReq('ml_brain_live', 'PUT', newBrain);
      lsSet('eq_real_ml_brain_live_v1', newBrain);
      state.mlBrain16 = newBrain;

      try {
        if (window.EncryptosRealML) {
          if (typeof window.EncryptosRealML.reloadBrain === 'function') window.EncryptosRealML.reloadBrain();
          else if (typeof window.EncryptosRealML.hookEngine === 'function') window.EncryptosRealML.hookEngine();
        }
      } catch (_) {}

      if (sbKey) {
        try {
          await fetch(`${sbUrl}/rest/v1/ml_models`, {
            method: 'POST',
            headers: buildSbHeaders(sbKey, { 'Content-Type': 'application/json', Prefer: 'return=minimal' }),
            body: JSON.stringify({
              sample_count: dataset.length,
              oos_accuracy_pct: winRes.oosAcc,
              oos_lift_pct: Number((winRes.oosAcc - 50).toFixed(2)),
              loss_before: winRes.lossBefore,
              loss_after: winRes.lossAfter,
              weights_win: winRes.weights,
              weights_mega: megaRes.weights
            })
          });
        } catch (_) {}
      }

      return { ok: true, sampleCount: dataset.length, oosAcc: winRes.oosAcc };
    } finally {
      state.training16Busy = false;
    }
  }

  /* =========================================================================
     5. PIPELINE COMPLETO DE FECHAMENTO FORENSE + GRAVAÇÃO NOS 3 BANCOS + IA
     ========================================================================= */
  async function closeAndAbsorbFullContext(symbol, customExitPx = null, customReason = '⚡ Fechado Manual c/ Autópsia IA') {
    const sym = normSymbol(symbol);
    if (!sym || state.closingSyms.has(sym)) return;

    const w = state.watching[sym] || (lsGet(LS_KNOWN_WATCH_KEY, {}) || {})[sym];
    if (!w) {
      toast(`Posição ${sym} não encontrada em aberto.`, 'warn');
      return;
    }

    state.closingSyms.add(sym);
    renderPanel();
    toast(`Absorvendo contexto completo de ${sym} (candles + fluxo + liquidez)...`, 'good');

    try {
      const nowMs = Date.now();
      const nowSec = Math.floor(nowMs / 1000);
      const openedSec = num(w.openedSec, nowSec - 900);
      const side = String(w.side || 'LONG').toUpperCase() === 'SHORT' ? 'SHORT' : 'LONG';
      const lev = Math.max(1, num(w.leverage, 10));
      const entryPx = num(w.entry, 0);

      const [c5m, c15m, c1h, btc5m, btc15m, latestStd] = await Promise.all([
        fetchKlinesPublic(sym, '5m', 220),
        fetchKlinesPublic(sym, '15m', 160),
        fetchKlinesPublic(sym, '1h', 72),
        fetchKlinesPublic('BTCUSDT', '5m', 220),
        fetchKlinesPublic('BTCUSDT', '15m', 160),
        Object.keys(state.stdCoins).length ? Promise.resolve({ coins: state.stdCoins }) : fbReq('standardized_latest', 'GET')
      ]);

      if (latestStd?.coins) state.stdCoins = latestStd.coins;
      const coinSnapNow = Object.assign({ symbol: sym }, state.stdCoins[sym] || {});
      const entrySnap = Object.assign({ symbol: sym }, coinSnapNow, w.entrySnapshot || {});

      const lastCandlePx = c5m.length ? c5m[c5m.length - 1].close : (c15m.length ? c15m[c15m.length - 1].close : 0);
      const exitPx = num(customExitPx, 0) > 0
        ? num(customExitPx, 0)
        : (num(state.livePrices[sym], 0) > 0 ? num(state.livePrices[sym], 0) : (num(coinSnapNow.price, 0) > 0 ? num(coinSnapNow.price, 0) : (lastCandlePx || entryPx)));

      const baseEntryCandles = c15m.length >= 40
        ? c15m.filter((k) => k.time <= openedSec + 900)
        : c5m.filter((k) => k.time <= openedSec + 300);
      const safeEntryCandles = baseEntryCandles.length >= 25 ? baseEntryCandles : (c15m.length ? c15m : c5m);

      const baseBtcEntry = btc15m.length >= 40
        ? btc15m.filter((k) => k.time <= openedSec + 900)
        : btc5m.filter((k) => k.time <= openedSec + 300);
      const safeBtcEntry = baseBtcEntry.length >= 10 ? baseBtcEntry : (btc15m.length ? btc15m : btc5m);

      const recon = reconstructEntryVectorsAndContext(side, entrySnap, safeEntryCandles, safeBtcEntry);
      const finalVec16 = (Array.isArray(w.vec16) && w.vec16.length === 16) ? w.vec16 : recon.vec16;
      const finalVec8 = (Array.isArray(w.vec8) && w.vec8.length === 8) ? w.vec8 : recon.vec8;

      const traj = analyzeTradeTrajectory(
        side,
        entryPx,
        exitPx,
        openedSec,
        nowSec,
        c5m.length ? c5m : c15m,
        btc5m.length ? btc5m : btc15m,
        w.mfePct,
        w.maePct
      );

      let macro1hTrend = 'NEUTRO';
      if (c1h.length >= 21) {
        const cl1h = c1h.map((x) => x.close);
        const e9 = calcEma(cl1h, 9);
        const e21 = calcEma(cl1h, 21);
        macro1hTrend = e9[cl1h.length - 1] >= e21[cl1h.length - 1] ? 'ALTA (EMA9>=21)' : 'BAIXA (EMA9<21)';
      }

      const rawRemPct = entryPx > 0
        ? (side === 'SHORT' ? ((entryPx - exitPx) / entryPx) * 100 : ((exitPx - entryPx) / entryPx) * 100)
        : 0;
      const remRoePct = (rawRemPct - (ROUNDTRIP_COST * 100)) * lev;
      const ladder = resolveStageLadderMeta(w, side, entryPx, lev, remRoePct);
      const remWeight = ladder.remWeight;
      const realizedRoePct = num(w.realizedRoePct, 0);
      const totalRoePct = Number((realizedRoePct + remWeight * remRoePct).toFixed(2));
      const totalNetPct = Number((totalRoePct / lev).toFixed(3));
      const pnlUsd = Number(((state.marginUsd * totalRoePct) / 100).toFixed(2));
      const liqAtClose = getCoinLiquidityTelemetry(sym, side, exitPx, w);

      const tradeId = `TG_${sym}_${openedSec}`;
      const mlOutcome = classifyTradeOutcome(totalRoePct, traj.mfePct);

      const exitSnapshotSummary = {
        oi5: Number(num(coinSnapNow['oi_trend:5m'], 0).toFixed(2)),
        lsr5: Number(num(coinSnapNow['lsr:5m'], 1).toFixed(2)),
        lsrTr5: Number(num(coinSnapNow['lsr_trend:5m'], 0).toFixed(2)),
        rsi5: Number(num(coinSnapNow['rsi:5m'], 50).toFixed(1)),
        eb5: Number(num(coinSnapNow['exp_btc:5m'], 0).toFixed(2)),
        macro1hTrend,
        fLiq: liqAtClose.fLiq,
        fundingPct: liqAtClose.fundingPct,
        nearestWall: liqAtClose.wallText,
        vacuumAlert: liqAtClose.vacuumAlert
      };

      const closedRec = {
        id: tradeId,
        symbol: sym,
        side,
        tf: String(w.tf || state.cloudCfg.entryTf || '15m'),
        setupTag: String(w.setupTag || 'Paper Bot Telegram'),
        leverage: lev,
        entry: entryPx,
        exit: exitPx,
        stop: num(w.stop, 0),
        stageLadder: ladder.stage,
        stageLabel: ladder.shortLabel,
        shieldPrice: ladder.shieldPrice,
        liq1: ladder.liq1,
        liq2: ladder.liq2,
        remWeight: ladder.remWeight,
        partialTaken: ladder.p1Taken,
        partial2Taken: ladder.p2Taken,
        realizedRoePct,
        beLocked: ladder.beLocked,
        vacWarned: Boolean(w.vacWarned || liqAtClose.vacuumAlert),
        fLiq: liqAtClose.fLiq,
        fundingPct: liqAtClose.fundingPct,
        nearestWall: liqAtClose.wallText,
        mfePct: traj.mfePct,
        maePct: traj.maePct,
        netPct: totalNetPct,
        roePct: totalRoePct,
        pnlUsd,
        vec8: finalVec8,
        vec16: finalVec16,
        easCols: w.easCols || null,
        easTape: Array.isArray(w.easTape) ? w.easTape : null,
        easStats: w.easStats || null,
        mlProbAtEntry: w.mlProb ?? null,
        mlOutcome,
        openedSec,
        closedAt: nowMs,
        reason: customReason,
        forensicContext: {
          entryMetrics: recon.snapshotSummary,
          trajectory: traj,
          exitMetrics: exitSnapshotSummary
        }
      };

      delete state.watching[sym];
      const known = lsGet(LS_KNOWN_WATCH_KEY, {}) || {};
      delete known[sym];
      lsSet(LS_KNOWN_WATCH_KEY, known);

      state.localHistory = [closedRec, ...state.localHistory.filter((h) => h.id !== tradeId)].slice(0, 250);
      lsSet(LS_HISTORY_KEY, state.localHistory);
      mergeHistories();

      state.mlModel = ensureMlModel(state.mlModel);
      applyClosedTradeToOnlineMl(state.mlModel, closedRec);

      await fbReq(`telegram_cloud_state/watching/${sym}`, 'DELETE');
      await fbReq('telegram_cloud_state', 'PATCH', {
        history: state.mergedHistory.slice(0, 200),
        mlModel: state.mlModel,
        updatedAt: nowMs
      });

      const safeVaultKey = `${sym}_15m_${openedSec}_${side}_PAPERBOT`.replace(/[.#$/[\]]/g, '_');
      const isWin = isWinnerTrade(closedRec);
      const isMega = mlOutcome === 'MEGA_WIN';
      const vaultRecord = {
        id: safeVaultKey,
        symbol: sym,
        tf: ['1m', '5m', '15m', '1h', '4h'].includes(closedRec.tf) ? closedRec.tf : '15m',
        time: openedSec,
        side,
        kind: isMega ? 'MEGA_ROOT' : (isWin ? 'STRATEGY_TRADE' : 'TRAP_STOP'),
        outcome: isWin ? 'WIN' : 'LOSS',
        isGold: Boolean(isMega || traj.mfePct >= 15),
        entryPrice: entryPx,
        stopPrice: num(w.stop, entryPx * (side === 'LONG' ? 0.97 : 1.03)),
        liq1Price: ladder.liq1,
        liq2Price: ladder.liq2,
        exitPrice: exitPx,
        stageLadder: ladder.stage,
        mfePct: traj.mfePct,
        mfeR: Number((traj.mfePct / 2.2).toFixed(2)),
        maePct: traj.maePct,
        maeR: Number((Math.abs(traj.maePct) / 2.2).toFixed(2)),
        netPct: totalNetPct,
        roePct: totalRoePct,
        barsToBe: traj.barsToBe,
        holdBars: Math.max(1, Math.round(traj.holdMin / 15)),
        setupTag: `🤖 ${closedRec.setupTag} (${side} ${lev}x · S${ladder.stage})`,
        exitReason: `${customReason} • ${traj.diagnosis}`,
        whyEntered: [
          `Entrada $${fmtPx(entryPx)} (${side}): OI5m=${recon.snapshotSummary.oi5}%, LSR=${recon.snapshotSummary.lsr5} (Tr ${recon.snapshotSummary.lsrTr5}%), TPS=${recon.snapshotSummary.tps1}/s (${recon.snapshotSummary.tpsRatio}x), EXP_BTC=${recon.snapshotSummary.eb5}, Range=R${recon.snapshotSummary.rngMax}, RSI=${recon.snapshotSummary.rsi5}.`
        ],
        whyOutcome: `${traj.diagnosis} | Escada S${ladder.stage} (${ladder.remPct}% lote livre) | Saída $${fmtPx(exitPx)} (${fmtSigned(totalRoePct, 1, '% ROE')} / ${fmtSigned(pnlUsd, 2, ' USD')}) | F_liq=${liqAtClose.fLiqText}, Funding=${liqAtClose.fundingText}, 1h=${macro1hTrend}.`,
        forensicContext: closedRec.forensicContext,
        vec16: finalVec16,
        savedAt: nowMs
      };
      await fbReq('neural_pattern_vault', 'PATCH', { [safeVaultKey]: vaultRecord });

      const { sbUrl, sbKey } = getConnections();
      let sbSaved = false;
      if (sbKey) {
        try {
          const sbPayload = {
            id: `PB_${tradeId}`.replace(/[^A-Za-z0-9_:-]/g, '_').slice(0, 120),
            symbol: sym,
            tf: ['1m', '5m', '15m', '1h', '4h'].includes(closedRec.tf) ? closedRec.tf : '15m',
            candle_time: openedSec,
            entry_price: entryPx > 0 ? entryPx : 0.0001,
            mfe_pct: Number(traj.mfePct.toFixed(4)),
            mae_pct: Number(traj.maePct.toFixed(4)),
            net_pct: Number(totalNetPct.toFixed(4)),
            y_win: isWin ? 1 : 0,
            y_mega: isMega ? 1 : 0,
            label: `${side}_S${ladder.stage}_${mlOutcome}`,
            vec16: finalVec16
          };
          const sbRes = await fetch(`${sbUrl}/rest/v1/ml_samples?on_conflict=id`, {
            method: 'POST',
            headers: buildSbHeaders(sbKey, {
              'Content-Type': 'application/json',
              Prefer: 'resolution=merge-duplicates,return=minimal'
            }),
            body: JSON.stringify(sbPayload)
          });
          sbSaved = sbRes.ok;
        } catch (_) {}
      }

      const trainOut = await retrainEntryAi16D(closedRec);

      computeOrphanSymbols();
      updateTabBadge();
      renderPanel();
      const verdictLbl = isWin ? '🏆 VENCEDORA' : (isLoserTrade(closedRec) ? '🛑 PERDEDORA' : '🛡️ 0x0');
      const brainMsg = trainOut?.ok
        ? `IA 16D retreinada (${trainOut.sampleCount} amostras • OOS ${trainOut.oosAcc}%)`
        : 'ML Online atualizado';
      toast(
        `${sym} marcada como ${verdictLbl} (${fmtSigned(totalRoePct, 1, '% ROE')})! Contexto salvo${sbSaved ? ' + Supabase' : ''} • ${brainMsg}.`,
        isWin ? 'great' : (isLoserTrade(closedRec) ? 'bad' : 'warn')
      );
    } catch (err) {
      toast(`Erro ao finalizar ${sym}: ${err?.message || 'falha de rede'}`, 'bad');
    } finally {
      state.closingSyms.delete(sym);
      renderPanel();
    }
  }

  /* =========================================================================
     6. PEGAR NOVA MOEDA MANUALMENTE COM CAPTURA INSTANTÂNEA DE CONTEXTO 16D
     ========================================================================= */
  async function pickNewCoinIntoPaperBot(rawSym, sideInput, levInput, stopPctInput) {
    const sym = normSymbol(rawSym);
    if (!sym || sym === 'BTCUSDT') {
      toast('Digite ou selecione um par válido (ex: BTWUSDT, STRKUSDT).', 'warn');
      return;
    }
    if (state.watching[sym]) {
      toast(`${sym} já está aberta na vigília ativa!`, 'warn');
      return;
    }
    if (state.openingBusy) return;
    state.openingBusy = true;
    renderPanel();

    try {
      const side = String(sideInput || 'LONG').toUpperCase() === 'SHORT' ? 'SHORT' : 'LONG';
      const lev = clamp(num(levInput, 10), 1, 50);
      const stopPct = clamp(num(stopPctInput, state.cloudCfg.maxStopPct || 3.5), 0.5, 12);

      const [c15m, btc15m, latestStd] = await Promise.all([
        fetchKlinesPublic(sym, '15m', 90),
        fetchKlinesPublic('BTCUSDT', '15m', 90),
        Object.keys(state.stdCoins).length ? Promise.resolve({ coins: state.stdCoins }) : fbReq('standardized_latest', 'GET')
      ]);

      if (latestStd?.coins) state.stdCoins = latestStd.coins;
      const cSnap = Object.assign({ symbol: sym }, state.stdCoins[sym] || {});
      const px = num(state.livePrices[sym], 0) || num(cSnap.price, 0) || (c15m.length ? c15m[c15m.length - 1].close : 0);

      if (!px || px <= 0) {
        toast(`Não foi possível obter cotação ao vivo para ${sym}. Confira o código do par.`, 'bad');
        return;
      }

      const recon = reconstructEntryVectorsAndContext(side, cSnap, c15m, btc15m);
      const stop = side === 'LONG' ? px * (1 - stopPct / 100) : px * (1 + stopPct / 100);
      const th = getLadderThresholds(null);
      const shieldPrice = calcRoeTargetPrice(px, side, lev, th.shieldRoe);
      const liq1 = calcRoeTargetPrice(px, side, lev, th.p1Roe);
      const liq2 = calcRoeTargetPrice(px, side, lev, th.p2Roe);
      const openedSec = Math.floor(Date.now() / 1000);

      const newWatch = {
        side,
        tf: '15m',
        setupTag: '🎯 Seleção Tática Manual + IA 16D',
        leverage: lev,
        entry: px,
        stop,
        stageLadder: 0,
        shieldPrice,
        liq1,
        liq2,
        partialTaken: false,
        partial2Taken: false,
        realizedRoePct: 0,
        remWeight: 1.0,
        beLocked: false,
        vacWarned: false,
        mfePct: 0,
        maePct: 0,
        vec8: recon.vec8,
        vec16: recon.vec16,
        entrySnapshot: recon.snapshotSummary,
        openedSec
      };

      state.watching[sym] = newWatch;
      state.livePrices[sym] = px;

      const known = lsGet(LS_KNOWN_WATCH_KEY, {}) || {};
      known[sym] = newWatch;
      lsSet(LS_KNOWN_WATCH_KEY, known);

      await fbReq(`telegram_cloud_state/watching/${sym}`, 'PUT', newWatch);
      updateTabBadge();
      toast(`✅ ${sym} (${side} ${lev}x @ $${fmtPx(px)}) adicionada na Escada S0 com assinatura 16D!`, 'great');
    } catch (err) {
      toast(`Erro ao abrir ${sym}: ${err?.message || 'falha'}`, 'bad');
    } finally {
      state.openingBusy = false;
      renderPanel();
    }
  }

  async function recoverOrphanFinalizedCoin(sym) {
    const cdSec = num(state.cooldownBySym[sym], Math.floor(Date.now() / 1000) - 2400);
    toast(`Reconstruindo histórico forense de ${sym} pelos candles da janela...`, 'good');

    try {
      const [c5m, c15m] = await Promise.all([
        fetchKlinesPublic(sym, '5m', 240),
        fetchKlinesPublic(sym, '15m', 160)
      ]);

      if (!c5m.length && !c15m.length) {
        toast(`Sem candles públicos disponíveis para reconstruir ${sym}.`, 'warn');
        return;
      }

      const series = c5m.length ? c5m : c15m;
      let entryBar = series[0];
      for (const b of series) {
        if (b.time <= cdSec) entryBar = b;
        else break;
      }
      const exitBar = series[series.length - 1];
      const entryPx = entryBar.close;
      const exitPx = exitBar.close;

      state.watching[sym] = {
        side: 'LONG',
        tf: '15m',
        setupTag: '🔄 Trade Finalizado Recuperado',
        leverage: 10,
        entry: entryPx,
        stop: entryPx * 0.97,
        liq1: entryPx * 1.0765,
        liq2: entryPx * 1.1515,
        openedSec: cdSec
      };
      await closeAndAbsorbFullContext(sym, exitPx, '🔄 Recuperado do Cooldown c/ Autópsia 16D');
    } catch (err) {
      toast(`Falha ao recuperar ${sym}: ${err?.message || 'erro'}`, 'bad');
    }
  }

  /* =========================================================================
     7. SINCRONIZAÇÃO 15S FIREBASE (INCLUINDO LIQUIDITY_24x7) + WEBSOCKET
     ========================================================================= */
  function mergeHistories() {
    const byId = new Map();
    const bySymTime = new Set();

    const add = (rec) => {
      if (!rec || !rec.symbol) return;
      const id = String(rec.id || `TG_${rec.symbol}_${rec.openedSec || rec.closedAt || 0}`);
      const sigKey = `${rec.symbol}_${rec.openedSec || Math.floor((rec.closedAt || 0) / 60000)}`;
      if (byId.has(id) || bySymTime.has(sigKey)) {
        const prev = byId.get(id);
        if (prev && !prev.forensicContext && rec.forensicContext) {
          byId.set(id, Object.assign({}, prev, rec));
        }
        return;
      }
      const cleanRec = Object.assign({}, rec, { id });
      if (!cleanRec.mlOutcome) {
        cleanRec.mlOutcome = classifyTradeOutcome(cleanRec.roePct, cleanRec.mfePct);
      }
      if (cleanRec.pnlUsd === undefined) {
        cleanRec.pnlUsd = Number(((state.marginUsd * (Number(cleanRec.roePct) || 0)) / 100).toFixed(2));
      }
      byId.set(id, cleanRec);
      bySymTime.add(sigKey);
    };

    for (const r of state.localHistory) add(r);
    for (const r of state.cloudHistory) add(r);

    state.mergedHistory = Array.from(byId.values()).sort((a, b) => {
      const ta = num(a.closedAt, num(a.openedSec, 0) * 1000);
      const tb = num(b.closedAt, num(b.openedSec, 0) * 1000);
      return tb - ta;
    });
  }

  function computeOrphanSymbols() {
    const dismissed = lsGet(LS_DISMISSED_ORPHANS_KEY, {}) || {};
    const inWatch = new Set(Object.keys(state.watching));
    const inHist = new Set(state.mergedHistory.map((h) => h.symbol));
    const orphans = [];
    for (const [sym, tsSec] of Object.entries(state.cooldownBySym || {})) {
      if (!inWatch.has(sym) && !inHist.has(sym) && !dismissed[sym] && num(tsSec, 0) > 0) {
        orphans.push(sym);
      }
    }
    state.orphanSymbols = orphans;
  }

  async function syncFromFirebase() {
    const [tgState, cloudCfg, stdPack, brain16, liqPack] = await Promise.all([
      fbReq('telegram_cloud_state', 'GET'),
      fbReq('telegram_cloud_config', 'GET'),
      fbReq('standardized_latest', 'GET'),
      fbReq('ml_brain_live', 'GET'),
      fbReq('liquidity_24x7', 'GET')
    ]);

    if (liqPack && typeof liqPack === 'object') {
      state.liquidity24x7 = liqPack;
      state.liquidityUpdatedAt = num(liqPack.updatedAt ?? liqPack.ts ?? liqPack.timestamp, Date.now());
    }

    if (stdPack?.coins && typeof stdPack.coins === 'object') {
      state.stdCoins = stdPack.coins;
      for (const [s, c] of Object.entries(stdPack.coins)) {
        const p = num(c?.price, 0);
        if (p > 0 && !state.livePrices[s]) state.livePrices[s] = p;
      }
    }

    if (brain16 && typeof brain16 === 'object') {
      state.mlBrain16 = brain16;
    } else {
      state.mlBrain16 = lsGet('eq_real_ml_brain_live_v1', null);
    }

    if (cloudCfg && typeof cloudCfg === 'object') {
      state.cloudCfg = Object.assign({}, state.cloudCfg, cloudCfg);
      if (!cloudCfg.sideMode && (cloudCfg.directionMode || cloudCfg.direction)) {
        state.cloudCfg.sideMode = cloudCfg.directionMode || cloudCfg.direction;
      }
      if (cloudCfg.shieldRoePct !== undefined && cloudCfg.shieldTriggerRoePct === undefined) {
        state.cloudCfg.shieldTriggerRoePct = cloudCfg.shieldRoePct;
      }
      if (cloudCfg.p1TriggerRoePct !== undefined && cloudCfg.partialTriggerRoePct === undefined) {
        state.cloudCfg.partialTriggerRoePct = cloudCfg.p1TriggerRoePct;
      }
      if (cloudCfg.p2TriggerRoePct !== undefined && cloudCfg.partial2TriggerRoePct === undefined) {
        state.cloudCfg.partial2TriggerRoePct = cloudCfg.p2TriggerRoePct;
      }
      if (cloudCfg.p2TakePct !== undefined && cloudCfg.partial2TakePct === undefined) {
        state.cloudCfg.partial2TakePct = cloudCfg.p2TakePct;
      }
    }

    state.localHistory = loadLocalHistoryCompat();
    const prevKnownWatching = lsGet(LS_KNOWN_WATCH_KEY, {}) || {};

    if (tgState && typeof tgState === 'object') {
      const nextWatching = (tgState.watching && typeof tgState.watching === 'object') ? tgState.watching : {};
      state.cloudHistory = Array.isArray(tgState.history) ? tgState.history : [];
      state.cooldownBySym = (tgState.cooldownBySym && typeof tgState.cooldownBySym === 'object') ? tgState.cooldownBySym : {};
      state.mlModel = ensureMlModel(tgState.mlModel);

      state.watching = nextWatching;
      mergeHistories();

      const cloudHistIds = new Set(state.mergedHistory.map((h) => `${h.symbol}_${h.openedSec || 0}`));
      for (const [sym, prevW] of Object.entries(prevKnownWatching)) {
        if (!nextWatching[sym] && !state.closingSyms.has(sym)) {
          const sig = `${sym}_${prevW?.openedSec || 0}`;
          const recentInHist = state.mergedHistory.some((h) => h.symbol === sym && Math.abs(num(h.openedSec, 0) - num(prevW?.openedSec, 0)) < 120);
          if (!cloudHistIds.has(sig) && !recentInHist) {
            state.watching[sym] = prevW;
            closeAndAbsorbFullContext(sym, null, '🤖 Encerrado na Nuvem (Auto-Capturado p/ IA)');
          }
        }
      }

      const updatedKnown = {};
      for (const [sym, w] of Object.entries(state.watching)) {
        const m = computeLiveTradeMetrics(sym, w);
        w.mfePct = Number(m.mfePct.toFixed(2));
        w.maePct = Number(m.maePct.toFixed(2));
        updatedKnown[sym] = w;
      }
      lsSet(LS_KNOWN_WATCH_KEY, updatedKnown);

      const dirtyMl = reconcileMlScoreboardFromHistory();
      if (dirtyMl) {
        fbReq('telegram_cloud_state', 'PATCH', {
          mlModel: state.mlModel,
          history: state.mergedHistory.slice(0, 200)
        });
      }
    } else {
      mergeHistories();
      reconcileMlScoreboardFromHistory();
    }

    computeOrphanSymbols();
    state.lastSyncTs = Date.now();
    updateTabBadge();
    if (state.activeTab === 'TG_PAPER') {
      renderPanel();
    }
  }

  function startBinanceFuturesWs() {
    if (state.ws) return;
    try {
      const ws = new WebSocket('wss://fstream.binance.com/ws/!miniTicker@arr');
      state.ws = ws;
      ws.onopen = () => {
        state.wsConnected = true;
      };
      ws.onmessage = (ev) => {
        try {
          const arr = JSON.parse(ev.data);
          if (!Array.isArray(arr)) return;
          let touchedOpen = false;
          for (let i = 0; i < arr.length; i++) {
            const t = arr[i];
            const s = t?.s;
            const c = parseFloat(t?.c);
            if (s && Number.isFinite(c) && c > 0) {
              state.livePrices[s] = c;
              if (state.watching[s]) {
                const m = computeLiveTradeMetrics(s, state.watching[s]);
                state.watching[s].mfePct = Number(m.mfePct.toFixed(2));
                state.watching[s].maePct = Number(m.maePct.toFixed(2));
                touchedOpen = true;
              }
            }
          }
          if (touchedOpen && state.activeTab === 'TG_PAPER') {
            updateLiveCardsDomOnly();
          }
        } catch (_) {}
      };
      ws.onclose = () => {
        state.wsConnected = false;
        state.ws = null;
        setTimeout(startBinanceFuturesWs, 5000);
      };
      ws.onerror = () => {
        try { ws.close(); } catch (_) {}
      };
    } catch (_) {}
  }

  function updateLiveCardsDomOnly() {
    let sumFloatUsd = 0;
    for (const [sym, w] of Object.entries(state.watching)) {
      const m = computeLiveTradeMetrics(sym, w);
      sumFloatUsd += m.pnlUsd;

      const pxEl = document.getElementById(`eq-tgp-px-${sym}`);
      const roeEl = document.getElementById(`eq-tgp-roe-${sym}`);
      const usdEl = document.getElementById(`eq-tgp-usd-${sym}`);
      const mfeEl = document.getElementById(`eq-tgp-mfe-${sym}`);
      const stgEl = document.getElementById(`eq-tgp-stg-${sym}`);
      if (pxEl) pxEl.textContent = `$${fmtPx(m.px)}`;
      if (roeEl) {
        roeEl.textContent = `${fmtSigned(m.totalRoePct, 1, '% ROE')}`;
        roeEl.className = `eq-num font-bold text-sm ${m.totalRoePct >= 15 ? 'eq-sem-great' : m.totalRoePct > 0.2 ? 'eq-sem-good' : m.totalRoePct < -0.2 ? 'eq-sem-bad' : 'eq-sem-neutral'}`;
      }
      if (usdEl) {
        usdEl.textContent = `${fmtSigned(m.pnlUsd, 2, ' USD')}`;
        usdEl.className = `eq-num text-xs font-semibold ${m.pnlUsd >= 0 ? 'eq-sem-good' : 'eq-sem-bad'}`;
      }
      if (mfeEl) {
        mfeEl.textContent = `+${m.mfePct.toFixed(1)}%/${m.maePct.toFixed(1)}%`;
      }
      if (stgEl) {
        stgEl.textContent = m.ladder.label;
      }
    }
    const floatKpi = document.getElementById('eq-tgp-kpi-float');
    if (floatKpi) {
      floatKpi.textContent = fmtSigned(sumFloatUsd, 2, ' USD');
      floatKpi.className = `eq-num text-lg font-bold ${sumFloatUsd > 0 ? 'eq-sem-great' : sumFloatUsd < 0 ? 'eq-sem-bad' : 'eq-sem-neutral'}`;
    }
  }

  /* =========================================================================
     8. EXPORTAÇÃO .CSV AUDITÁVEL (18 ORIGINAIS + 12 ESCADA/LIQUIDEZ) & HOT-RELOAD
     ========================================================================= */
  async function saveCloudConfigPatch(patchObj) {
    state.cloudCfg = Object.assign({}, state.cloudCfg, patchObj);
    if (patchObj.sideMode) {
      state.cloudCfg.direction = patchObj.sideMode;
      state.cloudCfg.directionMode = patchObj.sideMode;
    }
    if (patchObj.shieldTriggerRoePct !== undefined) {
      state.cloudCfg.shieldRoePct = patchObj.shieldTriggerRoePct;
      state.cloudCfg.beTriggerRoePct = patchObj.shieldTriggerRoePct;
    }
    if (patchObj.partialTriggerRoePct !== undefined) {
      state.cloudCfg.p1TriggerRoePct = patchObj.partialTriggerRoePct;
    }
    if (patchObj.partialTakePct !== undefined) {
      state.cloudCfg.p1TakePct = patchObj.partialTakePct;
    }
    if (patchObj.partial2TriggerRoePct !== undefined) {
      state.cloudCfg.p2TriggerRoePct = patchObj.partial2TriggerRoePct;
    }
    if (patchObj.partial2TakePct !== undefined) {
      state.cloudCfg.p2TakePct = patchObj.partial2TakePct;
    }

    renderPanel();
    const ok = await fbReq('telegram_cloud_config', 'PATCH', state.cloudCfg);
    if (ok !== null) {
      toast('Configuração Hot-Reload da Escada salva na nuvem (ativa em até 25s)!', 'great');
    } else {
      toast('Falha ao salvar configuração no Firebase.', 'bad');
    }
  }

  function exportFullCsv() {
    // Primeiras 18 colunas intactas + 12 novas colunas auditáveis ao final
    const cols = [
      'Status', 'Data_Hora', 'Ativo', 'Lado', 'Alavancagem', 'Setup',
      'Entrada', 'Atual_ou_Saida', 'Stop', 'Parcial_25', 'Trava_0x0',
      'Pico_MFE_Pct', 'Calor_MAE_Pct', 'PnL_Liq_USD', 'ROE_Liq_Pct',
      'Classificacao', 'Tem_Vec16', 'Diagnostico_Contexto',
      'Stage_Ladder', 'Stage_Label', 'Lote_Livre_Pct', 'Shield_0x0_Px',
      'Liq1_P1_Px', 'Liq2_P2_Px', 'Parcial2_25', 'Realizado_Parciais_ROE',
      'F_Liq', 'Funding_Pct', 'Parede_Prox', 'Alerta_Vacuo'
    ];
    const rows = [];

    for (const [sym, w] of Object.entries(state.watching)) {
      const m = computeLiveTradeMetrics(sym, w);
      const ld = m.ladder;
      const lq = m.liqTelemetry;
      rows.push([
        'ABERTA', fmtDateTime(num(w.openedSec, 0) * 1000), sym, m.side, `${m.lev}x`, w.setupTag || 'Engine',
        m.entry, m.px, num(w.stop, 0), ld.p1Taken ? 'SIM' : 'NAO', ld.beLocked ? 'SIM' : 'NAO',
        m.mfePct.toFixed(2), m.maePct.toFixed(2), m.pnlUsd.toFixed(2), m.totalRoePct.toFixed(2),
        m.totalRoePct >= 0 ? 'FLUTUANTE_POS' : 'FLUTUANTE_NEG',
        Array.isArray(w.vec16) ? 'SIM' : 'AUTO_NO_FECHO',
        'Operação ativa em tempo real',
        ld.stage, ld.label, `${ld.remPct}%`, ld.shieldPrice.toFixed(6),
        ld.liq1.toFixed(6), ld.liq2.toFixed(6), ld.p2Taken ? 'SIM' : 'NAO', m.realizedRoePct.toFixed(2),
        lq.fLiqText, lq.fundingText, lq.wallText, lq.vacuumAlert ? 'VACUO_ATIVO' : 'NORMAL'
      ]);
    }

    for (const h of state.mergedHistory) {
      const verdict = isWinnerTrade(h) ? 'VENCEDORA' : (isLoserTrade(h) ? 'PERDEDORA' : '0x0_BE');
      const diag = h.forensicContext?.trajectory?.diagnosis || h.reason || '';
      const hSide = String(h.side || 'LONG').toUpperCase() === 'SHORT' ? 'SHORT' : 'LONG';
      const hLev = Math.max(1, num(h.leverage, 10));
      const ld = resolveStageLadderMeta(h, hSide, num(h.entry, 0), hLev, num(h.roePct, 0));
      const xm = h.forensicContext?.exitMetrics || {};
      const fLiqHist = h.fLiq ?? xm.fLiq ?? '';
      const fundHist = (h.fundingPct ?? xm.fundingPct) !== undefined && (h.fundingPct ?? xm.fundingPct) !== null
        ? `${Number(h.fundingPct ?? xm.fundingPct).toFixed(4)}%`
        : '';
      const wallHist = h.nearestWall || xm.nearestWall || '';
      const vacHist = (h.vacWarned || xm.vacuumAlert) ? 'VACUO_DETECTADO' : 'NORMAL';

      rows.push([
        'FECHADA', fmtDateTime(h.closedAt || num(h.openedSec, 0) * 1000), h.symbol, hSide, `${hLev}x`, h.setupTag || 'Engine',
        h.entry, h.exit, h.stop, ld.p1Taken ? 'SIM' : 'NAO', ld.beLocked ? 'SIM' : 'NAO',
        num(h.mfePct, 0).toFixed(2), num(h.maePct, 0).toFixed(2), num(h.pnlUsd, 0).toFixed(2), num(h.roePct, 0).toFixed(2),
        verdict, Array.isArray(h.vec16) ? 'SIM' : 'NAO',
        String(diag).replace(/[\r\n]+/g, ' '),
        ld.stage, ld.label, `${ld.remPct}%`, ld.shieldPrice.toFixed(6),
        ld.liq1.toFixed(6), ld.liq2.toFixed(6), ld.p2Taken ? 'SIM' : 'NAO', num(h.realizedRoePct, 0).toFixed(2),
        fLiqHist, fundHist, wallHist, vacHist
      ]);
    }

    const csv = [
      cols.join(','),
      ...rows.map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))
    ].join('\n');

    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `encryptos_paper_telegram_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast(`Diário CSV auditável exportado (${rows.length} registros · Escada 0–4 + Liquidity)!`, 'great');
  }

  /* =========================================================================
     9. INTERFACE VISUAL STEALTH CARBONO + BARRA ESCADA 0-4 + CARD LIQUIDITY 24x7
     ========================================================================= */
  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = `
      .eq-num { font-family: 'JetBrains Mono', monospace; font-variant-numeric: tabular-nums; }
      .eq-sem-great { color: #00ff88; }
      .eq-sem-good  { color: #22c55e; }
      .eq-sem-neutral { color: #9ca3af; }
      .eq-sem-warn  { color: #f97316; }
      .eq-sem-bad   { color: #ff1e42; }
      .eq-bdg-great { background: rgba(0,255,136,0.12); color:#00ff88; border:1px solid rgba(0,255,136,0.35); }
      .eq-bdg-good  { background: rgba(34,197,94,0.12); color:#22c55e; border:1px solid rgba(34,197,94,0.35); }
      .eq-bdg-neutral { background: rgba(156,163,175,0.12); color:#9ca3af; border:1px solid rgba(156,163,175,0.3); }
      .eq-bdg-warn  { background: rgba(249,115,22,0.12); color:#f97316; border:1px solid rgba(249,115,22,0.35); }
      .eq-bdg-bad   { background: rgba(255,30,66,0.12); color:#ff1e42; border:1px solid rgba(255,30,66,0.35); }

      #${SWITCH_BAR_ID} {
        max-width: 1440px;
        margin: 10px auto 0 auto;
        padding: 0 12px;
        font-family: 'Inter', system-ui, sans-serif;
      }
      #${PANEL_ID} {
        max-width: 1440px;
        margin: 12px auto 36px auto;
        padding: 0 12px;
        font-family: 'Inter', system-ui, sans-serif;
        color: #f4f4f5;
      }
      .eq-card {
        background: #0c0c0e;
        border: 1px solid #232329;
        border-radius: 14px;
      }
      .eq-input {
        background: #050506;
        border: 1px solid #32323b;
        border-radius: 9px;
        color: #ffffff;
        padding: 7px 10px;
        font-size: 16px;
        outline: none;
      }
      @media (min-width: 640px) {
        .eq-input { font-size: 12px; }
      }
      .eq-input:focus { border-color: #ffffff; }
      .eq-btn {
        background: #141418;
        border: 1px solid #32323b;
        border-radius: 9px;
        color: #f4f4f5;
        padding: 7px 12px;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        transition: all 0.15s ease;
      }
      .eq-btn:hover { background: #232329; color: #ffffff; }
      .eq-btn:disabled { opacity: 0.45; cursor: not-allowed; }

      .eq-ladder-bar {
        display: grid;
        grid-template-columns: repeat(5, 1fr);
        gap: 4px;
      }
      .eq-ladder-step {
        height: 6px;
        border-radius: 999px;
        background: #1c1c22;
        border: 1px solid #282830;
        transition: background 0.2s ease, border-color 0.2s ease;
      }
      .eq-ladder-step.is-done {
        background: #22c55e;
        border-color: #22c55e;
      }
      .eq-ladder-step.is-current {
        background: #00ff88;
        border-color: #00ff88;
        box-shadow: 0 0 8px rgba(0, 255, 136, 0.45);
      }
    `;
    document.head.appendChild(st);
  }

  function renderLadderStepsBar(stage) {
    const labels = ['100%', '🛡️0x0', '💰P1', '💰P2', '🏛️Surf'];
    return `
      <div class="eq-ladder-bar" title="Escada de Surf (Estágio ${stage}/4)">
        ${[0, 1, 2, 3, 4].map((idx) => {
          const cls = idx < stage ? 'is-done' : (idx === stage ? 'is-current' : '');
          return `<div class="eq-ladder-step ${cls}"></div>`;
        }).join('')}
      </div>
      <div class="eq-num" style="display:flex;justify-content:space-between;font-size:9.5px;color:#8a8a95;margin-top:2px;">
        ${labels.map((lb, idx) => `<span style="${idx === stage ? 'color:#00ff88;font-weight:700;' : (idx < stage ? 'color:#22c55e;' : '')}">${lb}</span>`).join('')}
      </div>
    `;
  }

  function updateTabBadge() {
    const cnt = Object.keys(state.watching).length;
    const winCnt = state.mergedHistory.filter(isWinnerTrade).length;
    const lossCnt = state.mergedHistory.filter(isLoserTrade).length;
    const bEl = document.getElementById('eq-tgp-open-pill');
    const wlEl = document.getElementById('eq-tgp-wl-pill');
    if (bEl) bEl.textContent = String(cnt);
    if (wlEl) wlEl.textContent = `${winCnt}W/${lossCnt}L`;
  }

  function setSiblingVisibility(el, hide) {
    if (hide) {
      if (el.dataset.eqPrevDisplay === undefined) {
        el.dataset.eqPrevDisplay = el.style.display || '';
      }
      el.style.display = 'none';
    } else if (el.dataset.eqPrevDisplay !== undefined) {
      el.style.display = el.dataset.eqPrevDisplay;
      delete el.dataset.eqPrevDisplay;
    }
  }

  function toggleMainView(targetTab) {
    state.activeTab = targetTab;
    const panel = document.getElementById(PANEL_ID);
    const btnLab = document.getElementById('eq-tgp-tab-lab');
    const btnPaper = document.getElementById('eq-tgp-tab-paper');
    const hideLab = targetTab === 'TG_PAPER';

    const mainEl = document.querySelector('main');
    if (mainEl && panel && panel.parentElement === mainEl) {
      Array.from(mainEl.children).forEach((ch) => {
        if (ch.id === PANEL_ID || ch.id === SWITCH_BAR_ID) return;
        setSiblingVisibility(ch, hideLab);
      });
    } else {
      Array.from(document.body.children).forEach((ch) => {
        if (!ch || !ch.tagName) return;
        const tag = ch.tagName.toUpperCase();
        if (['SCRIPT', 'STYLE', 'HEADER', 'NAV'].includes(tag)) return;
        if ([PANEL_ID, SWITCH_BAR_ID, TOAST_HOST_ID, MODAL_ID, 'eq-unified-header-v1', 'eq-unified-options-drawer-v1', 'eq-unified-mobile-dock-v1'].includes(ch.id)) return;
        if (ch.classList.contains('fixed') || ch.classList.contains('hidden')) return;
        setSiblingVisibility(ch, hideLab);
      });
    }

    if (panel) panel.style.display = hideLab ? 'block' : 'none';
    if (btnLab && btnPaper) {
      if (hideLab) {
        btnPaper.style.cssText = 'padding:8px 14px;border-radius:10px;background:#ffffff;color:#050506;font-weight:700;font-size:12px;display:inline-flex;align-items:center;gap:7px;cursor:pointer;border:1px solid #ffffff;';
        btnLab.style.cssText = 'padding:8px 14px;border-radius:10px;background:#141418;color:#8a8a95;font-weight:600;font-size:12px;display:inline-flex;align-items:center;gap:6px;cursor:pointer;border:1px solid #232329;';
      } else {
        btnLab.style.cssText = 'padding:8px 14px;border-radius:10px;background:#ffffff;color:#050506;font-weight:700;font-size:12px;display:inline-flex;align-items:center;gap:6px;cursor:pointer;border:1px solid #ffffff;';
        btnPaper.style.cssText = 'padding:8px 14px;border-radius:10px;background:#141418;color:#f4f4f5;font-weight:600;font-size:12px;display:inline-flex;align-items:center;gap:7px;cursor:pointer;border:1px solid #32323b;';
      }
    }

    if (hideLab) {
      renderPanel();
    }
  }

  function getTopScannerSuggestions() {
    const openSet = new Set(Object.keys(state.watching));
    const arr = [];
    for (const [sym, c] of Object.entries(state.stdCoins || {})) {
      if (!c || sym === 'BTCUSDT' || openSet.has(sym)) continue;
      const sc = num(c.sc4p ?? c.__stageScore ?? c.score, 0);
      const oi5 = num(c['oi_trend:5m'] ?? c.oiTr5, 0);
      const eb5 = num(c['exp_btc:5m'] ?? c.eb5, 0);
      arr.push({ sym, sc, oi5, eb5, rank: sc + oi5 * 1.4 + eb5 * 1.2 });
    }
    arr.sort((a, b) => b.rank - a.rank);
    return arr.slice(0, 6);
  }

  function openForensicModal(tradeId) {
    const rec = state.mergedHistory.find((h) => h.id === tradeId);
    if (!rec) return;

    let modal = document.getElementById(MODAL_ID);
    if (!modal) {
      modal = document.createElement('div');
      modal.id = MODAL_ID;
      document.body.appendChild(modal);
    }

    const isWin = isWinnerTrade(rec);
    const isLoss = isLoserTrade(rec);
    const bdgCls = isWin ? 'eq-bdg-great' : (isLoss ? 'eq-bdg-bad' : 'eq-bdg-neutral');
    const lbl = isWin ? '🏆 MOEDA VENCEDORA' : (isLoss ? '🛑 MOEDA PERDEDORA' : '🛡️ 0x0 / BREAK-EVEN');
    const fc = rec.forensicContext || {};
    const em = fc.entryMetrics || {};
    const tr = fc.trajectory || {};
    const xm = fc.exitMetrics || {};
    const vec16 = Array.isArray(rec.vec16) && rec.vec16.length === 16 ? rec.vec16 : null;
    const easTape = Array.isArray(rec.easTape) && rec.easTape.length > 0 ? rec.easTape : null;
    const ld = resolveStageLadderMeta(rec, String(rec.side || 'LONG').toUpperCase(), num(rec.entry, 0), num(rec.leverage, 10), num(rec.roePct, 0));

    modal.style.cssText = 'position:fixed;inset:0;z-index:9998;background:rgba(0,0,0,0.82);backdrop-filter:blur(6px);display:flex;align-items:center;justify-content:center;padding:14px;';
    modal.innerHTML = `
      <div class="eq-card" style="width:100%;max-width:720px;max-height:88dvh;overflow-y:auto;padding:18px;border-color:#32323b;">
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px;border-bottom:1px solid #232329;padding-bottom:12px;margin-bottom:14px;">
          <div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <strong class="eq-num" style="font-size:16px;color:#fff;">${esc(rec.symbol)} • ${esc(rec.side)} ${rec.leverage || 10}x</strong>
              <span class="eq-num ${bdgCls}" style="padding:2px 8px;border-radius:6px;font-size:11px;font-weight:700;">${lbl} (${fmtSigned(rec.roePct, 1, '% ROE')})</span>
              <span class="eq-num ${ld.badgeCls}" style="padding:2px 8px;border-radius:6px;font-size:10.5px;font-weight:700;">${esc(ld.shortLabel)}</span>
            </div>
            <div style="font-size:11px;color:#8a8a95;margin-top:4px;">${esc(rec.setupTag || 'Engine')} • Fechado em ${fmtDateTime(rec.closedAt || num(rec.openedSec, 0) * 1000)}</div>
          </div>
          <button id="eq-tgp-close-modal" type="button" class="eq-btn" style="padding:5px 10px;">✕</button>
        </div>

        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(135px,1fr));gap:8px;margin-bottom:12px;">
          <div style="background:#050506;border:1px solid #232329;border-radius:10px;padding:10px;">
            <div style="font-size:10px;color:#8a8a95;">Entrada ➔ Saída</div>
            <div class="eq-num" style="font-size:12px;font-weight:700;color:#fff;margin-top:2px;">$${fmtPx(rec.entry)} ➔ $${fmtPx(rec.exit)}</div>
          </div>
          <div style="background:#050506;border:1px solid #232329;border-radius:10px;padding:10px;">
            <div style="font-size:10px;color:#8a8a95;">Pico MFE / Calor MAE</div>
            <div class="eq-num" style="font-size:12px;font-weight:700;margin-top:2px;">
              <span class="eq-sem-good">+${num(rec.mfePct, 0).toFixed(2)}%</span> / <span class="eq-sem-bad">${num(rec.maePct, 0).toFixed(2)}%</span>
            </div>
          </div>
          <div style="background:#050506;border:1px solid #232329;border-radius:10px;padding:10px;">
            <div style="font-size:10px;color:#8a8a95;">PnL Líquido ($${state.marginUsd})</div>
            <div class="eq-num ${rec.pnlUsd >= 0 ? 'eq-sem-great' : 'eq-sem-bad'}" style="font-size:12px;font-weight:700;margin-top:2px;">${fmtSigned(rec.pnlUsd, 2, ' USD')}</div>
          </div>
          <div style="background:#050506;border:1px solid #232329;border-radius:10px;padding:10px;">
            <div style="font-size:10px;color:#8a8a95;">Escada / Lote Livre</div>
            <div class="eq-num" style="font-size:12px;font-weight:700;color:#fff;margin-top:2px;">S${ld.stage} • ${ld.remPct}% livre</div>
          </div>
        </div>

        <div style="background:#050506;border:1px solid #232329;border-radius:10px;padding:12px;margin-bottom:12px;font-size:12px;line-height:1.5;">
          <div style="font-size:10px;font-weight:700;color:#8a8a95;text-transform:uppercase;margin-bottom:4px;">Autópsia do Que Aconteceu com a Moeda</div>
          <div style="color:#f4f4f5;">${esc(tr.diagnosis || rec.easStats?.flowDiag || rec.reason || 'Registrado no histórico.')}</div>
          ${em.oi5 !== undefined ? `<div class="eq-num" style="font-size:11px;color:#8a8a95;margin-top:6px;">Na Entrada: OI5m=${em.oi5}% | LSR=${em.lsr5} (Tr ${em.lsrTr5}%) | TPS=${em.tps1}/s (${em.tpsRatio}x) | Range=R${em.rngMax} | EXP_BTC=${em.eb5} | RSI=${em.rsi5}</div>` : ''}
          ${xm.macro1hTrend ? `<div class="eq-num" style="font-size:11px;color:#8a8a95;margin-top:3px;">No Fechamento: OI5m=${xm.oi5}% | RSI5m=${xm.rsi5} | 1H=${xm.macro1hTrend} | F_liq=${xm.fLiq ?? '--'} | Parede=${esc(xm.nearestWall || '--')}</div>` : ''}
        </div>

        ${easTape ? `
          <div style="background:#050506;border:1px solid #232329;border-radius:10px;padding:12px;margin-bottom:12px;">
            <div style="font-size:10px;font-weight:700;color:#fff;text-transform:uppercase;margin-bottom:6px;">📼 Caixa-Preta Compacta eAssets Durante o Trade (${easTape.length} pontos)</div>
            <div style="max-height:150px;overflow-y:auto;">
              <table class="eq-num" style="width:100%;font-size:10.5px;border-collapse:collapse;text-align:right;">
                <thead>
                  <tr style="color:#8a8a95;border-bottom:1px solid #232329;">
                    <th style="text-align:left;padding:3px 4px;">Min</th>
                    <th style="padding:3px 4px;">Preço</th>
                    <th style="padding:3px 4px;">OI 5m</th>
                    <th style="padding:3px 4px;">LSR</th>
                    <th style="padding:3px 4px;">TPS</th>
                    <th style="padding:3px 4px;">EXP_BTC</th>
                    <th style="padding:3px 4px;">RSI</th>
                  </tr>
                </thead>
                <tbody>
                  ${easTape.map((pt) => `
                    <tr style="border-bottom:1px solid #141418;color:#d4d4d8;">
                      <td style="text-align:left;padding:3px 4px;color:#8a8a95;">+${pt[0]}m</td>
                      <td style="padding:3px 4px;">$${fmtPx(pt[1])}</td>
                      <td style="padding:3px 4px;" class="${pt[2] > 0 ? 'eq-sem-good' : 'eq-sem-bad'}">${fmtSigned(pt[2], 1, '%')}</td>
                      <td style="padding:3px 4px;">${pt[3]}</td>
                      <td style="padding:3px 4px;">${pt[5]}/s (${pt[6]}x)</td>
                      <td style="padding:3px 4px;" class="${pt[7] >= 0 ? 'eq-sem-good' : 'eq-sem-bad'}">${fmtSigned(pt[7], 1)}</td>
                      <td style="padding:3px 4px;">${pt[8]}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        ` : ''}

        ${vec16 ? `
          <div style="background:#050506;border:1px solid #232329;border-radius:10px;padding:12px;">
            <div style="font-size:10px;font-weight:700;color:#00ff88;text-transform:uppercase;margin-bottom:8px;">Assinatura Canônica 16D Absorvida pela IA de Entradas (vec16)</div>
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:6px;">
              ${vec16.map((v, idx) => `
                <div style="background:#0c0c0e;border:1px solid #232329;border-radius:7px;padding:5px 8px;display:flex;justify-content:space-between;font-size:11px;">
                  <span style="color:#8a8a95;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(VEC16_NAMES[idx])}</span>
                  <span class="eq-num font-bold ${v > 0.2 ? 'eq-sem-good' : v < -0.2 ? 'eq-sem-bad' : 'eq-sem-neutral'}">${Number(v).toFixed(2)}</span>
                </div>
              `).join('')}
            </div>
          </div>
        ` : ''}
      </div>
    `;

    document.getElementById('eq-tgp-close-modal').onclick = () => { modal.style.display = 'none'; };
    modal.onclick = (e) => { if (e.target === modal) modal.style.display = 'none'; };
  }

  function renderPanel() {
    const panel = document.getElementById(PANEL_ID);
    if (!panel) return;

    const openEntries = Object.entries(state.watching);
    const winners = state.mergedHistory.filter(isWinnerTrade);
    const losers = state.mergedHistory.filter(isLoserTrade);
    const bes = state.mergedHistory.filter((h) => !isWinnerTrade(h) && !isLoserTrade(h));
    const closedActionable = winners.length + losers.length;
    const winRatePct = closedActionable > 0 ? (winners.length / closedActionable) * 100 : 0;

    let floatUsd = 0;
    for (const [sym, w] of openEntries) {
      floatUsd += computeLiveTradeMetrics(sym, w).pnlUsd;
    }
    const realizedUsd = state.mergedHistory.reduce((a, b) => a + num(b.pnlUsd, (state.marginUsd * num(b.roePct, 0)) / 100), 0);
    const realizedRoeSum = state.mergedHistory.reduce((a, b) => a + num(b.roePct, 0), 0);

    const ml = ensureMlModel(state.mlModel);
    const topSuggestions = getTopScannerSuggestions();
    const thCfg = getLadderThresholds(null);

    let filteredHist = state.mergedHistory;
    if (state.historyFilter === 'WINNERS') filteredHist = winners;
    else if (state.historyFilter === 'LOSERS') filteredHist = losers;
    else if (state.historyFilter === 'BE') filteredHist = bes;

    const brain16Txt = state.mlBrain16
      ? `${state.mlBrain16.sampleCount || '--'} amostras • OOS ${state.mlBrain16.oosAccuracyPct ?? '--'}%`
      : 'Pronto p/ treinar no 1º fecho';

    const liqCount = Object.keys((state.liquidity24x7?.coins || state.liquidity24x7?.symbols || state.liquidity24x7 || {})).filter((k) => k.endsWith('USDT')).length;

    panel.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:14px;">

        <!-- 1. KPIs Gerais + Placar Real de Vencedoras vs Perdedoras ($50/trade) -->
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(165px,1fr));gap:10px;">
          <div class="eq-card" style="padding:12px;">
            <div style="font-size:11px;color:#8a8a95;">Abertas (${state.wsConnected ? '⚡ WS Live' : '↻ REST 15s'}${liqCount ? ` · Liq ${liqCount}` : ''})</div>
            <div class="eq-num" style="font-size:20px;font-weight:700;color:#fff;margin-top:2px;">${openEntries.length}</div>
            <div style="font-size:11px;color:#8a8a95;margin-top:2px;">Flutuante: <span id="eq-tgp-kpi-float" class="eq-num font-bold ${floatUsd >= 0 ? 'eq-sem-great' : 'eq-sem-bad'}">${fmtSigned(floatUsd, 2, ' USD')}</span></div>
          </div>

          <div class="eq-card" style="padding:12px;border-color:rgba(0,255,136,0.28);">
            <div style="font-size:11px;color:#8a8a95;">🏆 Moedas Vencedoras</div>
            <div class="eq-num eq-sem-great" style="font-size:20px;font-weight:700;margin-top:2px;">${winners.length}</div>
            <div class="eq-num" style="font-size:11px;color:#8a8a95;margin-top:2px;">Win Rate: <strong class="${winRatePct >= 60 ? 'eq-sem-great' : 'eq-sem-good'}">${closedActionable ? winRatePct.toFixed(1) + '%' : '--%'}</strong> (${bes.length} no 0x0)</div>
          </div>

          <div class="eq-card" style="padding:12px;border-color:rgba(255,30,66,0.28);">
            <div style="font-size:11px;color:#8a8a95;">🛑 Moedas Perdedoras</div>
            <div class="eq-num eq-sem-bad" style="font-size:20px;font-weight:700;margin-top:2px;">${losers.length}</div>
            <div class="eq-num" style="font-size:11px;color:#8a8a95;margin-top:2px;">Total Fechadas: <strong style="color:#fff;">${state.mergedHistory.length}</strong></div>
          </div>

          <div class="eq-card" style="padding:12px;">
            <div style="font-size:11px;color:#8a8a95;">Resultado Realizado ($${state.marginUsd}/trade)</div>
            <div class="eq-num ${realizedUsd >= 0 ? 'eq-sem-great' : 'eq-sem-bad'}" style="font-size:20px;font-weight:700;margin-top:2px;">${fmtSigned(realizedUsd, 2, ' USD')}</div>
            <div class="eq-num" style="font-size:11px;color:#8a8a95;margin-top:2px;">ROE Acumulado: ${fmtSigned(realizedRoeSum, 1, '%')}</div>
          </div>

          <div class="eq-card" style="padding:12px;">
            <div style="font-size:11px;color:#8a8a95;">🧠 IA de Entradas (16D Live)</div>
            <div class="eq-num eq-sem-great" style="font-size:13px;font-weight:700;margin-top:4px;">${esc(brain16Txt)}</div>
            <div style="margin-top:6px;display:flex;gap:6px;">
              <button id="eq-tgp-btn-retrain16" type="button" class="eq-btn" style="padding:3px 8px;font-size:11px;color:#00ff88;border-color:rgba(0,255,136,0.35);" ${state.training16Busy ? 'disabled' : ''}>
                ${state.training16Busy ? '⏳ Treinando...' : '⚡ Treinar IA 16D'}
              </button>
              <button id="eq-tgp-btn-csv" type="button" class="eq-btn" style="padding:3px 8px;font-size:11px;">⬇️ CSV</button>
            </div>
          </div>
        </div>

        <!-- Banner de Recuperação de Trades Órfãos -->
        ${state.orphanSymbols.length > 0 ? `
          <div class="eq-card" style="padding:12px 14px;border-color:rgba(249,115,22,0.45);background:rgba(249,115,22,0.06);display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;">
            <div style="font-size:12px;">
              <strong class="eq-sem-warn">🔄 Detectadas ${state.orphanSymbols.length} moeda(s) finalizadas anteriormente fora do placar:</strong>
              <span class="eq-num" style="color:#fff;margin-left:6px;">${state.orphanSymbols.map(esc).join(', ')}</span>
              <div style="font-size:11px;color:#8a8a95;margin-top:2px;">Toque na moeda para reconstruir os candles do período, marcá-la como Vencedora/Perdedora e treinar a IA 16D.</div>
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:6px;">
              ${state.orphanSymbols.map((s) => `
                <button data-recover-orphan="${esc(s)}" type="button" class="eq-btn" style="border-color:#f97316;color:#f97316;font-size:11px;padding:5px 10px;">
                  ⚡ Absorver ${esc(s)}
                </button>
              `).join('')}
              <button id="eq-tgp-dismiss-orphans" type="button" class="eq-btn" style="font-size:11px;padding:5px 9px;color:#8a8a95;">Ocultar</button>
            </div>
          </div>
        ` : ''}

        <!-- 2. Pegar Outras Moedas Manualmente no Paper Bot (Com Captura 16D na Entrada) -->
        <div class="eq-card" style="padding:14px;">
          <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;">
            <div>
              <div style="font-size:12px;font-weight:700;color:#fff;">🎯 Pegar Nova Moeda p/ Vigília &amp; Aprendizado IA</div>
              <div style="font-size:11px;color:#8a8a95;">Entra na Escada S0 (100% lote) capturando vec16 na entrada e, ao fechar, absorve toda a trajetória para a IA.</div>
            </div>
            ${topSuggestions.length ? `
              <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
                <span style="font-size:10px;color:#8a8a95;">Top Scanner agora:</span>
                ${topSuggestions.map((item) => `
                  <button data-pick-suggest="${esc(item.sym)}" type="button" class="eq-btn eq-num" style="padding:3px 8px;font-size:11px;border-color:#232329;">
                    ${esc(item.sym.replace(/USDT$/, ''))} <span class="eq-sem-great">${Math.round(item.sc)}</span>
                  </button>
                `).join('')}
              </div>
            ` : ''}
          </div>

          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(125px,1fr));gap:8px;align-items:end;">
            <div>
              <label style="display:block;font-size:10px;color:#8a8a95;margin-bottom:3px;">Moeda (Par USDT)</label>
              <input id="eq-tgp-new-sym" type="text" placeholder="Ex: BTWUSDT" class="eq-input eq-num" style="width:100%;text-transform:uppercase;" />
            </div>
            <div>
              <label style="display:block;font-size:10px;color:#8a8a95;margin-bottom:3px;">Direção</label>
              <select id="eq-tgp-new-side" class="eq-input" style="width:100%;">
                <option value="LONG">🟢 LONG (Compra)</option>
                <option value="SHORT">🔴 SHORT (Venda)</option>
              </select>
            </div>
            <div>
              <label style="display:block;font-size:10px;color:#8a8a95;margin-bottom:3px;">Alavancagem</label>
              <select id="eq-tgp-new-lev" class="eq-input eq-num" style="width:100%;">
                <option value="5">5x</option>
                <option value="10" selected>10x</option>
                <option value="15">15x</option>
                <option value="20">20x</option>
              </select>
            </div>
            <div>
              <label style="display:block;font-size:10px;color:#8a8a95;margin-bottom:3px;">Stop Inicial (%)</label>
              <input id="eq-tgp-new-stop" type="number" step="0.2" min="0.5" max="12" value="${num(state.cloudCfg.maxStopPct, 3.5)}" class="eq-input eq-num" style="width:100%;" />
            </div>
            <div>
              <button id="eq-tgp-btn-open-manual" type="button" class="eq-btn" style="width:100%;background:#00ff88;border-color:#00ff88;color:#050506;font-weight:700;padding:8px 12px;" ${state.openingBusy ? 'disabled' : ''}>
                ${state.openingBusy ? '⏳ Capturando...' : '➕ Entrar & Capturar 16D'}
              </button>
            </div>
          </div>
        </div>

        <!-- 3. Posições Abertas Agora (Com Escada 0–4 + Telemetria liquidity_24x7 + Fechamento Manual) -->
        <div class="eq-card" style="padding:14px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;">
            <div style="font-size:12px;font-weight:700;color:#fff;text-transform:uppercase;letter-spacing:0.04em;">
              📡 Operações Abertas • Escada 0–4 &amp; Liquidez 24/7 (${openEntries.length})
            </div>
            <button id="eq-tgp-btn-sync" type="button" class="eq-btn" style="padding:4px 10px;font-size:11px;">↻ Sincronizar Nuvem</button>
          </div>

          ${openEntries.length === 0 ? `
            <div style="text-align:center;padding:24px 12px;color:#8a8a95;font-size:12px;">
              Nenhuma operação aberta neste instante. O bot da nuvem adicionará automaticamente assim que disparar gatilho, ou escolha uma moeda acima.
            </div>
          ` : `
            <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(315px,1fr));gap:11px;">
              ${openEntries.map(([sym, w]) => {
                const m = computeLiveTradeMetrics(sym, w);
                const ld = m.ladder;
                const lq = m.liqTelemetry;
                const isClosing = state.closingSyms.has(sym);
                const sideBdg = m.side === 'SHORT' ? 'eq-bdg-bad' : 'eq-bdg-good';
                const roeTone = m.totalRoePct >= 15 ? 'eq-sem-great' : m.totalRoePct > 0.2 ? 'eq-sem-good' : m.totalRoePct < -0.2 ? 'eq-sem-bad' : 'eq-sem-neutral';
                const ageMin = Math.max(1, Math.round((Date.now() / 1000 - num(w.openedSec, Date.now() / 1000)) / 60));
                const lockedUsd = (state.marginUsd * m.realizedRoePct) / 100;

                return `
                  <div style="background:#050506;border:1px solid ${lq.vacuumAlert ? 'rgba(249,115,22,0.55)' : '#232329'};border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:9px;">
                    <!-- Topo: Par, Lado, Lote Livre e Tempo -->
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;">
                      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                        <strong class="eq-num" style="font-size:14px;color:#fff;">${esc(sym)}</strong>
                        <span class="eq-num ${sideBdg}" style="padding:2px 6px;border-radius:5px;font-size:10px;font-weight:700;">${m.side} ${m.lev}x</span>
                        <span class="eq-num eq-bdg-neutral" style="padding:2px 6px;border-radius:5px;font-size:10px;font-weight:700;">Lote ${ld.remPct}%</span>
                      </div>
                      <span class="eq-num" style="font-size:11px;color:#8a8a95;">${ageMin}m</span>
                    </div>

                    <!-- Selo + Barra da Nova Escada (stageLadder 0–4) -->
                    <div style="background:#0c0c0e;border:1px solid #232329;border-radius:9px;padding:8px 9px;">
                      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:6px;">
                        <span id="eq-tgp-stg-${esc(sym)}" class="eq-num ${ld.badgeCls}" style="padding:2px 7px;border-radius:5px;font-size:10.5px;font-weight:700;">
                          ${esc(ld.label)}
                        </span>
                        ${m.realizedRoePct > 0 ? `<span class="eq-num eq-sem-great" style="font-size:10.5px;font-weight:700;">Bolso: +${m.realizedRoePct.toFixed(1)}% (+$${lockedUsd.toFixed(2)})</span>` : `<span class="eq-num" style="font-size:10px;color:#8a8a95;">Estágio ${ld.stage}/4</span>`}
                      </div>
                      ${renderLadderStepsBar(ld.stage)}
                    </div>

                    <!-- Preço Ao Vivo + ROE / USD ($50 base) -->
                    <div style="display:flex;align-items:baseline;justify-content:space-between;background:#0c0c0e;border:1px solid #232329;border-radius:9px;padding:8px 10px;">
                      <div>
                        <div style="font-size:10px;color:#8a8a95;">Preço Atual</div>
                        <div id="eq-tgp-px-${esc(sym)}" class="eq-num" style="font-size:13.5px;font-weight:700;color:#fff;">$${fmtPx(m.px)}</div>
                      </div>
                      <div style="text-align:right;">
                        <div id="eq-tgp-roe-${esc(sym)}" class="eq-num font-bold text-sm ${roeTone}">${fmtSigned(m.totalRoePct, 1, '% ROE')}</div>
                        <div id="eq-tgp-usd-${esc(sym)}" class="eq-num text-xs font-semibold ${m.pnlUsd >= 0 ? 'eq-sem-good' : 'eq-sem-bad'}">${fmtSigned(m.pnlUsd, 2, ' USD')}</div>
                      </div>
                    </div>

                    <!-- Grade dos Níveis da Escada: Entrada, Stop, shieldPrice, liq1, liq2 e Pico/Calor -->
                    <div class="eq-num" style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;font-size:10.5px;background:#09090b;border:1px solid #1f1f26;border-radius:9px;padding:7px 8px;">
                      <div><span style="color:#8a8a95;font-size:9.5px;display:block;">Entrada</span>$${fmtPx(m.entry)}</div>
                      <div><span style="color:#8a8a95;font-size:9.5px;display:block;">Stop Atual</span><span class="${ld.beLocked ? 'eq-sem-good' : 'eq-sem-bad'}">$${fmtPx(w.stop)}</span></div>
                      <div><span style="color:#8a8a95;font-size:9.5px;display:block;">🛡️ Escudo 0x0</span>$${fmtPx(ld.shieldPrice)}</div>
                      <div><span style="color:#8a8a95;font-size:9.5px;display:block;">💰 P1 (+${ld.thresholds.p1Roe}%)</span><span class="${ld.p1Taken ? 'eq-sem-great' : ''}">$${fmtPx(ld.liq1)}</span></div>
                      <div><span style="color:#8a8a95;font-size:9.5px;display:block;">💰💰 P2 (+${ld.thresholds.p2Roe}%)</span><span class="${ld.p2Taken ? 'eq-sem-great' : ''}">$${fmtPx(ld.liq2)}</span></div>
                      <div><span style="color:#8a8a95;font-size:9.5px;display:block;">Pico / Calor</span><span id="eq-tgp-mfe-${esc(sym)}">+${m.mfePct.toFixed(1)}%/${m.maePct.toFixed(1)}%</span></div>
                    </div>

                    <!-- Telemetria Ao Vivo /encryptos_v5/liquidity_24x7.json -->
                    <div class="eq-num" style="background:#0c0c0e;border:1px solid #232329;border-radius:9px;padding:7px 9px;font-size:10.5px;display:flex;flex-direction:column;gap:4px;">
                      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;">
                        <span>🧭 Bússola F_liq: <strong class="${lq.fLiqCls}">${esc(lq.fLiqText)}</strong></span>
                        <span>💸 Funding: <strong class="${lq.fundingDanger ? 'eq-sem-bad' : 'eq-sem-neutral'}">${esc(lq.fundingText)}</strong></span>
                      </div>
                      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;">
                        <span style="color:#d4d4d8;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${esc(lq.wallText)}">🧱 ${esc(lq.wallText)}</span>
                        <div style="display:flex;gap:4px;">
                          ${lq.vacuumAlert ? '<span class="eq-bdg-warn" style="padding:1px 6px;border-radius:4px;font-size:9.5px;font-weight:700;">⚠️ VÁCUO</span>' : ''}
                          ${lq.spoofing ? '<span class="eq-bdg-bad" style="padding:1px 6px;border-radius:4px;font-size:9.5px;font-weight:700;">🎭 SPOOF</span>' : ''}
                        </div>
                      </div>
                    </div>

                    <div style="font-size:10.5px;color:#8a8a95;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(w.setupTag || 'Engine Cloud')}</div>

                    <!-- Botão Intacto de Fechamento Manual c/ Autópsia IA 16D + Link Gráfico -->
                    <div style="display:flex;gap:6px;padding-top:2px;">
                      <button data-close-absorb="${esc(sym)}" type="button" class="eq-btn" style="flex:1;background:#ffffff;border-color:#ffffff;color:#050506;font-weight:700;font-size:11.5px;" ${isClosing ? 'disabled' : ''}>
                        ${isClosing ? '⏳ Absorvendo & Treinando...' : '⚡ Fechar & Treinar IA'}
                      </button>
                      <a href="./chart.html?symbol=${encodeURIComponent(sym)}&tf=15m" class="eq-btn" style="text-decoration:none;padding:7px 10px;" title="Abrir no Supergráfico">📈</a>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          `}
        </div>

        <!-- 4. Histórico Auditado de Moedas Vencedoras vs. Perdedoras -->
        <div class="eq-card" style="padding:14px;">
          <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-bottom:12px;">
            <div>
              <div style="font-size:12px;font-weight:700;color:#fff;text-transform:uppercase;letter-spacing:0.04em;">
                🏁 Histórico de Moedas Vencedoras &amp; Perdedoras (Aprendizado IA)
              </div>
              <div style="font-size:11px;color:#8a8a95;">Toque em qualquer operação finalizada para abrir a Autópsia Forense, Fita eAssets e os 16 indicadores.</div>
            </div>
            <div style="display:flex;gap:5px;flex-wrap:wrap;">
              <button data-hfilter="ALL" type="button" class="eq-btn" style="padding:5px 10px;font-size:11px;${state.historyFilter === 'ALL' ? 'background:#fff;color:#050506;border-color:#fff;' : ''}">Todas (${state.mergedHistory.length})</button>
              <button data-hfilter="WINNERS" type="button" class="eq-btn" style="padding:5px 10px;font-size:11px;${state.historyFilter === 'WINNERS' ? 'background:#00ff88;color:#050506;border-color:#00ff88;' : 'color:#00ff88;'}">🏆 Vencedoras (${winners.length})</button>
              <button data-hfilter="LOSERS" type="button" class="eq-btn" style="padding:5px 10px;font-size:11px;${state.historyFilter === 'LOSERS' ? 'background:#ff1e42;color:#fff;border-color:#ff1e42;' : 'color:#ff1e42;'}">🛑 Perdedoras (${losers.length})</button>
              <button data-hfilter="BE" type="button" class="eq-btn" style="padding:5px 10px;font-size:11px;${state.historyFilter === 'BE' ? 'background:#9ca3af;color:#050506;border-color:#9ca3af;' : ''}">🛡️ 0x0 (${bes.length})</button>
            </div>
          </div>

          ${filteredHist.length === 0 ? `
            <div style="text-align:center;padding:22px;color:#8a8a95;font-size:12px;">
              Nenhuma moeda nesta categoria ainda. Assim que você ou o bot finalizarem uma posição, ela será marcada aqui com todo o contexto 16D.
            </div>
          ` : `
            <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:9px;">
              ${filteredHist.slice(0, 60).map((h) => {
                const win = isWinnerTrade(h);
                const loss = isLoserTrade(h);
                const bdg = win ? 'eq-bdg-great' : (loss ? 'eq-bdg-bad' : 'eq-bdg-neutral');
                const tagTxt = win ? '🏆 VENCEDORA' : (loss ? '🛑 PERDEDORA' : '🛡️ 0x0 / BE');
                const diag = h.forensicContext?.trajectory?.diagnosis || h.easStats?.flowDiag || h.reason || 'Registrada no histórico';
                const hLd = resolveStageLadderMeta(h, String(h.side || 'LONG').toUpperCase(), num(h.entry, 0), num(h.leverage, 10), num(h.roePct, 0));
                return `
                  <div data-open-forensic="${esc(h.id)}" style="cursor:pointer;background:#050506;border:1px solid ${win ? 'rgba(0,255,136,0.28)' : (loss ? 'rgba(255,30,66,0.28)' : '#232329')};border-radius:11px;padding:11px;display:flex;flex-direction:column;gap:6px;">
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
                      <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
                        <strong class="eq-num" style="font-size:13px;color:#fff;">${esc(h.symbol)}</strong>
                        <span class="eq-num ${h.side === 'SHORT' ? 'eq-bdg-bad' : 'eq-bdg-good'}" style="padding:1px 5px;border-radius:4px;font-size:10px;font-weight:700;">${esc(h.side)}</span>
                        <span class="eq-num eq-bdg-neutral" style="padding:1px 5px;border-radius:4px;font-size:9.5px;">S${hLd.stage}</span>
                        ${Array.isArray(h.vec16) ? '<span class="eq-num" style="padding:1px 5px;border-radius:4px;font-size:9px;background:#141418;color:#00ff88;border:1px solid rgba(0,255,136,0.3);">16D</span>' : ''}
                      </div>
                      <span class="eq-num ${bdg}" style="padding:2px 7px;border-radius:5px;font-size:10px;font-weight:700;">${tagTxt} ${fmtSigned(h.roePct, 1, '%')}</span>
                    </div>
                    <div class="eq-num" style="display:flex;justify-content:space-between;font-size:11px;color:#d4d4d8;">
                      <span>$${fmtPx(h.entry)} ➔ $${fmtPx(h.exit)}</span>
                      <span>Pico <strong class="eq-sem-good">+${num(h.mfePct, 0).toFixed(1)}%</strong> / Calor <strong class="eq-sem-bad">${num(h.maePct, 0).toFixed(1)}%</strong></span>
                    </div>
                    <div style="font-size:11px;color:#8a8a95;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(diag)}</div>
                    <div class="eq-num" style="display:flex;justify-content:space-between;font-size:10px;color:#8a8a95;">
                      <span>${fmtDateTime(h.closedAt || num(h.openedSec, 0) * 1000)} • ${fmtSigned(h.pnlUsd, 2, ' USD')}</span>
                      <span style="color:#fff;">Ver Autópsia 16D →</span>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          `}
        </div>

        <!-- 5. Cérebros LONG & SHORT + Controles Remotos Hot-Reload da Escada 0–4 -->
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(310px,1fr));gap:10px;">
          ${['LONG', 'SHORT'].map((side) => {
            const b = side === 'SHORT' ? ml.short : ml.long;
            const pairs = VEC8_NAMES.map((name, idx) => ({ name, w: Number(b.weights[idx] || 0) }))
              .sort((x, y) => Math.abs(y.w) - Math.abs(x.w))
              .slice(0, 4);
            return `
              <div class="eq-card" style="padding:13px;">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
                  <strong style="font-size:12px;color:#fff;">🧠 Cérebro Online ${side}</strong>
                  <span class="eq-num" style="font-size:11px;color:#8a8a95;">${b.wins}W (${b.megaWins}💎) / ${b.losses}L / ${b.breakevens}BE</span>
                </div>
                <div class="eq-num" style="font-size:11px;color:#8a8a95;margin-bottom:8px;">
                  ROE Acumulado: <strong class="${b.totalRoePct >= 0 ? 'eq-sem-great' : 'eq-sem-bad'}">${fmtSigned(b.totalRoePct, 1, '%')}</strong>
                  ${b.lossStreak >= 2 ? ` • <span class="eq-sem-warn">⚠️ ${b.lossStreak} stops seguidos (filtro apertado)</span>` : ''}
                </div>
                <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:6px;">
                  ${pairs.map((p) => `
                    <div style="background:#050506;border:1px solid #232329;border-radius:7px;padding:5px 8px;display:flex;justify-content:space-between;font-size:11px;">
                      <span style="color:#8a8a95;">${esc(p.name)}</span>
                      <span class="eq-num font-bold ${p.w >= 0 ? 'eq-sem-good' : 'eq-sem-bad'}">${p.w.toFixed(2)}</span>
                    </div>
                  `).join('')}
                </div>
              </div>
            `;
          }).join('')}

          <div class="eq-card" style="padding:13px;grid-column:1 / -1;">
            <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;">
              <div style="font-size:12px;font-weight:700;color:#fff;">☁️ Controle Remoto Bot Nuvem &amp; Escada 0–4 (Hot-Reload 25s)</div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                ${[
                  { k: 'LONG_ONLY', lbl: '🟢 Só LONG' },
                  { k: 'SHORT_ONLY', lbl: '🔴 Só SHORT' },
                  { k: 'BOTH', lbl: '⚡ LONG + SHORT' }
                ].map((m) => `
                  <button data-set-side="${m.k}" type="button" class="eq-btn" style="padding:6px 11px;font-size:11px;${String(state.cloudCfg.sideMode || 'BOTH').toUpperCase() === m.k ? 'background:#ffffff;color:#050506;border-color:#ffffff;font-weight:700;' : ''}">
                    ${m.lbl}
                  </button>
                `).join('')}
              </div>
            </div>

            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(125px,1fr));gap:8px;font-size:11px;">
              <div>
                <label style="color:#8a8a95;font-size:10px;display:block;margin-bottom:2px;">Stop Máx (%)</label>
                <input id="eq-cfg-stop" type="number" step="0.2" value="${num(state.cloudCfg.maxStopPct, 4.5)}" class="eq-input eq-num" style="width:100%;padding:6px 8px;" />
              </div>
              <div>
                <label style="color:#8a8a95;font-size:10px;display:block;margin-bottom:2px;">🛡️ Escudo 0x0 (ROE%)</label>
                <input id="eq-cfg-shield-roe" type="number" step="1" value="${thCfg.shieldRoe}" class="eq-input eq-num" style="width:100%;padding:6px 8px;" />
              </div>
              <div>
                <label style="color:#8a8a95;font-size:10px;display:block;margin-bottom:2px;">💰 P1 Lote (%) / ROE%</label>
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;">
                  <input id="eq-cfg-p1-pct" type="number" step="5" value="${thCfg.p1Pct}" title="Percentual do lote na 1ª parcial" class="eq-input eq-num" style="width:100%;padding:6px 6px;" />
                  <input id="eq-cfg-p1-roe" type="number" step="5" value="${thCfg.p1Roe}" title="ROE% de gatilho da 1ª parcial" class="eq-input eq-num" style="width:100%;padding:6px 6px;" />
                </div>
              </div>
              <div>
                <label style="color:#8a8a95;font-size:10px;display:block;margin-bottom:2px;">💰💰 P2 Lote (%) / ROE%</label>
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;">
                  <input id="eq-cfg-p2-pct" type="number" step="5" value="${thCfg.p2Pct}" title="Percentual do lote na 2ª parcial" class="eq-input eq-num" style="width:100%;padding:6px 6px;" />
                  <input id="eq-cfg-p2-roe" type="number" step="5" value="${thCfg.p2Roe}" title="ROE% de gatilho da 2ª parcial" class="eq-input eq-num" style="width:100%;padding:6px 6px;" />
                </div>
              </div>
              <div>
                <label style="color:#8a8a95;font-size:10px;display:block;margin-bottom:2px;">🏛️ Mega-Surf (ROE%)</label>
                <input id="eq-cfg-mega-roe" type="number" step="10" value="${thCfg.megaRoe}" class="eq-input eq-num" style="width:100%;padding:6px 8px;" />
              </div>
              <div>
                <label style="color:#8a8a95;font-size:10px;display:block;margin-bottom:2px;">OI_Trend Mín</label>
                <input id="eq-cfg-oi" type="number" step="0.2" value="${num(state.cloudCfg.minOiTrend, 1.2)}" class="eq-input eq-num" style="width:100%;padding:6px 8px;" />
              </div>
              <div>
                <label style="color:#8a8a95;font-size:10px;display:block;margin-bottom:2px;">Máx Abertas / ML Mín%</label>
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;">
                  <input id="eq-cfg-maxopen" type="number" step="1" min="1" max="15" value="${num(state.cloudCfg.maxOpenPositions, 6)}" class="eq-input eq-num" style="width:100%;padding:6px 6px;" />
                  <input id="eq-cfg-ml" type="number" step="1" value="${num(state.cloudCfg.mlMinProb, 46)}" class="eq-input eq-num" style="width:100%;padding:6px 6px;" />
                </div>
              </div>
            </div>

            <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;margin-top:10px;padding-top:10px;border-top:1px solid #232329;">
              <div style="display:flex;flex-wrap:wrap;gap:14px;font-size:11.5px;color:#d4d4d8;">
                <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;">
                  <input id="eq-cfg-rev" type="checkbox" ${state.cloudCfg.enableReversals !== false ? 'checked' : ''} />
                  <span>Reversões (Spring/UTAD)</span>
                </label>
                <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;">
                  <input id="eq-cfg-vac-tight" type="checkbox" ${state.cloudCfg.autoTightenVacuum ? 'checked' : ''} />
                  <span>Apertar Stop no Vácuo</span>
                </label>
                <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;">
                  <input id="eq-cfg-ml-on" type="checkbox" ${state.cloudCfg.mlEnabled !== false ? 'checked' : ''} />
                  <span>Veto ML Online</span>
                </label>
              </div>
              <button id="eq-cfg-save-btn" type="button" class="eq-btn" style="border-color:#00ff88;color:#00ff88;padding:7px 16px;">
                💾 Salvar Escada &amp; Parâmetros na Nuvem
              </button>
            </div>
          </div>
        </div>

      </div>
    `;
  }

  /* =========================================================================
     10. MONTAGEM NO DOM E DELEGAÇÃO DE EVENTOS (ZERO CONFLITO COM BACKTEST.HTML)
     ========================================================================= */
  function mountPaperTab() {
    if (document.getElementById(SWITCH_BAR_ID)) return;
    injectStyles();

    state.marginUsd = clamp(num(lsGet(LS_MARGIN_USD_KEY, 50), 50), 10, 10000);
    state.localHistory = loadLocalHistoryCompat();

    const switchBar = document.createElement('div');
    switchBar.id = SWITCH_BAR_ID;
    switchBar.innerHTML = `
      <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;background:#0c0c0e;border:1px solid #232329;border-radius:12px;padding:6px;">
        <div style="display:flex;flex-wrap:wrap;gap:6px;">
          <button id="eq-tgp-tab-lab" type="button" style="padding:8px 14px;border-radius:10px;background:#ffffff;color:#050506;font-weight:700;font-size:12px;display:inline-flex;align-items:center;gap:6px;cursor:pointer;border:1px solid #ffffff;">
            🧪 Backtest em Lote
          </button>
          <button id="eq-tgp-tab-paper" type="button" style="padding:8px 14px;border-radius:10px;background:#141418;color:#f4f4f5;font-weight:600;font-size:12px;display:inline-flex;align-items:center;gap:7px;cursor:pointer;border:1px solid #32323b;">
            <span>🤖📲 Paper Trade (Bot Telegram)</span>
            <span id="eq-tgp-open-pill" class="eq-num" style="padding:1px 7px;border-radius:999px;background:rgba(0,255,136,0.18);color:#00ff88;font-size:11px;font-weight:700;">0</span>
            <span id="eq-tgp-wl-pill" class="eq-num" style="padding:1px 7px;border-radius:999px;background:#232329;color:#d4d4d8;font-size:10px;">0W/0L</span>
          </button>
        </div>
        <a href="./signals-db.html" style="padding:6px 11px;border-radius:8px;background:#141418;border:1px solid #232329;color:#00ff88;font-size:11px;font-weight:600;text-decoration:none;" class="eq-num">
          🗄️ Abrir Banco de Sinais →
        </a>
      </div>
    `;

    const panel = document.createElement('section');
    panel.id = PANEL_ID;
    panel.style.display = 'none';

    const mainEl = document.querySelector('main');
    if (mainEl) {
      mainEl.insertBefore(panel, mainEl.firstChild);
      mainEl.insertBefore(switchBar, panel);
    } else {
      const anchor = document.getElementById('eq-unified-options-drawer-v1') || document.querySelector('header');
      if (anchor && anchor.parentNode) {
        anchor.insertAdjacentElement('afterend', switchBar);
        switchBar.insertAdjacentElement('afterend', panel);
      } else {
        document.body.insertBefore(panel, document.body.firstChild);
        document.body.insertBefore(switchBar, panel);
      }
    }

    document.getElementById('eq-tgp-tab-lab').addEventListener('click', () => toggleMainView('LAB'));
    document.getElementById('eq-tgp-tab-paper').addEventListener('click', () => toggleMainView('TG_PAPER'));

    document.addEventListener('click', (e) => {
      const closeBtn = e.target.closest('[data-close-absorb]');
      if (closeBtn) {
        e.preventDefault();
        closeAndAbsorbFullContext(closeBtn.getAttribute('data-close-absorb'));
        return;
      }

      const pickSug = e.target.closest('[data-pick-suggest]');
      if (pickSug) {
        e.preventDefault();
        const inp = document.getElementById('eq-tgp-new-sym');
        if (inp) inp.value = pickSug.getAttribute('data-pick-suggest');
        return;
      }

      const recOrphan = e.target.closest('[data-recover-orphan]');
      if (recOrphan) {
        e.preventDefault();
        recoverOrphanFinalizedCoin(recOrphan.getAttribute('data-recover-orphan'));
        return;
      }

      const hFilterBtn = e.target.closest('[data-hfilter]');
      if (hFilterBtn) {
        e.preventDefault();
        state.historyFilter = hFilterBtn.getAttribute('data-hfilter');
        renderPanel();
        return;
      }

      const forensicCard = e.target.closest('[data-open-forensic]');
      if (forensicCard) {
        e.preventDefault();
        openForensicModal(forensicCard.getAttribute('data-open-forensic'));
        return;
      }

      const sideBtn = e.target.closest('[data-set-side]');
      if (sideBtn) {
        e.preventDefault();
        saveCloudConfigPatch({ sideMode: sideBtn.getAttribute('data-set-side') });
        return;
      }

      if (e.target.id === 'eq-tgp-btn-open-manual') {
        e.preventDefault();
        const symVal = document.getElementById('eq-tgp-new-sym')?.value;
        const sideVal = document.getElementById('eq-tgp-new-side')?.value;
        const levVal = document.getElementById('eq-tgp-new-lev')?.value;
        const stopVal = document.getElementById('eq-tgp-new-stop')?.value;
        pickNewCoinIntoPaperBot(symVal, sideVal, levVal, stopVal);
        return;
      }

      if (e.target.id === 'eq-tgp-btn-sync') {
        e.preventDefault();
        syncFromFirebase().then(() => toast('Sincronizado com o Firebase (Estado + Liquidity 24x7)!', 'great'));
        return;
      }

      if (e.target.id === 'eq-tgp-btn-csv') {
        e.preventDefault();
        exportFullCsv();
        return;
      }

      if (e.target.id === 'eq-tgp-btn-retrain16') {
        e.preventDefault();
        retrainEntryAi16D(null).then((r) => {
          renderPanel();
          if (r?.ok) toast(`IA 16D das Entradas retreinada (${r.sampleCount} amostras • OOS ${r.oosAcc}%)!`, 'great');
          else toast(`Acumule pelo menos 4 trades fechados com 16D para treinar (atual: ${r?.count || 0}).`, 'warn');
        });
        return;
      }

      if (e.target.id === 'eq-tgp-dismiss-orphans') {
        e.preventDefault();
        const dis = lsGet(LS_DISMISSED_ORPHANS_KEY, {}) || {};
        for (const s of state.orphanSymbols) dis[s] = Date.now();
        lsSet(LS_DISMISSED_ORPHANS_KEY, dis);
        state.orphanSymbols = [];
        renderPanel();
        return;
      }

      if (e.target.id === 'eq-cfg-save-btn') {
        e.preventDefault();
        saveCloudConfigPatch({
          maxStopPct: clamp(num(document.getElementById('eq-cfg-stop')?.value, 4.5), 0.8, 9.5),
          shieldTriggerRoePct: clamp(num(document.getElementById('eq-cfg-shield-roe')?.value, 35), 5, 200),
          partialTakePct: clamp(num(document.getElementById('eq-cfg-p1-pct')?.value, 25), 5, 60),
          partialTriggerRoePct: clamp(num(document.getElementById('eq-cfg-p1-roe')?.value, 75), 10, 400),
          partial2TakePct: clamp(num(document.getElementById('eq-cfg-p2-pct')?.value, 25), 5, 60),
          partial2TriggerRoePct: clamp(num(document.getElementById('eq-cfg-p2-roe')?.value, 150), 20, 800),
          megaSurfRoePct: clamp(num(document.getElementById('eq-cfg-mega-roe')?.value, 350), 50, 2000),
          minOiTrend: num(document.getElementById('eq-cfg-oi')?.value, 1.2),
          maxOpenPositions: clamp(Math.round(num(document.getElementById('eq-cfg-maxopen')?.value, 6)), 1, 15),
          mlMinProb: clamp(num(document.getElementById('eq-cfg-ml')?.value, 46), 20, 85),
          enableReversals: Boolean(document.getElementById('eq-cfg-rev')?.checked),
          autoTightenVacuum: Boolean(document.getElementById('eq-cfg-vac-tight')?.checked),
          mlEnabled: Boolean(document.getElementById('eq-cfg-ml-on')?.checked)
        });
      }
    });

    syncFromFirebase();
    startBinanceFuturesWs();
    state.pollTimer = setInterval(syncFromFirebase, 15000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountPaperTab);
  } else {
    mountPaperTab();
  }

  window.EncryptosTelegramPaper = {
    VERSION,
    sync: syncFromFirebase,
    closeAndTrain: closeAndAbsorbFullContext,
    pickCoin: pickNewCoinIntoPaperBot,
    retrain16D: retrainEntryAi16D,
    exportCsv: exportFullCsv
  };
})();