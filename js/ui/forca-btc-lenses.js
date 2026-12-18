/**
 * ENCRYPTOS QUANT v5 — MÓDULO 4/5: HUB "FORÇA BTC" + 16 LENTES RÁPIDAS + CONTADOR "VIRARAM"
 * Arquivo Oficial: js/ui/forca-btc-lenses.js
 * Global / Node:   window.EncryptosForcaBtcLenses (v1.0.0)
 *
 * Responsabilidades (Zero-Build • UMD/IIFE • Safari iOS & Node.js 20 VM):
 *  1. Descompacta todas as moedas do standardized_latest (coins + matrix500) mantendo memória
 *     do snapshot anterior para detectar moedas que ACABARAM DE VIRAR (exp_btc:5m <= 0 -> > 0);
 *  2. Barra com 16 Lentes Operacionais de 1 toque:
 *     Cérebro, Minha lista, LTBs, Força BTC, Força RSI, Acordando, Correção, Alpha,
 *     Quedas Alpha, Flush, Dinheiro Grande, Dinheiro Lento, Incubadora, Mapa Liq, Muros e Simulador;
 *  3. Controles rápidos [ todas | no universo | viraram ] + busca anti-zoom iOS (16px) +
 *     10 botões de ordenação (exp BTC 5m, robôs/s, 15m, 1h, 4h, 1D, neg/min, RSI 1h, neg no dia, nome);
 *  4. Grid responsivo de Cards "Força BTC" com Sparkline SVG, exp BTC 5m em destaque, 4 caixas
 *     (15m / 1h / 4h / 1D), RSI 1h, veio do fundo, LSR 4h, "robôs/s LIGADOS", neg/min e negócios no dia;
 *  5. Integração cruzada automática com Módulo 1 (F1-F6), Módulo 2 (LTBs) e Módulo 3 (Regime BTC).
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(root);
  } else {
    root.EncryptosForcaBtcLenses = factory(root);
  }
})(typeof globalThis !== 'undefined' ? globalThis : window, function (root) {

  var VERSION = '1.0.0';
  var STYLE_ID = 'eq-forca-btc-lenses-style-v1';
  var LS_PREFS_KEY = 'eq5_forca_btc_prefs_v1';
  var LS_WATCHLIST_KEY = 'eq5_my_watchlist_v1';
  var LS_PREV_EXP_KEY = 'eq5_prev_expbtc5m_v1';

  /* =========================================================================
   * 1. CATÁLOGO DAS 16 LENTES OPERACIONAIS
   * ========================================================================= */
  var LENS_DEFS = Object.freeze([
    { id: 'cerebro',        icon: '🧠', label: 'Cérebro',        desc: 'Top convicção: força relativa + fluxo OI↑/LSR↓ + robôs ligados + F3/F4.' },
    { id: 'minha_lista',    icon: '★',  label: 'Minha lista',    desc: 'Seus ativos favoritados com a estrela (salvos no aparelho).' },
    { id: 'ltbs',           icon: '📐', label: 'LTBs',           desc: 'Ativos rompendo ou testando LTB (1h/4h) com força relativa positiva.' },
    { id: 'forca_btc',      icon: '⚓', label: 'Força BTC',      desc: 'exp BTC com a conta do painel: o quanto o preço em BTC está acima (+) ou abaixo (-) da curva.' },
    { id: 'forca_rsi',      icon: '📈', label: 'Força RSI',      desc: 'RSI saudável em zona de aceleração (52–72) sem exaustão extrema.' },
    { id: 'acordando',      icon: '⏰', label: 'Acordando',      desc: 'Moedas que acabaram de virar exp BTC 5m ou aceleraram robôs/s saindo do silêncio.' },
    { id: 'correcao',       icon: '〰', label: 'Correção',       desc: 'Pullback raso (exp BTC 5m negativo/neutro) dentro de 1h e 4h ainda positivos (Reload LPS).' },
    { id: 'alpha',          icon: '✦',  label: 'Alpha',          desc: 'Líderes desacopladas ganhando forte contra o BTC em múltiplos tempos gráficos.' },
    { id: 'quedas_alpha',   icon: '↓',  label: 'Quedas Alpha',   desc: 'Moedas que lideravam no 4h/1D mas estão devolvendo forte no curto prazo (5m/15m).' },
    { id: 'flush',          icon: '⚡', label: 'Flush',          desc: 'Limpeza rápida de alavancados (exp 5m negativo + robôs altos + LSR/OI em choque).' },
    { id: 'dinheiro_grande',icon: '↗',  label: 'Dinheiro Grande',desc: 'Injeção institucional: OI subindo + LSR caindo + robôs/s ligados.' },
    { id: 'dinheiro_lento', icon: '⏳', label: 'Dinheiro Lento', desc: 'Acumulação silenciosa em Range R3–R5 com OI 4h positivo antes do salto HFT.' },
    { id: 'incubadora',     icon: '🧪', label: 'Incubadora',     desc: 'Padrão Sessions: acumulou força contra BTC mas esfriou na mola pronta para re-ignição.' },
    { id: 'mapa_liq',       icon: '🧲', label: 'Mapa Liq',       desc: 'Desequilíbrio extremo de LSR (Short Squeeze potencial ou Long Trap) com OI ativo.' },
    { id: 'muros',          icon: '▦',  label: 'Muros',          desc: 'Alto giro diário e atividade concentrada próxima de bordas de liquidez.' },
    { id: 'simulador',      icon: '▷',  label: 'Simulador',      desc: 'Abre o Laboratório Backtest / Paper Bot ou filtra candidatas prontas para simulação.' }
  ]);

  var SORT_OPTIONS = Object.freeze([
    { id: 'expBtc5',  label: 'exp BTC 5m' },
    { id: 'robots',   label: 'robôs/s' },
    { id: 'expBtc15', label: '15m' },
    { id: 'expBtc1h', label: '1h' },
    { id: 'expBtc4h', label: '4h' },
    { id: 'expBtc1d', label: '1D' },
    { id: 'negMin',   label: 'neg/min' },
    { id: 'rsi1h',    label: 'RSI 1h' },
    { id: 'trades1d', label: 'neg no dia' },
    { id: 'name',     label: 'nome' }
  ]);

  /* =========================================================================
   * 2. UTILITÁRIOS SEGUROS & FORMATAÇÃO
   * ========================================================================= */
  function num(v, fb) {
    var fallback = fb === undefined ? null : fb;
    if (v === null || v === undefined || v === '') return fallback;
    var n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  }

  function clamp(v, lo, hi) {
    var n = Number(v);
    if (!Number.isFinite(n)) return lo;
    return n < lo ? lo : (n > hi ? hi : n);
  }

  function normSym(raw) {
    var s = String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!s) return 'BTCUSDT';
    return s.endsWith('USDT') ? s : s + 'USDT';
  }

  function shortSym(sym) {
    return normSym(sym).replace(/USDT$/, '');
  }

  function escHtml(str) {
    return String(str === null || str === undefined ? '' : str).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] || c;
    });
  }

  function fmtPrice(p) {
    var n = Number(p);
    if (!Number.isFinite(n) || n <= 0) return '--';
    if (n >= 10000) return n.toFixed(1);
    if (n >= 100) return n.toFixed(2);
    if (n >= 1) return n.toFixed(4);
    if (n >= 0.01) return n.toFixed(5);
    return n.toFixed(6);
  }

  function fmtSigned(v, dec, suf) {
    var d = dec === undefined ? 2 : dec;
    var s = suf === undefined ? '' : suf;
    var n = Number(v);
    if (!Number.isFinite(n)) return '--';
    return (n >= 0 ? '+' : '') + n.toFixed(d) + s;
  }

  function fmtCompactCount(v) {
    var n = Number(v);
    if (!Number.isFinite(n) || n <= 0) return '--';
    if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return Math.round(n / 1e3) + 'K';
    return String(Math.round(n));
  }

  function safeLsGet(key, fb) {
    try {
      if (typeof localStorage === 'undefined') return fb;
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fb;
    } catch (_) { return fb; }
  }

  function safeLsSet(key, val) {
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(key, JSON.stringify(val));
    } catch (_) {}
  }

  function readEasSeries(coinObj, key) {
    if (!coinObj || typeof coinObj !== 'object') return [];
    var raw = coinObj[key];
    if (Array.isArray(raw)) {
      var out = [];
      for (var i = 0; i < raw.length; i++) {
        var it = raw[i];
        var v = Array.isArray(it) ? num(it[it.length - 1], null) : num(it, null);
        if (v !== null) out.push(v);
      }
      return out;
    }
    var sc = num(raw, null);
    return sc !== null ? [sc] : [];
  }

  function readEasLast(coinObj, key, fb) {
    var ser = readEasSeries(coinObj, key);
    if (ser.length) return ser[ser.length - 1];
    return fb === undefined ? null : fb;
  }

  /* =========================================================================
   * 3. EXTRAÇÃO UNIFICADA (50 DETALHADAS + MATRIX500) & DETECTOR "VIRARAM"
   * ========================================================================= */
  var state = {
    open: false,
    lens: 'forca_btc',
    scope: 'all', // 'all' | 'universe' | 'flipped'
    sortBy: 'expBtc5',
    sortDesc: true,
    search: '',
    maxCards: 48,
    watchlist: {},
    prevExpBtc5Map: {},
    flippedSet: {},
    ltbCache: {},
    ltbScanning: false,
    items: []
  };

  function loadPrefs() {
    var p = safeLsGet(LS_PREFS_KEY, null);
    if (p && typeof p === 'object') {

      if (p.lens) state.lens = String(p.lens);
      if (typeof p.sortDesc === 'boolean') state.sortDesc = p.sortDesc;
      if (p.sortBy) state.sortBy = String(p.sortBy);
    }
    var wl = safeLsGet(LS_WATCHLIST_KEY, null);
    if (wl && typeof wl === 'object') state.watchlist = wl;
    var prev = safeLsGet(LS_PREV_EXP_KEY, null);
    if (prev && typeof prev === 'object') state.prevExpBtc5Map = prev;
  }

  function savePrefs() {
    safeLsSet(LS_PREFS_KEY, { lens: state.lens, sortBy: state.sortBy, sortDesc: state.sortDesc });
  }

  function saveWatchlist() {
    safeLsSet(LS_WATCHLIST_KEY, state.watchlist);
  }

  function getCloudBatchRaw() {
    if (root && root.__ENCRYPTOS_CLOUD_LATEST__ && typeof root.__ENCRYPTOS_CLOUD_LATEST__ === 'object') {
      return root.__ENCRYPTOS_CLOUD_LATEST__;
    }
    return safeLsGet('eq_cloud_standardized_latest_v1', null) || {};
  }

  function extractUniverseItems(batchRaw) {
    var batch = batchRaw || getCloudBatchRaw();
    var coinsObj = (batch && (batch.coins || batch.data)) || {};
    var matrix = batch && batch.matrix && Array.isArray(batch.matrix.cols) && batch.matrix.rows ? batch.matrix : null;
    var btcObj = coinsObj.BTCUSDT || null;

    var colIdx = {};
    if (matrix) {
      for (var ci = 0; ci < matrix.cols.length; ci++) colIdx[matrix.cols[ci]] = ci;
    }

    var allSymsSet = new Set();
    Object.keys(coinsObj).forEach(function (s) {
      if (s.endsWith('USDT') && coinsObj[s] && typeof coinsObj[s] === 'object') allSymsSet.add(s);
    });
    if (matrix) {
      Object.keys(matrix.rows).forEach(function (s) {
        var norm = normSym(s);
        if (norm.endsWith('USDT')) allSymsSet.add(norm);
      });
    }

    var nextPrevMap = {};
    var flippedNow = {};
    var items = [];

    allSymsSet.forEach(function (sym) {
      if (sym === 'BTCUSDT') return;
      var c = coinsObj[sym] || null;
      var mRow = matrix ? (matrix.rows[sym] || matrix.rows[shortSym(sym)] || null) : null;
      var mGet = function (colName) {
        if (!mRow) return null;
        var pos = colIdx[colName];
        if (pos === undefined || pos >= mRow.length) return null;
        return num(mRow[pos], null);
      };

      var price = readEasLast(c, 'price', null);
      if (price === null) price = mGet('p');
      if (!price || price <= 0) return;

      var getExp = function (tfKey, mCol) {
        var v = readEasLast(c, 'exp:' + tfKey, null);
        return v !== null ? v : mGet(mCol);
      };
      var getEb = function (tfKey, mCol) {
        var v = readEasLast(c, 'exp_btc:' + tfKey, null);
        if (v !== null) return v;
        var mv = mGet(mCol);
        if (mv !== null) return mv;
        var eu = getExp(tfKey, mCol ? mCol.replace('eb', 'e') : null);
        var beu = readEasLast(btcObj, 'exp:' + tfKey, null);
        if (eu !== null && beu !== null) return Number((eu - beu).toFixed(2));
        return null;
      };

      var eb5Series = readEasSeries(c, 'exp_btc:5m');
      var exp5Series = readEasSeries(c, 'exp:5m');
      var eb15Series = readEasSeries(c, 'exp_btc:15m');

      var eb5 = getEb('5m', 'eb5');
      var eb15 = getEb('15m', 'eb15');
      var eb1h = getEb('1h', 'eb1h');
      var eb4h = getEb('4h', 'eb4h');
      var eb1d = getEb('1D', 'eb1d');

      var exp5 = getExp('5m', 'e5');
      var exp15 = getExp('15m', 'e15');
      var exp1h = getExp('1h', 'e1h');
      var exp4h = getExp('4h', 'e4h');

      if (eb5 === null) eb5 = exp5 !== null ? exp5 : 0;
      if (eb15 === null) eb15 = exp15 !== null ? exp15 : eb5;
      if (eb1h === null) eb1h = exp1h !== null ? exp1h : eb15;
      if (eb4h === null) eb4h = exp4h !== null ? exp4h : eb1h;
      if (eb1d === null) eb1d = readEasLast(c, 'price_change:1D', 0) || 0;

      // Detector "VIRARAM": exp_btc:5m cruzou de <= 0 para > 0 (na série ou vs snapshot anterior)
      var prevSaved = num(state.prevExpBtc5Map[sym], null);
      var flippedFromSeries = eb5Series.length >= 2 && eb5Series[eb5Series.length - 1] > 0.05 && eb5Series[eb5Series.length - 2] <= 0.05;
      var flippedFromPrevSnap = prevSaved !== null && prevSaved <= 0.05 && eb5 > 0.05;
      var flipped = Boolean(flippedFromSeries || flippedFromPrevSnap);
      if (flipped) flippedNow[sym] = true;
      nextPrevMap[sym] = Number(eb5.toFixed(2));

      // Sparkline prioritária: exp_btc:5m (ou exp:5m / exp_btc:15m / linha sintética 5 pontos MTF)
      var spark = eb5Series.length >= 4
        ? eb5Series.slice(-16)
        : (exp5Series.length >= 4
          ? exp5Series.slice(-16)
          : (eb15Series.length >= 4 ? eb15Series.slice(-16) : [eb1d * 0.15, eb4h * 0.35, eb1h * 0.65, eb15, eb5]));

      var minSpark = spark.length ? Math.min.apply(null, spark) : eb5;
      var cameFromBottom = Number((eb5 - minSpark).toFixed(2));

      var rsi5 = readEasLast(c, 'rsi:5m', null);
      if (rsi5 === null) rsi5 = mGet('rsi5');
      var rsi30 = readEasLast(c, 'rsi:30m', null);
      var rsi1h = rsi30 !== null ? rsi30 : (rsi5 !== null ? rsi5 : 50);

      var lsr5 = readEasLast(c, 'lsr:5m', null);
      if (lsr5 === null) lsr5 = mGet('lsr');
      var lsrTr5 = readEasLast(c, 'lsr_trend:5m', null);
      var lsrTr4h = readEasLast(c, 'lsr_trend:4h', null);
      if (lsrTr4h === null) lsrTr4h = lsrTr5 !== null ? lsrTr5 : 0;

      var oiTr5 = readEasLast(c, 'oi_trend:5m', null);
      if (oiTr5 === null) oiTr5 = mGet('oi5');
      var oiTr4h = readEasLast(c, 'oi_trend:4h', null);
      if (oiTr4h === null) oiTr4h = mGet('oi4h');

      var tps1m = readEasLast(c, 'trades_second:1m', null);
      if (tps1m === null) tps1m = mGet('tps1');
      var tps5m = readEasLast(c, 'trades_second:5m', null);
      if (tps5m === null) tps5m = mGet('tps5');
      var tps30m = readEasLast(c, 'trades_second:30m', null);
      var robotsSec = Math.round(tps1m !== null ? tps1m : (tps5m !== null ? tps5m : 0));
      var baseTps = Math.max(0.5, tps30m !== null ? tps30m : (tps5m !== null ? tps5m : 1));
      var robotsRatio = Number(((tps1m !== null ? tps1m : robotsSec) / baseTps).toFixed(2));
      var trdLvl1m = readEasLast(c, 'trades_level:1m', null);
      if (trdLvl1m === null) trdLvl1m = mGet('tl1') || 0;
      var robotsOn = robotsSec >= 18 || robotsRatio >= 1.35 || trdLvl1m >= 2;

      var negMin5m = readEasLast(c, 'trades_minute:5m', null);
      if (negMin5m === null) negMin5m = robotsSec * 60;
      var negMin1h = readEasLast(c, 'trades_minute:30m', null);
      if (negMin1h === null) negMin1h = negMin5m * 0.75;
      var trades1d = readEasLast(c, 'trades:1D', null);
      if (trades1d === null) trades1d = mGet('trd1d') || (negMin1h * 1440);

      var rngMax = Math.max(
        readEasLast(c, 'range_level:5m', 0) || 0,
        readEasLast(c, 'range_level:15m', 0) || 0,
        readEasLast(c, 'range_level:1h', 0) || 0,
        readEasLast(c, 'range_level:4h', 0) || 0,
        mGet('rng') || 0
      );

      var chg24h = readEasLast(c, 'price_change:1D', null);
      if (chg24h === null) chg24h = mGet('c1d') || 0;

      var sess = (c && c.__session) || null;
      var cooled = Boolean(sess && sess.cooled);
      var stage = num(c && c.__stage, mGet('stg') || 0);
      var inUniverse = Boolean(c) || robotsSec >= 8 || Math.abs(eb5) >= 1.5;

      // Score unificado para a lente "Cérebro"
      var brainScore = Math.round(clamp(
        20 +
        clamp(eb5 * 2.2, -15, 24) +
        clamp(eb1h * 0.8, -10, 14) +
        clamp((oiTr5 !== null ? oiTr5 : (oiTr4h || 0) * 0.2) * 2.5, -10, 18) +
        clamp(-(lsrTr4h || 0) * 0.45, -8, 14) +
        (robotsOn ? 14 : 0) +
        (rngMax >= 3 ? 10 : 0) +
        (flipped ? 10 : 0) -
        (rsi1h > 78 ? 14 : 0),
        1, 99
      ));

      var isAlpha = eb1h > 5 && eb4h > 10 && (eb15 > 0 || eb5 > 0);

      items.push({
        symbol: sym,
        shortSym: shortSym(sym),
        price: price,
        chg24h: Number((chg24h || 0).toFixed(2)),
        expBtc5: Number(eb5.toFixed(2)),
        expBtc15: Number(eb15.toFixed(2)),
        expBtc1h: Number(eb1h.toFixed(2)),
        expBtc4h: Number(eb4h.toFixed(2)),
        expBtc1d: Number(eb1d.toFixed(2)),
        exp5: exp5 !== null ? Number(exp5.toFixed(2)) : 0,
        rsi1h: Number(rsi1h.toFixed(0)),
        rsi5: rsi5 !== null ? Number(rsi5.toFixed(1)) : Number(rsi1h.toFixed(1)),
        cameFromBottom: cameFromBottom,
        lsr5: lsr5,
        lsrTr4h: Number((lsrTr4h || 0).toFixed(1)),
        oiTr5: oiTr5,
        oiTr4h: oiTr4h,
        robotsSec: robotsSec,
        robotsRatio: robotsRatio,
        robotsOn: robotsOn,
        trdLvl1m: trdLvl1m,
        negMin5m: Math.round(negMin5m || 0),
        negMin1h: Math.round(negMin1h || 0),
        trades1d: Math.round(trades1d || 0),
        rngMax: rngMax,
        cooled: cooled,
        stage: stage,
        inUniverse: inUniverse,
        flipped: flipped,
        isAlpha: isAlpha,
        brainScore: brainScore,
        spark: spark
      });
    });

    if (Object.keys(nextPrevMap).length > 0) {
      state.prevExpBtc5Map = nextPrevMap;
      state.flippedSet = flippedNow;
      safeLsSet(LS_PREV_EXP_KEY, nextPrevMap);
    }

    state.items = items;
    return items;
  }

  /* =========================================================================
   * 4. FILTROS DAS 16 LENTES & ORDENAÇÃO
   * ========================================================================= */
  function filterByLens(items, lensId) {
    return items.filter(function (it) {
      switch (lensId) {
        case 'cerebro':
          return it.brainScore >= 58 && (it.expBtc5 > 0 || it.expBtc15 > 0);
        case 'minha_lista':
          return Boolean(state.watchlist[it.symbol]);
        case 'ltbs': {
          var ltb = state.ltbCache[it.symbol];
          if (ltb) return Boolean(ltb.brokenLtb || ltb.activeLtb);
          return it.expBtc5 > 0 && (it.flipped || it.cameFromBottom >= 1.5 || it.rngMax >= 3);
        }
        case 'forca_btc':
          return true;
        case 'forca_rsi':
          return it.rsi1h >= 52 && it.rsi1h <= 74 && it.expBtc5 > 0;
        case 'acordando':
          return it.flipped || (it.expBtc5 > 0 && it.cameFromBottom >= 1.2 && (it.robotsOn || it.trdLvl1m >= 1));
        case 'correcao':
          return it.expBtc5 <= 0.6 && it.expBtc1h > 1.5 && it.expBtc4h > 2.0;
        case 'alpha':
          return it.isAlpha || (it.expBtc1h > 4 && it.expBtc4h > 6);
        case 'quedas_alpha':
          return (it.expBtc4h > 8 || it.expBtc1d > 15) && it.expBtc5 < -0.8;
        case 'flush':
          return it.expBtc5 < -1.5 && (it.robotsOn || it.trdLvl1m >= 2 || (it.oiTr5 !== null && it.oiTr5 < -1));
        case 'dinheiro_grande':
          return ((it.oiTr5 !== null && it.oiTr5 > 0.5) || (it.oiTr4h !== null && it.oiTr4h > 4)) && it.lsrTr4h < 0 && it.robotsOn;
        case 'dinheiro_lento':
          return it.rngMax >= 3 && ((it.oiTr4h !== null && it.oiTr4h > 1.5) || it.lsrTr4h < -2) && !it.robotsOn;
        case 'incubadora':
          return it.cooled || (it.rngMax >= 3 && it.expBtc4h > 2 && Math.abs(it.expBtc5) <= 2.5);
        case 'mapa_liq':
          return (it.lsr5 !== null && (it.lsr5 <= 1.05 || it.lsr5 >= 1.85)) || Math.abs(it.lsrTr4h) >= 8;
        case 'muros':
          return it.trades1d >= 250000 || it.negMin5m >= 800;
        case 'simulador':
          return it.brainScore >= 52;
        default:
          return true;
      }
    });
  }

  function sortItems(items, sortId, desc) {
    var mult = desc ? -1 : 1;
    return items.slice().sort(function (a, b) {
      if (sortId === 'name') {
        return a.shortSym.localeCompare(b.shortSym) * (desc ? 1 : -1);
      }
      var mapVal = function (x) {
        switch (sortId) {
          case 'robots': return x.robotsSec;
          case 'expBtc15': return x.expBtc15;
          case 'expBtc1h': return x.expBtc1h;
          case 'expBtc4h': return x.expBtc4h;
          case 'expBtc1d': return x.expBtc1d;
          case 'negMin': return x.negMin5m;
          case 'rsi1h': return x.rsi1h;
          case 'trades1d': return x.trades1d;
          default: return x.expBtc5;
        }
      };
      return (mapVal(a) - mapVal(b)) * mult;
    });
  }

  async function scanTopLtbsIfAvailable() {
    if (state.ltbScanning) return;
    if (!root || !root.EncryptosTrendlinesLtb || typeof root.EncryptosTrendlinesLtb.scanSymbolsForLtbBreakouts !== 'function') return;
    state.ltbScanning = true;
    renderHostDom();
    try {
      var topSyms = sortItems(state.items, 'expBtc5', true).slice(0, 16).map(function (x) { return x.symbol; });
      var res = await root.EncryptosTrendlinesLtb.scanSymbolsForLtbBreakouts(topSyms, '1h');
      for (var i = 0; i < res.length; i++) {
        state.ltbCache[res[i].symbol] = res[i];
      }
    } catch (_) {
    } finally {
      state.ltbScanning = false;
      renderHostDom();
    }
  }

  /* =========================================================================
   * 5. INTERFACE STEALTH CARBONO (16 LENTES + CARDS FORÇA BTC + SPARKLINES)
   * ========================================================================= */
  function injectStyles() {
    if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
    var st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent =
      '.eq-m4-shell{background:#0c0c0e;border:1px solid #232329;border-radius:16px;padding:12px 14px;margin:10px 0 14px 0;color:#f4f4f5;font-family:"Inter",-apple-system,sans-serif;}' +
      '.eq-m4-mono{font-family:"JetBrains Mono",ui-monospace,monospace;font-variant-numeric:tabular-nums;}' +
      '.eq-m4-lenses{display:flex;flex-wrap:wrap;gap:5px;padding-bottom:10px;border-bottom:1px solid #232329;}' +
      '.eq-m4-lens-btn{display:inline-flex;align-items:center;gap:5px;height:28px;padding:0 10px;border-radius:8px;background:#141418;border:1px solid #232329;color:#a1a1aa;font-size:11px;font-weight:600;cursor:pointer;white-space:nowrap;transition:all .14s ease;}' +
      '.eq-m4-lens-btn:hover{background:#1c1c22;color:#ffffff;border-color:#32323b;}' +
      '.eq-m4-lens-btn.is-active{background:rgba(0,255,136,0.14);border-color:#00ff88;color:#00ff88;font-weight:700;}' +
      '.eq-m4-lens-cnt{font-family:"JetBrains Mono",monospace;font-size:9.5px;padding:0 4px;border-radius:4px;background:#050506;color:#8a8a95;}' +
      '.eq-m4-lens-btn.is-active .eq-m4-lens-cnt{background:rgba(0,255,136,0.2);color:#00ff88;}' +
      '.eq-m4-pill{display:inline-flex;align-items:center;gap:5px;height:26px;padding:0 9px;border-radius:7px;background:#141418;border:1px solid #232329;color:#a1a1aa;font-size:10.5px;font-weight:700;cursor:pointer;white-space:nowrap;}' +
      '.eq-m4-pill.is-on{background:#ffffff;border-color:#ffffff;color:#050506;}' +
      '.eq-m4-pill.is-flip{background:rgba(0,255,136,0.14);border-color:rgba(0,255,136,0.5);color:#00ff88;}' +
      '.eq-m4-sort-btn{padding:3px 7px;border-radius:6px;background:transparent;border:1px solid #232329;color:#8a8a95;font-size:10px;font-family:"JetBrains Mono",monospace;cursor:pointer;white-space:nowrap;}' +
      '.eq-m4-sort-btn.is-on{background:#1c1c24;border-color:#00ff88;color:#00ff88;font-weight:700;}' +
      '.eq-m4-grid{display:grid;grid-template-columns:1fr;gap:10px;margin-top:10px;}' +
      '@media(min-width:640px){.eq-m4-grid{grid-template-columns:repeat(2,minmax(0,1fr));}}' +
      '@media(min-width:1024px){.eq-m4-grid{grid-template-columns:repeat(3,minmax(0,1fr));}}' +
      '@media(min-width:1360px){.eq-m4-grid{grid-template-columns:repeat(4,minmax(0,1fr));}}' +
      '.eq-m4-card{background:#050506;border:1px solid #232329;border-radius:13px;padding:11px 12px;display:flex;flex-direction:column;gap:8px;cursor:pointer;transition:border-color .16s ease,transform .12s ease;}' +
      '.eq-m4-card:hover{border-color:#32323b;}' +
      '.eq-m4-card.is-flipped{border-color:rgba(0,255,136,0.45);box-shadow:0 0 18px rgba(0,255,136,0.06);}' +
      '.eq-m4-tf4{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:4px;}' +
      '.eq-m4-tfbox{background:#0c0c0e;border:1px solid #1c1c22;border-radius:7px;padding:4px 3px;text-align:center;}' +
      '.eq-m4-kv{display:flex;align-items:center;justify-content:space-between;font-size:10.5px;color:#8a8a95;line-height:1.45;}' +
      '.eq-m4-star{background:transparent;border:0;color:#585862;cursor:pointer;font-size:14px;padding:0 2px;line-height:1;}' +
      '.eq-m4-star.is-fav{color:#f59e0b;}' +
      '.eq-m4-topbtn{padding:4px 9px;border-radius:8px;background:#141418;border:1px solid #32323b;color:#f4f4f5;font-size:11px;font-weight:700;cursor:pointer;white-space:nowrap;}' +
      '.eq-m4-topbtn.is-on{background:#00ff88;border-color:#00ff88;color:#050506;}';
    document.head.appendChild(st);
  }

  function buildCardSparklineSvg(values, isPositive) {
    var ptsArr = Array.isArray(values) && values.length >= 2 ? values : [0, 0];
    var minV = Math.min.apply(null, ptsArr);
    var maxV = Math.max.apply(null, ptsArr);
    var span = Math.max(maxV - minV, 0.05);
    var W = 220, H = 38;
    var lastX = W, lastY = H / 2;

    var pts = ptsArr.map(function (v, idx) {
      var x = 4 + (idx / (ptsArr.length - 1)) * (W - 10);
      var y = (H - 5) - ((v - minV) / span) * (H - 10);
      if (idx === ptsArr.length - 1) { lastX = x; lastY = y; }
      return x.toFixed(1) + ',' + y.toFixed(1);
    }).join(' ');

    var stroke = isPositive ? '#00ff88' : '#ff1e42';
    var dotCol = isPositive ? '#f59e0b' : '#ff1e42';

    return '<svg width="100%" height="38" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" fill="none">' +
      '<polyline points="' + pts + '" stroke="' + stroke + '" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" opacity="0.9"/>' +
      '<circle cx="' + lastX.toFixed(1) + '" cy="' + lastY.toFixed(1) + '" r="3.2" fill="' + dotCol + '"/>' +
    '</svg>';
  }

  function renderSingleForcaCardHtml(it) {
    var fav = Boolean(state.watchlist[it.symbol]);
    var pos5 = it.expBtc5 >= 0;
    var bigCol = it.expBtc5 >= 5 ? 'sem-great' : (it.expBtc5 > 0 ? 'sem-good' : (it.expBtc5 <= -5 ? 'sem-bad' : 'sem-warn'));
    var lsrTxt = (it.lsrTr4h < 0 ? '↓ ' : (it.lsrTr4h > 0 ? '↑ ' : '')) + fmtSigned(it.lsrTr4h, 1, '%');
    var lsrCls = it.lsrTr4h < 0 ? 'sem-great' : (it.lsrTr4h > 2 ? 'sem-bad' : 'text-white');
    var robotsTxt = it.robotsSec + '/s ' + (it.robotsOn ? 'LIGADOS' : 'calmo');
    var robotsCls = it.robotsOn ? 'text-[#c084fc] font-extrabold' : 'text-[#8a8a95]';

    var tfBox = function (lbl, val) {
      var cls = val > 0 ? 'sem-great' : (val < 0 ? 'sem-bad' : 'sem-neutral');
      return '<div class="eq-m4-tfbox eq-m4-mono">' +
        '<div class="text-[8.5px] text-[#6b6b76]">' + lbl + '</div>' +
        '<div class="text-[10px] font-bold ' + cls + '">' + fmtSigned(val, 2) + '</div>' +
      '</div>';
    };

    var ltbBadge = '';
    var ltbInfo = state.ltbCache[it.symbol];
    if (ltbInfo && ltbInfo.brokenLtb) {
      ltbBadge = '<span class="px-1.5 py-0.5 rounded text-[8.5px] font-extrabold badge-great">↑ ROMPEU LTB</span>';
    }

    return '<div class="eq-m4-card' + (it.flipped ? ' is-flipped' : '') + '" data-m4-open="' + escHtml(it.symbol) + '">' +
      '<div class="flex items-center justify-between gap-1">' +
        '<div class="flex items-center gap-1.5 min-w-0">' +
          '<button type="button" class="eq-m4-star' + (fav ? ' is-fav' : '') + '" data-m4-star="' + escHtml(it.symbol) + '" title="Favoritar em Minha lista">' + (fav ? '★' : '☆') + '</button>' +
          '<strong class="eq-m4-mono text-sm font-black text-white truncate">' + escHtml(it.shortSym) + '</strong>' +
          (it.flipped ? '<span class="px-1.5 py-0.5 rounded text-[8.5px] font-extrabold badge-great">VIROU</span>' : '') +
          (it.isAlpha && !it.flipped ? '<span class="px-1.5 py-0.5 rounded text-[8.5px] font-bold bg-[#141418] border border-[#232329] text-[#a1a1aa]">ALPHA</span>' : '') +
          ltbBadge +
        '</div>' +
        '<span class="eq-m4-mono text-[11px] text-[#8a8a95]">' + fmtPrice(it.price) + '</span>' +
      '</div>' +

      '<div class="flex items-baseline justify-between gap-2">' +
        '<span class="eq-m4-mono text-[10px] text-[#6b6b76]">exp BTC 5m</span>' +
        '<strong class="eq-m4-mono text-xl font-black tracking-tight ' + bigCol + '">' + fmtSigned(it.expBtc5, 2) + '</strong>' +
      '</div>' +

      '<div class="eq-m4-tf4">' +
        tfBox('15m', it.expBtc15) +
        tfBox('1h', it.expBtc1h) +
        tfBox('4h', it.expBtc4h) +
        tfBox('1D', it.expBtc1d) +
      '</div>' +

      '<div class="py-0.5">' + buildCardSparklineSvg(it.spark, pos5) + '</div>' +

      '<div class="eq-m4-mono pt-1.5 border-t border-[#18181f] space-y-0.5">' +
        '<div class="eq-m4-kv"><span>RSI 1h</span><strong class="' + (it.rsi1h >= 75 ? 'sem-warn' : (it.rsi1h >= 52 ? 'sem-good' : 'text-white')) + '">' + it.rsi1h + '</strong></div>' +
        '<div class="eq-m4-kv"><span>veio do fundo</span><strong class="' + (it.cameFromBottom > 0 ? 'sem-good' : 'text-white') + '">' + fmtSigned(it.cameFromBottom, 2) + '</strong></div>' +
        '<div class="eq-m4-kv"><span>LSR 4h</span><strong class="' + lsrCls + '">' + escHtml(lsrTxt) + '</strong></div>' +
        '<div class="eq-m4-kv"><span>robôs/s</span><span class="' + robotsCls + '">' + escHtml(robotsTxt) + '</span></div>' +
        '<div class="eq-m4-kv"><span>neg/min 5m · 1h</span><strong class="text-[#d4d4d8]">' + fmtCompactCount(it.negMin5m) + ' · ' + fmtCompactCount(it.negMin1h) + '</strong></div>' +
        '<div class="eq-m4-kv"><span>negócios no dia</span><strong class="text-white">' + fmtCompactCount(it.trades1d) + '</strong></div>' +
      '</div>' +
    '</div>';
  }

  function renderHostDom() {
    if (typeof document === 'undefined') return;
    var host = document.getElementById('eq-m4-forca-btc-host');
    if (!host) return;

    var tBtn = document.getElementById('eq-btn-toggle-m4-lenses');
    host.hidden = !state.open;
    if (tBtn) {
      tBtn.classList.toggle('is-on', state.open);
      tBtn.setAttribute('aria-expanded', String(state.open));
      tBtn.setAttribute('aria-controls',host.id);
    }
    if (!state.open) host.removeAttribute('data-se-manual-peek');

    if (!state.open) {
      host.style.display = 'none';
      return;
    }
    host.style.display = 'block';

    var allItems = state.items.length ? state.items : extractUniverseItems();
    var lensMeta = LENS_DEFS.find(function (l) { return l.id === state.lens; }) || LENS_DEFS[3];

    var lensFiltered = filterByLens(allItems, state.lens);
    var totalAll = lensFiltered.length;
    var totalUniverse = lensFiltered.filter(function (x) { return x.inUniverse; }).length;
    var totalFlipped = lensFiltered.filter(function (x) { return x.flipped; }).length;

    var scoped = lensFiltered.filter(function (x) {
      if (state.scope === 'universe' && !x.inUniverse) return false;
      if (state.scope === 'flipped' && !x.flipped) return false;
      if (state.search && x.symbol.indexOf(state.search) === -1) return false;
      return true;
    });

    var sorted = sortItems(scoped, state.sortBy, state.sortDesc);
    var shown = sorted.slice(0, state.maxCards);

    var lensesBarHtml = LENS_DEFS.map(function (l) {
      var active = l.id === state.lens;
      var cnt = l.id === 'forca_btc' ? allItems.length : filterByLens(allItems, l.id).length;
      return '<button type="button" data-m4-lens="' + l.id + '" class="eq-m4-lens-btn' + (active ? ' is-active' : '') + '">' +
        '<span>' + l.icon + '</span><span>' + escHtml(l.label) + '</span>' +
        '<span class="eq-m4-lens-cnt">' + cnt + '</span>' +
      '</button>';
    }).join('');

    var sortPillsHtml = SORT_OPTIONS.map(function (s) {
      var on = s.id === state.sortBy;
      var arrow = on ? (state.sortDesc ? ' ↓' : ' ↑') : '';
      return '<button type="button" data-m4-sort="' + s.id + '" class="eq-m4-sort-btn' + (on ? ' is-on' : '') + '">' + escHtml(s.label + arrow) + '</button>';
    }).join('');

    var cardsHtml = shown.length
      ? shown.map(renderSingleForcaCardHtml).join('')
      : '<div class="col-span-full text-center py-8 text-xs text-[#8a8a95] bg-[#050506] rounded-xl border border-[#232329]">Nenhuma moeda nesta lente agora. Troque a lente ou clique em <strong>todas</strong>.</div>';

    host.innerHTML =
      '<div class="eq-m4-shell">' +
        '<div class="eq-m4-lenses">' + lensesBarHtml + '</div>' +

        '<div class="flex flex-wrap items-start justify-between gap-2 pt-3">' +
          '<div>' +
            '<div class="flex items-center gap-2">' +
              '<h3 class="text-sm font-extrabold text-white">' + lensMeta.icon + ' ' + escHtml(lensMeta.label) + '</h3>' +
              '<span class="eq-m4-mono text-[9.5px] px-1.5 py-0.5 rounded bg-[#141418] border border-[#232329] text-[#38bdf8] font-bold">BINANCE USD-M</span>' +
              (state.lens === 'ltbs' ? '<button id="eq-m4-scan-ltb-btn" type="button" class="eq-m4-topbtn">' + (state.ltbScanning ? '⏳ Auditando LTBs 1h...' : '⚡ Auditar LTBs 1h (Top 16)') + '</button>' : '') +
              (state.lens === 'simulador' ? '<a href="./backtest.html" class="eq-m4-topbtn is-on" style="text-decoration:none;">🧪 Abrir Backtest / Simulador →</a>' : '') +
            '</div>' +
            '<p class="text-[11px] text-[#8a8a95] mt-0.5">' + escHtml(lensMeta.desc) + '</p>' +
          '</div>' +
          '<button id="eq-m4-close-btn" type="button" class="eq-m4-topbtn">✕</button>' +
        '</div>' +

        '<div class="flex flex-wrap items-center gap-2 pt-2.5">' +
          '<input id="eq-m4-search-inp" type="text" value="' + escHtml(state.search) + '" placeholder="🔍 filtrar moeda..." style="font-size:16px;" class="bg-[#050506] border border-[#232329] rounded-xl px-3 py-1 text-white uppercase outline-none w-full sm:w-48" />' +
          '<button type="button" data-m4-scope="all" class="eq-m4-pill' + (state.scope === 'all' ? ' is-on' : '') + '">todas <span class="eq-m4-mono">' + totalAll + '</span></button>' +
          '<button type="button" data-m4-scope="universe" class="eq-m4-pill' + (state.scope === 'universe' ? ' is-on' : '') + '">no universo <span class="eq-m4-mono">' + totalUniverse + '</span></button>' +
          '<button type="button" data-m4-scope="flipped" class="eq-m4-pill' + (state.scope === 'flipped' ? ' is-flip' : '') + '">viraram <span class="eq-m4-mono">' + totalFlipped + '</span></button>' +
        '</div>' +

        '<div class="flex items-center gap-1.5 overflow-x-auto pt-2 pb-1">' +
          '<span class="text-[10px] text-[#6b6b76] shrink-0">ordenar por:</span>' +
          sortPillsHtml +
          '<span class="eq-m4-mono text-[10px] text-[#6b6b76] ml-auto shrink-0">' + shown.length + ' de ' + sorted.length + '</span>' +
        '</div>' +

        '<div class="eq-m4-grid">' + cardsHtml + '</div>' +
      '</div>';

    // Bindings interativos
    var clsBtn = document.getElementById('eq-m4-close-btn');
    if (clsBtn) clsBtn.onclick = function () { state.open = false; savePrefs(); renderHostDom(); };

    var ltbBtn = document.getElementById('eq-m4-scan-ltb-btn');
    if (ltbBtn) ltbBtn.onclick = function () { scanTopLtbsIfAvailable(); };

    var sInp = document.getElementById('eq-m4-search-inp');
    if (sInp) {
      sInp.oninput = function (ev) {
        state.search = String(ev.target.value || '').trim().toUpperCase();
        renderHostDom();
        var el = document.getElementById('eq-m4-search-inp');
        if (el) { el.focus(); try { el.setSelectionRange(el.value.length, el.value.length); } catch (_) {} }
      };
    }

    Array.prototype.forEach.call(host.querySelectorAll('[data-m4-lens]'), function (btn) {
      btn.onclick = function () {
        state.lens = btn.getAttribute('data-m4-lens') || 'forca_btc';
        state.scope = 'all';
        savePrefs();
        renderHostDom();
      };
    });

    Array.prototype.forEach.call(host.querySelectorAll('[data-m4-scope]'), function (btn) {
      btn.onclick = function () {
        state.scope = btn.getAttribute('data-m4-scope') || 'all';
        renderHostDom();
      };
    });

    Array.prototype.forEach.call(host.querySelectorAll('[data-m4-sort]'), function (btn) {
      btn.onclick = function () {
        var nextSort = btn.getAttribute('data-m4-sort') || 'expBtc5';
        if (state.sortBy === nextSort) state.sortDesc = !state.sortDesc;
        else { state.sortBy = nextSort; state.sortDesc = true; }
        savePrefs();
        renderHostDom();
      };
    });

    Array.prototype.forEach.call(host.querySelectorAll('[data-m4-star]'), function (btn) {
      btn.onclick = function (ev) {
        ev.stopPropagation();
        var sym = btn.getAttribute('data-m4-star');
        if (!sym) return;
        if (state.watchlist[sym]) delete state.watchlist[sym];
        else state.watchlist[sym] = true;
        saveWatchlist();
        renderHostDom();
      };
    });

    Array.prototype.forEach.call(host.querySelectorAll('[data-m4-open]'), function (card) {
      card.onclick = function () {
        var sym = card.getAttribute('data-m4-open');
        if (sym && root && root.location) {
          root.location.href = './chart.html?symbol=' + encodeURIComponent(sym) + '&tf=5m';
        }
      };
    });
  }

  function mountDomIntegration() {
    if (typeof document === 'undefined') return;
    var path = '';
    try { path = String((root.location && root.location.pathname) || '').toLowerCase(); } catch (_) {}
    if (path.indexOf('chart') !== -1 || document.getElementById('tv-chart-mount')) return;

    var mainEl = document.querySelector('main') || document.getElementById('app-main');
    if (!mainEl) return;
    injectStyles();

    if (!document.getElementById('eq-m4-forca-btc-host')) {
      var sec = document.createElement('section');
      sec.id = 'eq-m4-forca-btc-host';
      var m3Host = document.getElementById('eq-m3-macro-bots-host');
      if (m3Host && m3Host.nextSibling) mainEl.insertBefore(sec, m3Host.nextSibling);
      else mainEl.insertBefore(sec, mainEl.firstChild);
    }

    if (!document.getElementById('eq-btn-toggle-m4-lenses')) {
      var btn = document.createElement('button');
      btn.id = 'eq-btn-toggle-m4-lenses';
      btn.type = 'button';
      btn.className = 'eq-m4-topbtn shrink-0';
      btn.innerHTML = '⚓ Força BTC (16)';
      btn.onclick = function () {
        state.open = !state.open;
        savePrefs();
        if (state.open) extractUniverseItems();
        renderHostDom();
      };

      var m3Btn = document.getElementById('eq-btn-toggle-m3-macro');
      var uhActions = document.querySelector('#eq-unified-header-v1 .eq-uh-actions');
      if (m3Btn && m3Btn.parentElement) m3Btn.insertAdjacentElement('afterend', btn);
      else if (uhActions) uhActions.insertBefore(btn, uhActions.firstChild);
      else mainEl.insertBefore(btn, mainEl.firstChild);
    }

    extractUniverseItems();
    renderHostDom();
  }

  function boot() {
    if (typeof document === 'undefined') return;
    loadPrefs();
    if (document.getElementById('deskLenses')) return;
    mountDomIntegration();

    if (root && typeof root.addEventListener === 'function') {
      root.addEventListener('eq94:eassets-data', function () {
        extractUniverseItems();
        renderHostDom();
      });
    }

    setTimeout(mountDomIntegration, 750);
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }

  return {
    VERSION: VERSION,
    LENS_DEFS: LENS_DEFS,
    rankLens: function(items,id){ return sortItems(filterByLens(items,id),state.sortBy,state.sortDesc); },
    extractUniverseItems: extractUniverseItems,
    filterByLens: filterByLens,
    sortItems: sortItems,
    scanTopLtbsIfAvailable: scanTopLtbsIfAvailable,
    collapse: function () {
      state.open = false;
      renderHostDom();
    },
    openLens: function (lensId) {
      state.open = true;
      if (lensId) state.lens = lensId;
      savePrefs();
      extractUniverseItems();
      renderHostDom();
    },
    getItems: function () { return state.items.slice(); }
  };
});
