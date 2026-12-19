/**
 * ENCRYPTOS QUANT v5 — INSPETOR FORENSE DE NÃO-ENTRADAS, ACTIVE LEARNING & FAXINEIRO ANTI-RUÍDO ML 16D
 * Arquivo Oficial: js/ui/backtest-audit.js (v5.2.0)
 * Padrão IIFE Zero-Build • Safari iOS Safe • Stealth Carbono + Semântica 5 Níveis
 *
 * O que este módulo faz ao clicar em qualquer moeda no backtest.html (sem editar o HTML):
 *  1. Detecta automaticamente nas 500 velas da moeda as Grandes Ondas Perdidas e as Traps Evitadas,
 *     explicando exatamente quais filtros/gates da estratégia campeã ou do ML bloquearam a entrada;
 *  2. Permite ensinar o Machine Learning com 1 toque ("🚀 Perda de Oportunidade A+", "🪤 Foi Trap Real"
 *     ou "🗑️ Excluir Ruído"), dando peso 4x às suas marcações humanas sobre dados automáticos;
 *  3. Central de Faxina Anti-Ruído: expurga trades mornos/scratches que diluem os pesos SGD 16D,
 *     permite apagar amostras individuais e retreina o Cérebro 16D limpo (Local + Firebase + Supabase).
 */
(function (root) {
  'use strict';

  var CURATED_STORE_KEY = 'eq5_ml_curated_teacher_v1';
  var BRAIN_CACHE_KEY = 'eq_real_ml_brain_live_v1';
  var CLOUD_CFG_KEY = 'eq_cloud_sync_cfg_v1';
  var SB_CFG_KEY = 'eq_supabase_direct_cfg_v1';
  var DEFAULT_FB_URL = 'https://encryptos-cloud-default-rtdb.firebaseio.com';
  var DEFAULT_SB_URL = 'https://aenhisptimkzdhgbxdeg.supabase.co';

  var FEATURE_NAMES = [
    'OI_Fluxo', 'LSR_Squeeze', 'Compressao_R3_R5', 'Salto_TPS_HFT',
    'CVD_Agressor_4v', 'Forca_vs_BTC', 'Sweep_Reload_LPS', 'Saida_Caixa_SOS',
    'Fechamento_AntiTrap', 'Proximidade_Base_ATR', 'Aceleracao_EXP_USD', 'RSI_Saudavel',
    'Regime_BTC_Seguro', 'Ima_vs_Vacuo_Liquidez', 'Expansao_Volume', 'Alinhamento_EMAs'
  ];

  root.EncryptosParts = root.EncryptosParts || {};

  root.EncryptosParts.backtestAudit = function (__eqDeps) {

    var teacherState = {
      activeTab: 'missed',     // 'missed' | 'signals' | 'brain'
      missedFilter: 'ALL',     // 'ALL' | 'WAVE' | 'TRAP'
      curatedMap: {},          // id -> sample curado pelo usuário (peso 4x)
      blacklistMap: {},        // id -> timestamp (excluído para sempre do treino)
      cloudAutoSamples: [],    // buffer ml_dataset_compact / Supabase
      cloudLoaded: false,
      busyTrain: false,
      onlyHumanMode: false,    // se true, treina 100% só com marcações humanas (zero automático)
      minPureWaveMfePct: 5.5,  // piso MFE% spot p/ considerar gain automático "Forte" (corta ruído morno)
      minPureTrapMaePct: 2.4,  // piso MAE% spot p/ considerar loss automático "Trap Real"
      lastScanSym: '',
      lastScanEvents: []
    };

    /* =====================================================================
     * 1. UTILITÁRIOS SEGUROS (SAFARI iOS SAFE • ZERO ALERT/CONFIRM)
     * ===================================================================== */
    function lsGet(k, fb) {
      try {
        if (typeof localStorage === 'undefined') return fb;
        var raw = localStorage.getItem(k);
        return raw ? JSON.parse(raw) : fb;
      } catch (_) {
        return fb;
      }
    }

    function lsSet(k, v) {
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(k, JSON.stringify(v));
        }
      } catch (_) {}
    }

    function esc(s) {
      return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
        return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
      });
    }

    function clamp(v, lo, hi) {
      var minV = lo === undefined ? -1 : lo;
      var maxV = hi === undefined ? 1 : hi;
      var n = Number(v);
      if (!Number.isFinite(n)) return 0;
      return n < minV ? minV : (n > maxV ? maxV : Number(n.toFixed(4)));
    }

    function sigmoid(z) {
      return 1 / (1 + Math.exp(-Math.max(-14, Math.min(14, Number(z) || 0))));
    }

    function notify(msg, tone) {
      if (__eqDeps && typeof __eqDeps.showToast === 'function') {
        (0, __eqDeps.showToast)(msg, tone || 'ok');
      }
    }

    function fmtDt(sec) {
      if (!sec) return '--';
      try {
        return new Date(Number(sec) * 1000).toLocaleString('pt-BR', {
          day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'
        });
      } catch (_) {
        return '--';
      }
    }

    function loadTeacherStorage() {
      var saved = lsGet(CURATED_STORE_KEY, null);
      if (saved && typeof saved === 'object') {
        teacherState.curatedMap = (saved.curatedMap && typeof saved.curatedMap === 'object') ? saved.curatedMap : {};
        teacherState.blacklistMap = (saved.blacklistMap && typeof saved.blacklistMap === 'object') ? saved.blacklistMap : {};
        if (typeof saved.onlyHumanMode === 'boolean') teacherState.onlyHumanMode = saved.onlyHumanMode;
        if (Number.isFinite(Number(saved.minPureWaveMfePct))) teacherState.minPureWaveMfePct = Number(saved.minPureWaveMfePct);
        if (Number.isFinite(Number(saved.minPureTrapMaePct))) teacherState.minPureTrapMaePct = Number(saved.minPureTrapMaePct);
      }
    }

    function saveTeacherStorage() {
      var payload = {
        updatedAt: Date.now(),
        onlyHumanMode: teacherState.onlyHumanMode,
        minPureWaveMfePct: teacherState.minPureWaveMfePct,
        minPureTrapMaePct: teacherState.minPureTrapMaePct,
        curatedMap: teacherState.curatedMap,
        blacklistMap: teacherState.blacklistMap
      };
      lsSet(CURATED_STORE_KEY, payload);
      updateTopTeacherButtonBadge();
      fbReq('ml_curated_state', 'PUT', payload);
    }

    /* =====================================================================
     * 2. CONECTORES FIREBASE & SUPABASE (RESPEITANDO REGRA CRÍTICA APIKEY)
     * ===================================================================== */
    function getFbConn() {
      var cfg = lsGet(CLOUD_CFG_KEY, {}) || {};
      var url = String(cfg.dbUrl || cfg.url || DEFAULT_FB_URL).trim().replace(/\/+$/, '');
      if (!/^https:\/\/[a-z0-9.-]+(firebaseio\.com|firebasedatabase\.app)/i.test(url)) url = DEFAULT_FB_URL;
      return { url: url, sec: String(cfg.authSecret || cfg.secret || '').trim(), enabled: cfg.enabled !== false };
    }

    async function fbReq(pathName, method, body) {
      if (typeof fetch !== 'function') return null;
      var conn = getFbConn();
      if (!conn.enabled) return null;
      var authQ = conn.sec ? ('?auth=' + encodeURIComponent(conn.sec)) : '';
      try {
        var opts = { method: method || 'GET', cache: 'no-store', headers: { Accept: 'application/json' } };
        if (body !== undefined && body !== null && opts.method !== 'GET') {
          opts.headers['Content-Type'] = 'application/json';
          opts.body = JSON.stringify(body);
        }
        var r = await fetch(conn.url + '/encryptos_v5/' + String(pathName || '').replace(/^\/+/, '') + '.json' + authQ, opts);
        return r.ok ? await r.json() : null;
      } catch (_) {
        return null;
      }
    }

    function getSbConn() {
      var cfg = lsGet(SB_CFG_KEY, {}) || {};
      var rawUrl = String(cfg.url || DEFAULT_SB_URL).trim().replace(/^["']+|["']+$/g, '').replace(/\/+$/, '').replace(/\/rest\/v1.*$/i, '');
      var key = String(cfg.key || '').trim().replace(/^["']+|["']+$/g, '');
      return { url: rawUrl || DEFAULT_SB_URL, key: key, ready: Boolean(rawUrl && key.length >= 15) };
    }

    function buildSbHeaders(key, extra) {
      var h = Object.assign({ apikey: key }, extra || {});
      if (String(key || '').indexOf('eyJ') === 0) {
        h.Authorization = 'Bearer ' + key;
      }
      return h;
    }

    async function sbUpsertSample(sampleRow) {
      var sb = getSbConn();
      if (!sb.ready || typeof fetch !== 'function') return false;
      try {
        var cleanRow = {
          id: sampleRow.id,
          symbol: sampleRow.symbol,
          tf: sampleRow.tf,
          candle_time: Number(sampleRow.candle_time),
          entry_price: Number(sampleRow.entry_price),
          mfe_pct: Number(sampleRow.mfe_pct || 0),
          mae_pct: Number(sampleRow.mae_pct || 0),
          net_pct: Number(sampleRow.net_pct || 0),
          y_win: Number(sampleRow.y_win) === 1 ? 1 : 0,
          y_mega: Number(sampleRow.y_mega) === 1 ? 1 : 0,
          label: String(sampleRow.label || 'WIN'),
          vec16: sampleRow.vec16
        };
        var r = await fetch(sb.url + '/rest/v1/ml_samples', {
          method: 'POST',
          headers: buildSbHeaders(sb.key, {
            'Content-Type': 'application/json',
            Prefer: 'resolution=merge-duplicates,return=minimal'
          }),
          body: JSON.stringify([cleanRow])
        });
        return r.ok;
      } catch (_) {
        return false;
      }
    }

    async function sbTryDeleteSample(sampleId) {
      var sb = getSbConn();
      if (!sb.ready || typeof fetch !== 'function') return false;
      try {
        var r = await fetch(sb.url + '/rest/v1/ml_samples?id=eq.' + encodeURIComponent(sampleId), {
          method: 'DELETE',
          headers: buildSbHeaders(sb.key, { Prefer: 'return=minimal' })
        });
        return r.ok;
      } catch (_) {
        return false;
      }
    }

    async function hydrateCloudDatasetsOnce(force) {
      if (teacherState.cloudLoaded && !force) return;
      teacherState.cloudLoaded = true;
      var pulls = await Promise.all([
        fbReq('ml_curated_state', 'GET'),
        fbReq('ml_dataset_compact', 'GET')
      ]);
      var remoteCur = pulls[0];
      var remoteDs = pulls[1];

      if (remoteCur && typeof remoteCur === 'object') {
        if (remoteCur.curatedMap && typeof remoteCur.curatedMap === 'object') {
          teacherState.curatedMap = Object.assign({}, remoteCur.curatedMap, teacherState.curatedMap);
        }
        if (remoteCur.blacklistMap && typeof remoteCur.blacklistMap === 'object') {
          teacherState.blacklistMap = Object.assign({}, remoteCur.blacklistMap, teacherState.blacklistMap);
        }
      }

      var combined = [];
      if (remoteDs && Array.isArray(remoteDs.samples)) {
        combined = combined.concat(remoteDs.samples);
      }

      var sb = getSbConn();
      if (sb.ready && typeof fetch === 'function') {
        try {
          var r = await fetch(sb.url + '/rest/v1/ml_samples?select=*&order=candle_time.desc&limit=1200', {
            headers: buildSbHeaders(sb.key, { Accept: 'application/json' })
          });
          if (r.ok) {
            var rows = await r.json();
            if (Array.isArray(rows)) combined = combined.concat(rows);
          }
        } catch (_) {}
      }

      var dedup = new Map();
      combined.forEach(function (s) {
        if (s && s.id && Array.isArray(s.vec16) && s.vec16.length === 16) {
          dedup.set(s.id, s);
        }
      });
      teacherState.cloudAutoSamples = Array.from(dedup.values()).sort(function (a, b) {
        return Number(b.candle_time || 0) - Number(a.candle_time || 0);
      });
      updateTopTeacherButtonBadge();
    }

    /* =====================================================================
     * 3. CODIFICADOR CANÔNICO VEC16 & AUTÓPSIA DE NÃO-ENTRADA DA ESTRATÉGIA
     * ===================================================================== */
    function encodeCanonicalVec16(f) {
      if (Array.isArray(f && f.vec16) && f.vec16.length === 16) {
        return f.vec16.map(function (n) { return clamp(n, -1, 1); });
      }
      if (root.EncryptosRealML && typeof root.EncryptosRealML.encodeEngineFeature16 === 'function') {
        try {
          var v = root.EncryptosRealML.encodeEngineFeature16(f);
          if (Array.isArray(v) && v.length === 16) return v;
        } catch (_) {}
      }
      if (root.EncryptosFeature16 && typeof root.EncryptosFeature16.createBrainEncoder === 'function') {
        try {
          var enc = root.EncryptosFeature16.createBrainEncoder({ clamp: clamp });
          var v2 = enc(f);
          if (Array.isArray(v2) && v2.length === 16) return v2;
        } catch (_) {}
      }
      var rsi = Number(f && f.rsi) || 52;
      return [
        clamp((f && (f.newMoneyOiBull || f.oiGreenBull)) ? 0.75 : (f && f.shortCoveringOnly ? -0.65 : -0.25)),
        clamp((f && (f.strictLsrDrop || f.lsrGreenBull)) ? 0.75 : -0.20),
        clamp((((f && (f.macroRangeLvl || f.rangeLvl)) || 2) - 2) / 3),
        clamp((((f && f.tpsJumpRatio) || 1) - 1) / 1.2),
        clamp((f && f.cvdBullConfirmed) ? 0.70 : -0.30),
        clamp(((f && f.expBtc) || 0) / 5),
        clamp((f && (f.wyckoffSpringBull || f.boxSweepReclaimUp || f.wyckoffReaccumSweepLps)) ? 0.85 : 0),
        clamp((f && (f.rangeReleaseUp || f.boxBreakoutUp) && !f.inDeadMidBox) ? 0.85 : (f && f.inDeadMidBox ? -0.5 : 0)),
        clamp((f && f.noBullRejectWick !== false) ? 0.65 : -0.85),
        clamp(1 - (((f && f.distFromBaseAtr) || 1.2) / 3.0)),
        clamp(((f && f.exp) || 0) / 6),
        clamp(rsi > 73 ? -0.9 : (1 - Math.abs(rsi - 57) / 22)),
        clamp((f && f.btcRegimeOkBull !== false && f.fundingSafeBull !== false) ? 0.70 : -0.80),
        clamp((f && f.liquidityVacuumTop) ? -0.85 : Math.min(1, (((f && f.roomToResAtr) || 2) - 1) / 2.5)),
        clamp((((f && f.volRatio) || 1) - 1) / 1.5),
        clamp(((f && f.ema) || 0) / 6)
      ];
    }

    /**
     * Explica exatamente POR QUE a estratégia atual (e o ML 16D) não entraram na vela `f`.
     */
    function diagnoseWhyStrategySkippedBar(f, item) {
      var strat = (item && item.best && item.best.strategy) || {};
      var ruleId = String(strat.ruleId || strat.baseRuleId || '');
      var isBtc = item && item.symbol === 'BTCUSDT';
      var blockers = [];
      var passed = [];

      // 1. Checagem dos portões universais bullOk
      if (f.noBullRejectWick === false) {
        blockers.push({ code: 'WICK_TRAP', text: 'Pavio superior de rejeição > 42% (trava anti-armadilha)' });
      } else {
        passed.push('Sem pavio trap');
      }

      if (f.btcRegimeOkBull === false) {
        blockers.push({ code: 'BTC_FLUSH', text: 'Filtro Mestre BTC bloqueou (BTC sob pressão sem desacoplamento forte)' });
      }

      if (f.fundingSafeBull === false) {
        blockers.push({ code: 'FUNDING_HIGH', text: 'Funding Rate esticado (≥ +0,045%)' });
      }

      if (f.shortCoveringOnly) {
        blockers.push({ code: 'SHORT_COVER', text: 'Alta marcada como Short Covering puro (sem dinheiro novo de OI)' });
      }

      if (f.liquidityVacuumTop) {
        blockers.push({ code: 'VACUUM_TOP', text: 'Detector acusou Vácuo de Liquidez no topo' });
      }

      if (f.inDeadMidBox && ruleId !== 'IGN_LIQUIDITY_SWEEP_SNIPER') {
        blockers.push({ code: 'MID_BOX', text: 'Preço no meio morto da caixa (30%–70% da Região de Decisão)' });
      }

      // 2. Fluxo Derivativos & Microestrutura
      var oiOk = Boolean(f.newMoneyOiBull != null ? f.newMoneyOiBull : f.oiGreenBull);
      if (!oiOk) {
        blockers.push({ code: 'OI_OFF', text: 'OI Novo não confirmou entrada nesta vela (ou fora das 250 velas recentes de OI da Binance)' });
      } else {
        passed.push('OI↑');
      }

      var lsrOk = Boolean(f.strictLsrDrop != null ? f.strictLsrDrop : f.lsrGreenBull);
      if (!lsrOk) {
        blockers.push({ code: 'LSR_FLAT', text: 'LSR não estava caindo neste candle (varejo ainda não havia vendido na largada)' });
      } else {
        passed.push('LSR↓');
      }

      if (!f.hftIgnited) {
        blockers.push({ code: 'TPS_LOW', text: 'Frequência HFT / TPS abaixo do gatilho (' + Number(f.tpsJumpRatio || 1).toFixed(2) + 'x vs basal)' });
      } else {
        passed.push('TPS ' + Number(f.tpsJumpRatio || 1).toFixed(2) + 'x');
      }

      if (!f.cvdBullConfirmed) {
        blockers.push({ code: 'CVD_WEAK', text: 'CVD agressor Taker de 4 velas ainda fraco / absorção passiva' });
      } else {
        passed.push('CVD+');
      }

      var relOk = (Number(f.exp) > 0) && (isBtc || Number(f.expBtc) > 0);
      if (!relOk) {
        blockers.push({ code: 'EXP_BTC', text: 'Curva EXP (' + Number(f.exp || 0).toFixed(1) + ') ou EXP_BTC (' + Number(f.expBtc || 0).toFixed(1) + ') ainda ≤ 0 no fechamento' });
      } else {
        passed.push('Forte vs BTC');
      }

      // 3. Gatilho estrutural específico da estratégia campeã
      var hasSpring = Boolean(f.wyckoffSpringBull || f.boxSweepReclaimUp);
      var hasRelease = Boolean(f.rangeReleaseUp || f.boxBreakoutUp);
      var hasReload = Boolean(f.wyckoffReaccumSweepLps);

      if (ruleId.indexOf('SWEEP') !== -1 && !hasSpring) {
        blockers.push({ code: 'NO_SWEEP', text: 'Estratégia pedia agulhada Spring / limpeza abaixo da base com pavio ≥ 28%' });
      } else if ((ruleId.indexOf('BOX') !== -1 || ruleId.indexOf('DECISION') !== -1) && !hasRelease) {
        blockers.push({ code: 'NO_BOX_BRK', text: 'Estratégia pedia rompimento fechado acima do teto da Caixa R4/R5' });
      } else if (!hasSpring && !hasRelease && !hasReload && !f.freshBullStart) {
        blockers.push({ code: 'NO_STRUCT_TRIG', text: 'Faltou o gatilho gráfico exato (Spring, Reload LPS ou Saída limpa da Região de Decisão)' });
      }

      if (Number(f.rsi) > 73 || Number(f.distFromBaseAtr || 0) > 2.6) {
        blockers.push({ code: 'STRETCHED', text: 'Trava Anti-Esticada: RSI ' + Math.round(f.rsi || 50) + ' · Distância base ' + Number(f.distFromBaseAtr || 0).toFixed(2) + ' ATR' });
      }

      if (f.roomToResAtr !== undefined && Number(f.roomToResAtr) < 1.25) {
        blockers.push({ code: 'CORRIDOR_SHORT', text: 'Corredor até resistência curto (' + Number(f.roomToResAtr).toFixed(2) + 'R < 1,25R)' });
      }

      // 4. Filtros extras caso a estratégia tenha DNA Refinado
      var dnaGates = (strat.dnaSpec && Array.isArray(strat.dnaSpec.gateIds)) ? strat.dnaSpec.gateIds : [];
      if (dnaGates.length && root.EncryptosWyckoffCatalog) {
        try {
          var cat = root.EncryptosWyckoffCatalog({ normSym: __eqDeps.normSym });
          var gMap = new Map((cat.ATOMIC_GATES || []).map(function (g) { return [g.id, g]; }));
          dnaGates.forEach(function (gid) {
            var gObj = gMap.get(gid);
            if (gObj && !gObj.test(f, 'LONG')) {
              blockers.push({ code: gid, text: 'Filtro DNA extra reprovou: ' + gObj.label });
            }
          });
        } catch (_) {}
      }

      // 5. Veredito do Cérebro ML 16D atual
      var mlPred = null;
      if (root.EncryptosRealML && typeof root.EncryptosRealML.predictWithTrainedBrain === 'function') {
        try { mlPred = root.EncryptosRealML.predictWithTrainedBrain(f); } catch (_) {}
      }
      if (mlPred && mlPred.action === 'VETO_TRAP') {
        blockers.push({ code: 'ML_VETO', text: '⛔ Cérebro ML 16D vetou por ruído (Prob. Gain ' + mlPred.winProbPct + '% ≤ 42%)' });
      }

      if (!blockers.length) {
        blockers.push({ code: 'COOLDOWN_OPEN', text: 'Moeda já estava em posição aberta ou em janela de cooldown pós-saída' });
      }

      return { blockers: blockers, passed: passed, mlPred: mlPred };
    }

    /**
     * Varre as 500 velas da moeda procurando:
     *  - MISSED_WAVE: ondas reais >= +3.2% spot (+32% ROE a 10x) onde a estratégia NÃO entrou;
     *  - POTENTIAL_TRAP: falsas ignições / agulhadas que afundaram >= -2.5% spot (-25% ROE a 10x) onde ela não entrou.
     */
    function scanMissedWavesAndTrapsForCoin(item) {
      var sym = item.symbol;
      var features = (__eqDeps.STATE.featuresBySym && __eqDeps.STATE.featuresBySym[sym]) || [];
      if (!Array.isArray(features) || features.length < 40) return [];

      var execTimes = new Set(((item.best && item.best.signals) || []).map(function (s) { return Number(s.time); }));
      var lev = Math.max(1, Number(__eqDeps.STATE.leverage) || 10);
      var H = item.tf === '5m' ? 32 : (item.tf === '15m' ? 24 : 18);
      var minWaveSpotPct = item.tf === '5m' ? 2.4 : 3.2;
      var minTrapSpotPct = item.tf === '5m' ? 2.0 : 2.5;

      var rawCandidates = [];

      for (var i = 18; i < features.length - Math.min(12, H); i++) {
        var f = features[i];
        if (!f || !f.time || !f.close) continue;

        // Pula velas onde a estratégia já entrou (ou coladas ±2 velas de uma entrada)
        var nearExec = false;
        for (var d = -2; d <= 2; d++) {
          var tfCheck = features[i + d] && features[i + d].time;
          if (tfCheck && execTimes.has(Number(tfCheck))) { nearExec = true; break; }
        }
        if (nearExec) continue;

        // Avalia o desfecho futuro H velas à frente APENAS p/ medir o que aconteceu depois (zero look-ahead no vec16!)
        var entry = Number(f.close);
        var endIdx = Math.min(features.length - 1, i + H);
        var maxH = entry, minL = entry, barsToPeak = 0;
        var hitStop22First = false, hitGain18First = false;

        for (var k = i + 1; k <= endIdx; k++) {
          var fk = features[k];
          if (!fk) continue;
          if (fk.high > maxH) { maxH = fk.high; barsToPeak = k - i; }
          if (fk.low < minL) minL = fk.low;
          if (!hitGain18First && ((fk.low - entry) / entry) * 100 <= -2.1) hitStop22First = true;
          if (!hitStop22First && ((fk.high - entry) / entry) * 100 >= 1.8) hitGain18First = true;
        }

        var mfePct = Number((((maxH - entry) / entry) * 100).toFixed(2));
        var maePct = Number((((entry - minL) / entry) * 100).toFixed(2));
        var bullAttempt = (f.close > f.open) || Boolean(f.boxSweepReclaimUp || f.rangeReleaseUp || (f.tpsJumpRatio || 1) >= 1.25);
        if (!bullAttempt) continue;

        var isLocalRoot = i > 2 && f.low <= Math.min(features[i - 1].low, features[i - 2].low) * 1.012;
        var isMissedWave = !hitStop22First && mfePct >= minWaveSpotPct && (isLocalRoot || f.rangeReleaseUp || f.boxSweepReclaimUp || (f.tpsJumpRatio || 1) >= 1.30);
        var isAvoidedTrap = hitStop22First && maePct >= minTrapSpotPct && mfePct < 2.2 && ((f.tpsJumpRatio || 1) >= 1.22 || (f.volRatio || 1) >= 1.18 || f.close > f.open);

        if (!isMissedWave && !isAvoidedTrap) continue;

        var diag = diagnoseWhyStrategySkippedBar(f, item);
        var sampleId = sym + '_' + item.tf + '_' + f.time;

        rawCandidates.push({
          id: sampleId,
          symbol: sym,
          tf: item.tf,
          barIdx: i,
          time: f.time,
          price: entry,
          kind: isMissedWave ? 'WAVE' : 'TRAP',
          mfePct: mfePct,
          maePct: maePct,
          roe10xPct: Number(((isMissedWave ? (mfePct - 0.15) : (-maePct - 0.15)) * lev).toFixed(1)),
          barsToPeak: barsToPeak,
          diag: diag,
          vec16: encodeCanonicalVec16(f),
          featureRef: f
        });
      }

      // Desduplica janelas vizinhas priorizando o ponto exato da raiz (maior impacto)
      rawCandidates.sort(function (a, b) {
        var impA = a.kind === 'WAVE' ? a.mfePct : a.maePct;
        var impB = b.kind === 'WAVE' ? b.mfePct : b.maePct;
        return impB - impA;
      });

      var picked = [];
      rawCandidates.forEach(function (cand) {
        var clash = picked.some(function (p) { return Math.abs(p.barIdx - cand.barIdx) < 6; });
        if (!clash) picked.push(cand);
      });

      picked.sort(function (a, b) { return b.time - a.time; });
      return picked.slice(0, 24);
    }

    /* =====================================================================
     * 4. GRAVAÇÃO DE FEEDBACK HUMANO, EXPURGO DE RUÍDO & RETREINO SGD 16D
     * ===================================================================== */
    async function recordHumanFeedback(sampleObj, verdict) {
      var id = sampleObj.id;
      if (verdict === 'DELETE_NOISE') {
        delete teacherState.curatedMap[id];
        teacherState.blacklistMap[id] = Date.now();
        saveTeacherStorage();
        sbTryDeleteSample(id);
        notify('🗑️ Amostra excluída e bloqueada na Blacklist Anti-Ruído!', 'info');
        rerenderActiveModalOrBrain();
        return;
      }

      delete teacherState.blacklistMap[id];
      var isOpportunity = verdict === 'OPPORTUNITY_A_PLUS';
      var netEst = isOpportunity
        ? Number((Math.max(2.5, Number(sampleObj.mfePct || 5) * 0.72) - 0.15).toFixed(2))
        : Number((-Math.max(2.0, Number(sampleObj.maePct || 3)) - 0.15).toFixed(2));

      var curatedRow = {
        id: id,
        symbol: sampleObj.symbol,
        tf: sampleObj.tf || __eqDeps.STATE.tf || '15m',
        candle_time: Number(sampleObj.time || sampleObj.candle_time),
        entry_price: Number(sampleObj.price || sampleObj.entry_price),
        mfe_pct: Number(sampleObj.mfePct != null ? sampleObj.mfePct : (sampleObj.mfe_pct || 6)),
        mae_pct: Number(sampleObj.maePct != null ? sampleObj.maePct : (sampleObj.mae_pct || 0.5)),
        net_pct: netEst,
        y_win: isOpportunity ? 1 : 0,
        y_mega: (isOpportunity && Number(sampleObj.mfePct || sampleObj.mfe_pct || 6) >= 7) ? 1 : (isOpportunity ? 1 : 0),
        label: isOpportunity ? 'MEGA_40_50' : 'TRAP_LOSS',
        humanVerdict: verdict,
        humanWeight: 4.0,
        curatedAt: Date.now(),
        vec16: sampleObj.vec16
      };

      teacherState.curatedMap[id] = curatedRow;
      saveTeacherStorage();
      sbUpsertSample(curatedRow);

      notify(
        isOpportunity
          ? ('🚀 ' + sampleObj.symbol + ' gravada como Oportunidade Ouro A+ (Peso 4x no ML)!')
          : ('🪤 ' + sampleObj.symbol + ' gravada como Trap Confirmada (Peso 4x no Veto ML)!'),
        'ok'
      );
      rerenderActiveModalOrBrain();
    }

    function classifyAutoSampleNoiseStatus(s) {
      if (!s || !s.id) return 'NOISE';
      if (teacherState.blacklistMap[s.id]) return 'BLACKLISTED';
      if (teacherState.curatedMap[s.id]) return 'HUMAN_CURATED';

      var mfe = Math.abs(Number(s.mfe_pct || 0));
      var mae = Math.abs(Number(s.mae_pct || 0));
      var net = Number(s.net_pct || 0);
      var lbl = String(s.label || '').toUpperCase();

      if (lbl === 'SCRATCH' || lbl === 'BE_SCRATCH') return 'NOISE';
      if (Number(s.y_win) === 1 && mfe >= teacherState.minPureWaveMfePct && net >= 1.5) return 'PURE_GAIN';
      if (Number(s.y_win) === 0 && (mae >= teacherState.minPureTrapMaePct || net <= -2.0)) return 'PURE_TRAP';
      return 'NOISE';
    }

    function purgeAllLukewarmNoiseNow() {
      var purged = 0;
      teacherState.cloudAutoSamples.forEach(function (s) {
        var st = classifyAutoSampleNoiseStatus(s);
        if (st === 'NOISE') {
          teacherState.blacklistMap[s.id] = Date.now();
          sbTryDeleteSample(s.id);
          purged++;
        }
      });
      saveTeacherStorage();
      notify('🧹 Faxina concluída: ' + purged + ' amostras de ruído morno expurgadas do cérebro!', 'ok');
      rerenderActiveModalOrBrain();
    }

    function buildCleanTrainingDataset() {
      var map = new Map();

      if (!teacherState.onlyHumanMode) {
        teacherState.cloudAutoSamples.forEach(function (s) {
          var st = classifyAutoSampleNoiseStatus(s);
          if (st === 'PURE_GAIN' || st === 'PURE_TRAP') {
            map.set(s.id, Object.assign({}, s, {
              y_win: st === 'PURE_GAIN' ? 1 : 0,
              y_mega: (st === 'PURE_GAIN' && Number(s.mfe_pct || 0) >= 12) ? 1 : 0,
              humanWeight: 1.0
            }));
          }
        });
      }

      Object.keys(teacherState.curatedMap).forEach(function (id) {
        if (teacherState.blacklistMap[id]) return;
        var c = teacherState.curatedMap[id];
        if (c && Array.isArray(c.vec16) && c.vec16.length === 16) {
          map.set(id, Object.assign({}, c, { humanWeight: 4.0 }));
        }
      });

      return Array.from(map.values()).sort(function (a, b) {
        return Number(a.candle_time || 0) - Number(b.candle_time || 0);
      });
    }

    function trainWeightedCleanSgdHead(trainSet, testSet, targetKey) {
      var w = new Array(16).fill(0);
      var b = 0;
      var posCnt = Math.max(1, trainSet.filter(function (s) { return Number(s[targetKey]) === 1; }).length);
      var negCnt = Math.max(1, trainSet.length - posCnt);
      var posBalance = Math.min(3.8, Math.max(0.5, negCnt / posCnt));

      var calcLoss = function (arr) {
        if (!arr.length) return 0.6931;
        var sum = 0;
        for (var i = 0; i < arr.length; i++) {
          var r = arr[i];
          var z = r.vec16.reduce(function (acc, v, j) { return acc + Number(v || 0) * w[j]; }, b);
          var p = Math.min(0.999, Math.max(0.001, sigmoid(z)));
          sum += -(Number(r[targetKey]) === 1 ? Math.log(p) : Math.log(1 - p));
        }
        return Number((sum / arr.length).toFixed(4));
      };

      var lossBefore = calcLoss(testSet);
      for (var ep = 0; ep < 240; ep++) {
        var lr = 0.06 / (1 + ep * 0.012);
        for (var i = 0; i < trainSet.length; i++) {
          var s = trainSet[i];
          var y = Number(s[targetKey]) === 1 ? 1 : 0;
          var z = s.vec16.reduce(function (acc, v, j) { return acc + Number(v || 0) * w[j]; }, b);
          var p = sigmoid(z);
          var humanMult = Number(s.humanWeight) || 1.0;
          var classMult = y === 1 ? posBalance : 1.0;
          var err = (p - y) * classMult * humanMult;
          b -= lr * err;
          for (var j = 0; j < 16; j++) {
            w[j] -= lr * (err * Number(s.vec16[j] || 0) + 0.006 * w[j]);
          }
        }
      }
      var lossAfter = calcLoss(testSet);

      var corr = 0, baseW = 0, sel = 0, selW = 0;
      for (var t = 0; t < testSet.length; t++) {
        var row = testSet[t];
        var yT = Number(row[targetKey]) === 1 ? 1 : 0;
        if (yT) baseW++;
        var pT = sigmoid(row.vec16.reduce(function (acc, v, j) { return acc + Number(v || 0) * w[j]; }, b));
        if ((pT >= 0.52 ? 1 : 0) === yT) corr++;
        if (pT >= 0.58) { sel++; if (yT) selW++; }
      }
      var baseWr = testSet.length ? Math.round((baseW / testSet.length) * 100) : 0;
      var mlWr = sel >= 2 ? Math.round((selW / sel) * 100) : (testSet.length ? Math.round((corr / testSet.length) * 100) : baseWr);

      return {
        weights: w.map(function (n) { return Number(n.toFixed(4)); }),
        bias: Number(b.toFixed(4)),
        lossBefore: lossBefore,
        lossAfter: lossAfter,
        oosAccuracyPct: testSet.length ? Math.round((corr / testSet.length) * 100) : 100,
        baseOosWinRatePct: baseWr,
        mlOosWinRatePct: mlWr,
        oosLiftPct: mlWr - baseWr
      };
    }

    async function retrainCleanBrainAndPublish() {
      if (teacherState.busyTrain) return;
      teacherState.busyTrain = true;
      rerenderActiveModalOrBrain();

      try {
        await hydrateCloudDatasetsOnce(false);
        var cleanSet = buildCleanTrainingDataset();
        var posTotal = cleanSet.filter(function (x) { return Number(x.y_win) === 1; }).length;
        var negTotal = cleanSet.length - posTotal;

        if (cleanSet.length < 6 || posTotal < 2 || negTotal < 2) {
          notify('⚠️ Marque pelo menos 2 Oportunidades A+ e 2 Traps Reais (atual: ' + posTotal + ' Gains / ' + negTotal + ' Traps) para treinar sem viés!', 'info');
          return;
        }

        var split = Math.max(4, Math.floor(cleanSet.length * 0.70));
        var trainSet = cleanSet.slice(0, split);
        var testSet = cleanSet.slice(split);
        if (testSet.length < 2) testSet = cleanSet.slice(-Math.min(4, cleanSet.length));

        var winHead = trainWeightedCleanSgdHead(trainSet, testSet, 'y_win');
        var megaHead = trainWeightedCleanSgdHead(trainSet, testSet, 'y_mega');

        var imp = FEATURE_NAMES.map(function (name, idx) {
          return { idx: idx, name: name, weightWin: winHead.weights[idx], weightMega: megaHead.weights[idx] };
        }).sort(function (a, b) { return b.weightWin - a.weightWin; });

        var humanCnt = Object.keys(teacherState.curatedMap).length;
        var brainPayload = {
          schema: 'encryptos.ml.brain.v1',
          isRealTrainedModel: true,
          noisePurgedMode: true,
          humanCuratedCount: humanCnt,
          trainedAt: Date.now(),
          trainedIso: new Date().toISOString(),
          trainedVia: teacherState.onlyHumanMode ? '100%-Human-Curated' : 'AntiNoise-Extremes+Human4x',
          dedicatedDbActive: getSbConn().ready,
          totalSamplesInDb: cleanSet.length,
          trainCount: trainSet.length,
          oosTestCount: testSet.length,
          megaSamplesCount: cleanSet.filter(function (d) { return Number(d.y_mega) === 1; }).length,
          featureNames: FEATURE_NAMES,
          winModel: winHead,
          megaModel: megaHead,
          topDrivers: imp.slice(0, 5),
          topTraps: imp.slice(-3).reverse()
        };

        lsSet(BRAIN_CACHE_KEY, brainPayload);
        if (root.EncryptosRealML && typeof root.EncryptosRealML.setLiveBrain === 'function') {
          root.EncryptosRealML.setLiveBrain(brainPayload);
        }

        await Promise.all([
          fbReq('ml_brain_live', 'PUT', brainPayload),
          fbReq('ml_dataset_compact', 'PUT', {
            updatedAt: Date.now(),
            noisePurged: true,
            count: Math.min(600, cleanSet.length),
            samples: cleanSet.slice(-600)
          })
        ]);

        var sb = getSbConn();
        if (sb.ready && typeof fetch === 'function') {
          await fetch(sb.url + '/rest/v1/ml_models', {
            method: 'POST',
            headers: buildSbHeaders(sb.key, { 'Content-Type': 'application/json', Prefer: 'return=minimal' }),
            body: JSON.stringify([{
              sample_count: cleanSet.length,
              oos_accuracy_pct: winHead.oosAccuracyPct,
              oos_lift_pct: winHead.oosLiftPct,
              loss_before: winHead.lossBefore,
              loss_after: winHead.lossAfter,
              weights_win: winHead.weights,
              weights_mega: megaHead.weights
            }])
          }).catch(function () {});
        }

        // Reavalia o status ao vivo de todas as moedas já rodadas no lote com o cérebro limpo!
        var eng = root.EncryptosBacktestEngine;
        if (eng && typeof eng.evaluateLiveStatus === 'function' && Array.isArray(__eqDeps.STATE.results)) {
          __eqDeps.STATE.results.forEach(function (r) {
            var fArr = __eqDeps.STATE.featuresBySym[r.symbol];
            var ctx = __eqDeps.STATE.ctxBySym[r.symbol];
            if (Array.isArray(fArr) && fArr.length) {
              r.liveStatus = eng.evaluateLiveStatus(r.best, fArr, ctx || { symbol: r.symbol, tf: r.tf });
            }
          });
          (0, __eqDeps.renderBatchKpis)();
          (0, __eqDeps.renderResultsViews)();
        }

        notify('🧠 Cérebro 16D Retreinado SEM RUÍDO (' + cleanSet.length + ' amostras puras · OOS ' + winHead.mlOosWinRatePct + '%)!', 'ok');
      } finally {
        teacherState.busyTrain = false;
        rerenderActiveModalOrBrain();
      }
    }

    /* =====================================================================
     * 5. INTERFACE DO MODAL (3 ABAS: NÃO-ENTRADAS / SINAIS / FAXINA ML)
     * ===================================================================== */
    function ensureModalTabBarInstalled() {
      var listEl = document.getElementById('modal-trades-list');
      if (!listEl || !listEl.parentElement) return null;
      var modalCard = listEl.parentElement;
      modalCard.classList.remove('max-w-2xl');
      modalCard.classList.add('max-w-3xl');

      var bar = document.getElementById('eq-teacher-tabs-bar');
      if (!bar) {
        bar = document.createElement('div');
        bar.id = 'eq-teacher-tabs-bar';
        bar.className = 'flex flex-wrap items-center justify-between gap-1.5 bg-terminal-950 border border-terminal-800 rounded-xl p-1.5 text-[10.5px]';
        modalCard.insertBefore(bar, listEl);
      }
      return bar;
    }

    function renderTabNavigation(item, missedCount) {
      var bar = ensureModalTabBarInstalled();
      if (!bar) return;
      var sigCount = (item && item.best && Array.isArray(item.best.signals)) ? item.best.signals.length : 0;
      var curatedCount = Object.keys(teacherState.curatedMap).length;
      var hasCoin = Boolean(item);

      var btnCls = function (tabId) {
        var on = teacherState.activeTab === tabId;
        return 'px-2.5 py-1.5 rounded-lg font-bold transition ' +
          (on ? 'bg-white text-[#050506] font-extrabold' : 'bg-terminal-900 text-[#a1a1aa] hover:text-white border border-terminal-800');
      };

      bar.innerHTML =
        '<div class="flex flex-wrap items-center gap-1">' +
          (hasCoin
            ? '<button type="button" data-t-tab="missed" class="' + btnCls('missed') + '">🕵️ Por Que Não Entrou? (' + missedCount + ')</button>' +
              '<button type="button" data-t-tab="signals" class="' + btnCls('signals') + '">📊 Sinais Executados (' + sigCount + ')</button>'
            : '') +
          '<button type="button" data-t-tab="brain" class="' + btnCls('brain') + '">🧹 Faxina &amp; Cérebro ML (' + curatedCount + ' curadas)</button>' +
        '</div>' +
        (teacherState.activeTab === 'missed' && hasCoin
          ? '<div class="flex items-center gap-1 text-[10px]">' +
              '<button type="button" data-m-flt="ALL" class="px-2 py-1 rounded ' + (teacherState.missedFilter === 'ALL' ? 'badge-good font-bold' : 'bg-terminal-900 text-[#8a8a95]') + '">Todos</button>' +
              '<button type="button" data-m-flt="WAVE" class="px-2 py-1 rounded ' + (teacherState.missedFilter === 'WAVE' ? 'badge-great font-bold' : 'bg-terminal-900 text-[#8a8a95]') + '">🚀 Ondas</button>' +
              '<button type="button" data-m-flt="TRAP" class="px-2 py-1 rounded ' + (teacherState.missedFilter === 'TRAP' ? 'badge-bad font-bold' : 'bg-terminal-900 text-[#8a8a95]') + '">🪤 Traps</button>' +
            '</div>'
          : '');

      Array.prototype.forEach.call(bar.querySelectorAll('[data-t-tab]'), function (b) {
        b.onclick = function () {
          teacherState.activeTab = b.getAttribute('data-t-tab');
          rerenderActiveModalOrBrain();
        };
      });
      Array.prototype.forEach.call(bar.querySelectorAll('[data-m-flt]'), function (b) {
        b.onclick = function () {
          teacherState.missedFilter = b.getAttribute('data-m-flt');
          rerenderActiveModalOrBrain();
        };
      });
    }

    function renderMissedOpportunitiesView(item, events) {
      var listEl = document.getElementById('modal-trades-list');
      if (!listEl) return;

      var filtered = events.filter(function (ev) {
        if (teacherState.missedFilter === 'WAVE') return ev.kind === 'WAVE';
        if (teacherState.missedFilter === 'TRAP') return ev.kind === 'TRAP';
        return true;
      });

      // Diagnóstico da vela ATUAL (ao vivo) no topo
      var feats = (__eqDeps.STATE.featuresBySym && __eqDeps.STATE.featuresBySym[item.symbol]) || [];
      var lastF = feats.length ? feats[feats.length - 1] : null;
      var liveHtml = '';
      if (lastF && !(item.liveStatus && item.liveStatus.directTrigger)) {
        var liveDiag = diagnoseWhyStrategySkippedBar(lastF, item);
        liveHtml =
          '<div class="bg-terminal-950 border border-terminal-700 rounded-xl p-3 space-y-1.5">' +
            '<div class="flex items-center justify-between gap-2">' +
              '<strong class="text-white text-[11.5px]">📡 Vela Atual Ao Vivo ($' + (0, __eqDeps.fmtPrice)(lastF.close) + ') — Por que não entrou agora:</strong>' +
              '<span class="px-2 py-0.5 rounded badge-neutral text-[9.5px] font-bold">AGORA</span>' +
            '</div>' +
            '<div class="space-y-1 text-[10.5px]">' +
              liveDiag.blockers.map(function (b) {
                return '<div class="sem-warn">• ' + esc(b.text) + '</div>';
              }).join('') +
            '</div>' +
          '</div>';
      }

      if (!filtered.length) {
        listEl.innerHTML = liveHtml + '<div class="text-center text-[#8a8a95] py-6 bg-terminal-950 rounded-xl border border-terminal-800">Nenhuma grande onda perdida ou trap relevante encontrada fora das entradas desta janela.</div>';
        return;
      }

      var cardsHtml = filtered.map(function (ev, idx) {
        var cur = teacherState.curatedMap[ev.id];
        var isBlack = Boolean(teacherState.blacklistMap[ev.id]);
        var isWave = ev.kind === 'WAVE';

        var statusPill = cur
          ? (cur.y_win === 1
            ? '<span class="px-2 py-0.5 rounded badge-great text-[9.5px] font-extrabold">✓ SALVA: OPORTUNIDADE A+ (4x)</span>'
            : '<span class="px-2 py-0.5 rounded badge-bad text-[9.5px] font-extrabold">✓ SALVA: TRAP CONFIRMADA (4x)</span>')
          : (isBlack
            ? '<span class="px-2 py-0.5 rounded badge-neutral text-[9.5px] font-bold">🗑️ RUÍDO EXCLUÍDO</span>'
            : (isWave
              ? '<span class="px-2 py-0.5 rounded badge-warn text-[9.5px] font-extrabold">🚀 ONDA SEM ENTRADA (+' + ev.mfePct + '% spot / +' + Math.abs(ev.roe10xPct) + '% ROE)</span>'
              : '<span class="px-2 py-0.5 rounded badge-good text-[9.5px] font-extrabold">🛡️ TRAP EVITADA (-' + ev.maePct + '% spot / ' + ev.roe10xPct + '% ROE)</span>'));

        return '<div class="bg-terminal-950 border ' + (cur ? 'border-[#00ff88]/55' : 'border-terminal-800') + ' rounded-xl p-3 space-y-2" style="' + (isBlack ? 'opacity:.52;' : '') + '">' +
          '<div class="flex flex-wrap items-center justify-between gap-2">' +
            '<div>' +
              '<strong class="text-white text-xs">' + esc(ev.symbol) + ' · ' + fmtDt(ev.time) + '</strong>' +
              '<span class="text-[#8a8a95] text-[10.5px] ml-2">Preço $' + (0, __eqDeps.fmtPrice)(ev.price) + '</span>' +
            '</div>' +
            statusPill +
          '</div>' +

          '<div class="bg-terminal-900/90 border border-terminal-800 rounded-lg p-2.5 space-y-1 text-[10.5px]">' +
            '<div class="text-[#a1a1aa] font-bold">Por que <span class="text-white">' + esc(item.best.strategy.name) + '</span> NÃO entrou nesta vela:</div>' +
            ev.diag.blockers.map(function (b) {
              return '<div class="' + (b.code === 'ML_VETO' ? 'sem-bad font-bold' : 'sem-warn') + '">✖ ' + esc(b.text) + '</div>';
            }).join('') +
            (ev.diag.passed.length
              ? '<div class="text-[9.8px] text-[#8a8a95] pt-1">Confluências que já estavam prontas: <span class="sem-good">' + esc(ev.diag.passed.join(' · ')) + '</span></div>'
              : '') +
          '</div>' +

          '<div class="flex flex-wrap items-center justify-between gap-1.5 pt-0.5 text-[10px]">' +
            '<span class="text-[#8a8a95]">Desfecho após essa vela: Máx <strong class="sem-great">+' + ev.mfePct + '%</strong> · Mín <strong class="sem-bad">-' + ev.maePct + '%</strong></span>' +
            '<div class="flex flex-wrap items-center gap-1.5">' +
              '<button type="button" data-ev-teach="OPPORTUNITY_A_PLUS" data-ev-idx="' + idx + '" class="px-2.5 py-1.5 rounded-lg bg-[#00ff88]/15 hover:bg-[#00ff88]/25 border border-[#00ff88]/50 sem-great font-extrabold">🚀 Perda de Oportunidade (Treinar A+)</button>' +
              '<button type="button" data-ev-teach="CONFIRMED_TRAP" data-ev-idx="' + idx + '" class="px-2.5 py-1.5 rounded-lg bg-[#ff1e42]/15 hover:bg-[#ff1e42]/25 border border-[#ff1e42]/50 sem-bad font-extrabold">🪤 Você Acertou: Foi Trap</button>' +
              '<button type="button" data-ev-teach="DELETE_NOISE" data-ev-idx="' + idx + '" class="px-2 py-1.5 rounded-lg bg-terminal-850 hover:bg-terminal-800 border border-terminal-700 text-[#a1a1aa] font-bold">🗑️ Ruído</button>' +
            '</div>' +
          '</div>' +
        '</div>';
      }).join('');

      listEl.innerHTML = liveHtml + cardsHtml;

      Array.prototype.forEach.call(listEl.querySelectorAll('[data-ev-teach]'), function (btn) {
        btn.onclick = function () {
          var idx = Number(btn.getAttribute('data-ev-idx'));
          var action = btn.getAttribute('data-ev-teach');
          var targetEv = filtered[idx];
          if (targetEv) recordHumanFeedback(targetEv, action);
        };
      });
    }

    function renderModalTradesList(signals) {
      var listEl = document.getElementById('modal-trades-list');
      if (!listEl) return;

      var sym = __eqDeps.STATE.activeAuditSym;
      var item = (__eqDeps.STATE.results || []).find(function (r) { return r.symbol === sym; });
      var feats = (__eqDeps.STATE.featuresBySym && __eqDeps.STATE.featuresBySym[sym]) || [];
      var featByTime = new Map(feats.map(function (f) { return [Number(f.time), f]; }));

      var sigs = Array.isArray(signals) ? signals.slice().reverse() : [];
      if (!sigs.length) {
        listEl.innerHTML = '<div class="text-center text-[#8a8a95] py-6 bg-terminal-950 rounded-xl border border-terminal-800">Nenhuma operação executada pela estratégia nesta janela. Abra a aba <strong class="text-white">🕵️ Por Que Não Entrou?</strong> acima para auditar os motivos!</div>';
        return;
      }

      listEl.innerHTML = sigs.map(function (s, idx) {
        var col = s.outcome === 'WIN' ? 'sem-great' : (s.outcome === 'BE' ? 'sem-neutral' : 'sem-bad');
        var sampleId = sym + '_' + (item ? item.tf : '15m') + '_' + s.time;
        var cur = teacherState.curatedMap[sampleId];
        var isBlack = Boolean(teacherState.blacklistMap[sampleId]);

        var curBadge = cur
          ? (cur.y_win === 1
            ? '<span class="px-1.5 py-0.5 rounded badge-great text-[9px] font-extrabold">💎 GAIN A+ SALVO</span>'
            : '<span class="px-1.5 py-0.5 rounded badge-bad text-[9px] font-extrabold">🪤 TRAP SALVA</span>')
          : (isBlack ? '<span class="px-1.5 py-0.5 rounded badge-neutral text-[9px]">🗑️ EXCLUÍDO</span>' : '');

        return '<div class="bg-terminal-950 border ' + (cur ? 'border-[#00ff88]/50' : 'border-terminal-800') + ' rounded-xl px-3 py-2.5 space-y-2" style="' + (isBlack ? 'opacity:.5;' : '') + '">' +
          '<div class="flex flex-wrap items-center justify-between gap-2">' +
            '<div>' +
              '<div class="flex items-center gap-2 flex-wrap">' +
                '<strong class="' + (s.side === 'LONG' ? 'sem-good' : 'sem-bad') + '">' + esc(s.side) + '</strong>' +
                '<span class="px-1.5 py-0.5 rounded bg-terminal-850 text-[9.5px] text-[#d4d4d8]">' + esc(s.inOutSample || 'IS') + '</span>' +
                '<span class="text-[#8a8a95] text-[10px]">' + fmtDt(s.time) + '</span>' +
                curBadge +
              '</div>' +
              '<div class="text-[10px] text-[#8a8a95] mt-0.5">Ent $' + (0, __eqDeps.fmtPrice)(s.entry) + ' · Stop $' + (0, __eqDeps.fmtPrice)(s.stop) + ' · BE $' + (0, __eqDeps.fmtPrice)(s.liq1) + ' · Surf $' + (0, __eqDeps.fmtPrice)(s.target) + '</div>' +
            '</div>' +
            '<strong class="' + col + ' text-xs">' + esc(s.outcome) + ' (' + (s.resultPct >= 0 ? '+' : '') + s.resultPct + '%)</strong>' +
          '</div>' +
          '<div class="flex flex-wrap items-center justify-end gap-1.5 pt-1 border-t border-terminal-800/70 text-[9.8px]">' +
            '<button type="button" data-sig-teach="OPPORTUNITY_A_PLUS" data-sig-idx="' + idx + '" class="px-2 py-1 rounded-lg bg-[#00ff88]/15 border border-[#00ff88]/45 sem-great font-extrabold">💎 Deu Certo p/ Caralho (+A+)</button>' +
            '<button type="button" data-sig-teach="CONFIRMED_TRAP" data-sig-idx="' + idx + '" class="px-2 py-1 rounded-lg bg-[#ff1e42]/15 border border-[#ff1e42]/45 sem-bad font-extrabold">🪤 Foi Trap (+Veto)</button>' +
            '<button type="button" data-sig-teach="DELETE_NOISE" data-sig-idx="' + idx + '" class="px-2 py-1 rounded-lg bg-terminal-850 border border-terminal-700 text-[#a1a1aa] font-bold">🗑️ Excluir Ruído</button>' +
          '</div>' +
        '</div>';
      }).join('');

      Array.prototype.forEach.call(listEl.querySelectorAll('[data-sig-teach]'), function (btn) {
        btn.onclick = function () {
          var idx = Number(btn.getAttribute('data-sig-idx'));
          var action = btn.getAttribute('data-sig-teach');
          var s = sigs[idx];
          if (!s) return;
          var f = s.featureSnap || featByTime.get(Number(s.time)) || {};
          var lev = Math.max(1, Number(s.leverage || __eqDeps.STATE.leverage || 10));
          var spotMove = Math.abs(Number(s.resultPct || 0)) / lev;
          recordHumanFeedback({
            id: sym + '_' + (item ? item.tf : '15m') + '_' + s.time,
            symbol: sym,
            tf: item ? item.tf : '15m',
            time: s.time,
            price: s.entry,
            mfePct: s.resultPct > 0 ? Math.max(6, Number(spotMove.toFixed(2))) : 0.4,
            maePct: s.resultPct < 0 ? Math.max(2.5, Number(spotMove.toFixed(2))) : 0.4,
            vec16: encodeCanonicalVec16(f)
          }, action);
        };
      });
    }

    function renderBrainCleanerView() {
      var listEl = document.getElementById('modal-trades-list');
      if (!listEl) return;

      var curatedList = Object.values(teacherState.curatedMap).sort(function (a, b) {
        return Number(b.curatedAt || b.candle_time || 0) - Number(a.curatedAt || a.candle_time || 0);
      });

      var pureAuto = 0, noiseAuto = 0, blackCnt = Object.keys(teacherState.blacklistMap).length;
      teacherState.cloudAutoSamples.forEach(function (s) {
        var st = classifyAutoSampleNoiseStatus(s);
        if (st === 'PURE_GAIN' || st === 'PURE_TRAP') pureAuto++;
        else if (st === 'NOISE') noiseAuto++;
      });

      var cleanReady = buildCleanTrainingDataset();
      var cleanGains = cleanReady.filter(function (x) { return Number(x.y_win) === 1; }).length;
      var cleanTraps = cleanReady.length - cleanGains;

      var allRowsToShow = curatedList.map(function (c) { return Object.assign({}, c, { __src: 'HUMAN' }); });
      teacherState.cloudAutoSamples.slice(0, 80).forEach(function (s) {
        if (!teacherState.curatedMap[s.id] && !teacherState.blacklistMap[s.id]) {
          allRowsToShow.push(Object.assign({}, s, { __src: classifyAutoSampleNoiseStatus(s) }));
        }
      });

      listEl.innerHTML =
        '<div class="space-y-2.5">' +
          '<div class="bg-terminal-950 border border-terminal-700 rounded-xl p-3 space-y-2.5">' +
            '<div class="flex flex-wrap items-center justify-between gap-2">' +
              '<div>' +
                '<strong class="text-white text-xs">🧹 Central Anti-Ruído do Cérebro ML 16D</strong>' +
                '<div class="text-[10px] text-[#8a8a95]">Treina somente com Mega-Gains claros vs. Traps Reais (elimina a média cinzenta dos trades mornos).</div>' +
              '</div>' +
              '<button type="button" id="btn-retrain-clean-ml" class="px-3 py-2 rounded-xl bg-[#00ff88] text-[#050506] font-extrabold text-[11px]">' +
                (teacherState.busyTrain ? '⏳ Treinando 16D...' : '🧠 Retreinar Cérebro Limpo Agora') +
              '</button>' +
            '</div>' +

            '<div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-[10px]">' +
              '<div class="bg-terminal-900 border border-terminal-800 rounded-lg p-2"><span class="text-[#8a8a95] block">Suas Marcações (4x)</span><strong class="sem-great text-sm">' + curatedList.length + '</strong></div>' +
              '<div class="bg-terminal-900 border border-terminal-800 rounded-lg p-2"><span class="text-[#8a8a95] block">Extremos Puros Auto</span><strong class="text-white text-sm">' + pureAuto + '</strong></div>' +
              '<div class="bg-terminal-900 border border-terminal-800 rounded-lg p-2"><span class="text-[#8a8a95] block">Ruído Morno Detectado</span><strong class="sem-warn text-sm">' + noiseAuto + '</strong></div>' +
              '<div class="bg-terminal-900 border border-terminal-800 rounded-lg p-2"><span class="text-[#8a8a95] block">Prontas p/ Treino</span><strong class="sem-good text-sm">' + cleanReady.length + ' (' + cleanGains + 'G/' + cleanTraps + 'T)</strong></div>' +
            '</div>' +

            '<div class="flex flex-wrap items-center justify-between gap-2 pt-1 text-[10px]">' +
              '<label class="inline-flex items-center gap-1.5 cursor-pointer bg-terminal-900 border border-terminal-800 rounded-lg px-2.5 py-1.5 text-[#d4d4d8]">' +
                '<input type="checkbox" id="chk-only-human-ml" ' + (teacherState.onlyHumanMode ? 'checked' : '') + ' class="accent-[#00ff88]" />' +
                '<span>🎯 Treinar <strong>100% SÓ</strong> com minhas marcações manuais (ignorar automáticas)</span>' +
              '</label>' +
              '<div class="flex flex-wrap items-center gap-1.5">' +
                '<button type="button" id="btn-purge-lukewarm" class="px-2.5 py-1.5 rounded-lg badge-warn font-extrabold">🧹 Expurgar Ruído Morno (' + noiseAuto + ')</button>' +
                '<span class="text-[#71717a]">Blacklist: ' + blackCnt + '</span>' +
              '</div>' +
            '</div>' +
          '</div>' +

          '<div class="space-y-1.5">' +
            (allRowsToShow.length
              ? allRowsToShow.slice(0, 60).map(function (r) {
                  var isHum = r.__src === 'HUMAN';
                  var isNoise = r.__src === 'NOISE';
                  var tag = isHum
                    ? (Number(r.y_win) === 1 ? '<span class="px-1.5 py-0.5 rounded badge-great text-[9px] font-extrabold">HUMANO · GAIN A+ (4x)</span>' : '<span class="px-1.5 py-0.5 rounded badge-bad text-[9px] font-extrabold">HUMANO · TRAP (4x)</span>')
                    : (isNoise
                      ? '<span class="px-1.5 py-0.5 rounded badge-warn text-[9px] font-bold">⚠️ RUÍDO MORNO (IGNORADO NO TREINO)</span>'
                      : (Number(r.y_win) === 1 ? '<span class="px-1.5 py-0.5 rounded badge-good text-[9px]">AUTO · ONDA FORTE</span>' : '<span class="px-1.5 py-0.5 rounded badge-bad text-[9px]">AUTO · TRAP</span>'));

                  return '<div class="flex flex-wrap items-center justify-between gap-2 bg-terminal-950 border border-terminal-800 rounded-xl px-3 py-2 text-[10.5px]">' +
                    '<div>' +
                      '<div class="flex items-center gap-2 flex-wrap">' +
                        '<strong class="text-white">' + esc(r.symbol) + '</strong>' +
                        '<span class="text-[#8a8a95]">' + esc(String(r.tf || '15m').toUpperCase()) + ' · ' + fmtDt(r.candle_time) + '</span>' +
                        tag +
                      '</div>' +
                      '<div class="text-[9.8px] text-[#8a8a95] mt-0.5">MFE +' + Number(r.mfe_pct || 0).toFixed(2) + '% · MAE -' + Number(r.mae_pct || 0).toFixed(2) + '% · Líq ' + (Number(r.net_pct || 0) >= 0 ? '+' : '') + Number(r.net_pct || 0).toFixed(2) + '%</div>' +
                    '</div>' +
                    '<button type="button" data-del-sample="' + esc(r.id) + '" class="px-2.5 py-1 rounded-lg badge-bad font-bold text-[10px]">🗑️ Excluir</button>' +
                  '</div>';
                }).join('')
              : '<div class="text-center text-[#8a8a95] py-6 bg-terminal-950 rounded-xl border border-terminal-800">Nenhuma amostra carregada ainda. Clique numa moeda para marcar Oportunidades A+ e Traps!</div>') +
          '</div>' +
        '</div>';

      var btnTrain = document.getElementById('btn-retrain-clean-ml');
      if (btnTrain) btnTrain.onclick = retrainCleanBrainAndPublish;

      var btnPurge = document.getElementById('btn-purge-lukewarm');
      if (btnPurge) btnPurge.onclick = purgeAllLukewarmNoiseNow;

      var chkHuman = document.getElementById('chk-only-human-ml');
      if (chkHuman) {
        chkHuman.onchange = function () {
          teacherState.onlyHumanMode = Boolean(chkHuman.checked);
          saveTeacherStorage();
          renderBrainCleanerView();
        };
      }

      Array.prototype.forEach.call(listEl.querySelectorAll('[data-del-sample]'), function (btn) {
        btn.onclick = function () {
          var sid = btn.getAttribute('data-del-sample');
          if (!sid) return;
          recordHumanFeedback({ id: sid }, 'DELETE_NOISE');
        };
      });
    }

    function rerenderActiveModalOrBrain() {
      var sym = __eqDeps.STATE.activeAuditSym;
      var item = sym ? (__eqDeps.STATE.results || []).find(function (r) { return r.symbol === sym; }) : null;

      if (!item && teacherState.activeTab !== 'brain') {
        teacherState.activeTab = 'brain';
      }

      if (item) {
        if (teacherState.lastScanSym !== item.symbol) {
          teacherState.lastScanEvents = scanMissedWavesAndTrapsForCoin(item);
          teacherState.lastScanSym = item.symbol;
        }
      } else {
        teacherState.lastScanEvents = [];
      }

      renderTabNavigation(item, teacherState.lastScanEvents.length);

      if (teacherState.activeTab === 'brain') {
        renderBrainCleanerView();
      } else if (teacherState.activeTab === 'signals' && item) {
        renderModalTradesList(item.best.signals);
      } else if (item) {
        renderMissedOpportunitiesView(item, teacherState.lastScanEvents);
      }
    }

    /* =====================================================================
     * 6. FUNÇÕES OFICIAIS DO CONTRATO BACKTEST-AUDIT (100% COMPATÍVEIS)
     * ===================================================================== */
    function openTradeAuditModal(sym, autoRunDna) {
      var item = (__eqDeps.STATE.results || []).find(function (r) { return r.symbol === sym; });
      if (!item) return;
      __eqDeps.STATE.activeAuditSym = sym;
      teacherState.lastScanSym = '';
      if (teacherState.activeTab === 'brain') teacherState.activeTab = 'missed';

      var dnaBox = document.getElementById('modal-dna-box');
      if (dnaBox) dnaBox.classList.add('hidden');

      var sc = item.scanner || {};
      var titleEl = document.getElementById('modal-sym-title');
      var subEl = document.getElementById('modal-sym-sub');
      var snapEl = document.getElementById('modal-scanner-snap');

      if (titleEl) titleEl.textContent = item.symbol + ' (' + item.tf.toUpperCase() + ' • ' + __eqDeps.STATE.leverage + 'x) — ' + item.best.strategy.name;
      if (subEl) {
        subEl.textContent = 'Retorno: ' + (item.best.stats.netReturnPct >= 0 ? '+' : '') + item.best.stats.netReturnPct +
          '% • OOS 30%: ' + (item.best.stats.oosNetPct >= 0 ? '+' : '') + item.best.stats.oosNetPct +
          '% • Win ' + item.best.stats.winRate + '% • PF ' + item.best.stats.profitFactor;
      }
      if (snapEl) {
        snapEl.innerHTML = 'Score <strong>' + (sc.ignitionLong || 0) + '/100</strong> · TPS <strong>' +
          (sc.tps1m || 0) + '/s (' + (sc.tpsRatio || 1) + 'x)</strong> · OI <strong>' +
          (0, __eqDeps.fmtSigned)(sc.effOiTrend || 0, 2) + '</strong> · BTC <strong>' +
          (0, __eqDeps.fmtSigned)(sc.expBtc5m || 0, 1) + '</strong>';
      }

      hydrateCloudDatasetsOnce(false);
      rerenderActiveModalOrBrain();

      var modal = document.getElementById('trades-modal');
      if (modal) modal.classList.remove('hidden');
      if (autoRunDna) runDnaRefinementForActiveModalCoin();
    }

    function openStandaloneBrainCleanerModal() {
      __eqDeps.STATE.activeAuditSym = null;
      teacherState.activeTab = 'brain';
      var titleEl = document.getElementById('modal-sym-title');
      var subEl = document.getElementById('modal-sym-sub');
      var snapEl = document.getElementById('modal-scanner-snap');
      var dnaBox = document.getElementById('modal-dna-box');
      if (dnaBox) dnaBox.classList.add('hidden');
      if (titleEl) titleEl.textContent = '🧹 CENTRAL DE FAXINA ANTI-RUÍDO & TREINO ATIVO ML 16D';
      if (subEl) subEl.textContent = 'Exclua dados ruidosos e treine a IA somente com Mega-Gains A+ vs. Traps Reais';
      if (snapEl) snapEl.innerHTML = 'Clique também em qualquer moeda da lista para auditar <strong>Por Que Não Entrou</strong> vela a vela.';

      var modal = document.getElementById('trades-modal');
      if (modal) modal.classList.remove('hidden');
      rerenderActiveModalOrBrain();
      hydrateCloudDatasetsOnce(true).then(function () {
        if (teacherState.activeTab === 'brain') renderBrainCleanerView();
      });
    }

    function runDnaRefinementForActiveModalCoin() {
      var sym = __eqDeps.STATE.activeAuditSym;
      var item = (__eqDeps.STATE.results || []).find(function (r) { return r.symbol === sym; });
      var features = __eqDeps.STATE.featuresBySym && __eqDeps.STATE.featuresBySym[sym];
      var engine = root.EncryptosBacktestEngine;
      var dnaBox = document.getElementById('modal-dna-box');
      if (!item || !dnaBox || !engine || typeof engine.refineStrategyDna !== 'function') return;
      if (!Array.isArray(features) || features.length < 35) return;

      var res = engine.refineStrategyDna(item.best, features, sym, {
        leverage: __eqDeps.STATE.leverage,
        stopMode: __eqDeps.STATE.stopMode,
        stopFixedPct: __eqDeps.STATE.stopFixedPct,
        beTriggerPct: __eqDeps.STATE.beTriggerPct
      });
      dnaBox.classList.remove('hidden');
      if (!res.ok || !res.refined) {
        dnaBox.innerHTML = '<div class="sem-warn">🧬 ' + esc(res.reason || 'Estratégia atual já é a ótima.') + '</div>';
        return;
      }
      var rep = res.report;
      dnaBox.innerHTML =
        '<div class="flex justify-between"><strong class="text-white">🧬 DNA Refinado (' + esc(res.refined.strategy.name) + ')</strong><span class="sem-great">' + rep.beforeWinRate + '% ➔ ' + rep.afterWinRate + '% Win</span></div>' +
        '<div class="text-[10px] text-[#a1a1aa]">Filtros: <strong class="text-white">' + esc((rep.addedTags || []).join(' + ') || 'Ajuste Surf') + '</strong></div>' +
        '<div class="flex justify-end gap-2">' +
          '<button type="button" id="btn-dna-apply-coin" class="px-3 py-1.5 rounded-lg bg-[#00ff88] text-[#050506] font-extrabold">✅ Aplicar</button>' +
        '</div>';

      var applyBtn = document.getElementById('btn-dna-apply-coin');
      if (applyBtn) {
        applyBtn.onclick = function () {
          item.best = res.refined;
          teacherState.lastScanSym = '';
          rerenderActiveModalOrBrain();
          (0, __eqDeps.renderBatchKpis)();
          (0, __eqDeps.renderEquityCurveCanvas)();
          (0, __eqDeps.renderResultsViews)();
          notify('🧬 DNA aplicado em ' + sym + '!', 'ok');
        };
      }
    }

    function sendOrderToPaperBotBridge(sym) {
      var item = (__eqDeps.STATE.results || []).find(function (r) { return r.symbol === sym; });
      var plan = item && item.liveStatus && (item.liveStatus.livePlan || item.liveStatus.tacticalPlan);
      if (!plan) { notify('Plano tático indisponível.', 'err'); return; }
      var capEl = document.getElementById('inp-capital');
      var cap = Math.max(50, Number((capEl && capEl.value) || __eqDeps.STATE.capitalUsd || 10000));
      var ord = root.EncryptosBacktestEngine.calculateDeterministicOrder(plan, sym, item.tf, cap);
      if (ord && ord.text) {
        (0, __eqDeps.copyTextSafe)(ord.text, '🚀 Ordem ' + sym + ' (' + __eqDeps.STATE.leverage + 'x · Q=' + ord.qtyFmt + ') enviada ao Paper Bot!');
      }
    }

    function exportUnifiedRankingCsv() {
      if (!(__eqDeps.STATE.results && __eqDeps.STATE.results.length)) {
        notify('Rode um lote primeiro.', 'info');
        return;
      }
      var hdr = ['Rank', 'Ativo', 'TF', 'Alavancagem', 'StopMode', 'BE_Pct', 'Preco', 'Score', 'Estrategia', 'Trades', 'WinRate', 'Retorno_ROE_Pct', 'OOS_30_Pct', 'PF', 'Maior_Onda'];
      var rows = (0, __eqDeps.getFilteredAndSortedResults)().map(function (r, i) {
        var s = r.best.stats, sc = r.scanner || {};
        return [
          i + 1, r.symbol, r.tf, __eqDeps.STATE.leverage + 'x', __eqDeps.STATE.stopMode,
          __eqDeps.STATE.beTriggerPct, (0, __eqDeps.fmtPrice)(r.lastPrice), sc.ignitionLong || 0,
          '"' + String(r.best.strategy.name || '').replace(/"/g, '""') + '"',
          s.totalExec, s.winRate, s.netReturnPct, s.oosNetPct, s.profitFactor, s.maxWavePct
        ].join(',');
      });
      var blob = new Blob(['\uFEFF' + [hdr.join(',')].concat(rows).join('\n')], { type: 'text/csv;charset=utf-8;' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'encryptos_backtest_' + __eqDeps.STATE.leverage + 'x_' + __eqDeps.STATE.tf + '.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1200);
      notify('⬇️ Ranking exportado em .CSV!', 'ok');
    }

    /* =====================================================================
     * 7. ATALHO NO TOPO + CLIQUE DIRETO NO NOME DA MOEDA ABRE A AUTÓPSIA
     * ===================================================================== */
    function updateTopTeacherButtonBadge() {
      if (typeof document === 'undefined') return;
      var b = document.getElementById('btn-open-ml-cleaner');
      if (b) {
        var cnt = Object.keys(teacherState.curatedMap).length;
        b.innerHTML = '🧹 Treino &amp; Ruído ML <span class="sem-great">(' + cnt + ')</span>';
      }
    }

    function installDomHooksOnce() {
      if (typeof document === 'undefined') return;
      loadTeacherStorage();

      var vaultBtn = document.getElementById('btn-open-vault');
      if (vaultBtn && vaultBtn.parentElement && !document.getElementById('btn-open-ml-cleaner')) {
        var cleanBtn = document.createElement('button');
        cleanBtn.id = 'btn-open-ml-cleaner';
        cleanBtn.type = 'button';
        cleanBtn.className = 'shrink-0 px-2.5 py-1.5 rounded-xl bg-terminal-850 hover:bg-terminal-800 border border-[#00ff88]/45 text-white font-bold transition';
        cleanBtn.onclick = openStandaloneBrainCleanerModal;
        vaultBtn.insertAdjacentElement('afterend', cleanBtn);
        updateTopTeacherButtonBadge();
      }

      // Faz o clique direto no nome da moeda ([data-curve-sym]) abrir também a Autópsia de Não-Entrada
      if (!document.body.__eqTeacherCurveHooked) {
        document.body.__eqTeacherCurveHooked = true;
        document.addEventListener('click', function (ev) {
          var c = ev.target && ev.target.closest ? ev.target.closest('[data-curve-sym]') : null;
          if (c) {
            var sym = c.getAttribute('data-curve-sym');
            if (sym) {
              teacherState.activeTab = 'missed';
              setTimeout(function () { openTradeAuditModal(sym, false); }, 20);
            }
          }
        });
      }
    }

    if (typeof document !== 'undefined') {
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', installDomHooksOnce);
      else setTimeout(installDomHooksOnce, 0);
    }

    root.EncryptosActiveTeacher = {
      VERSION: '5.2.0',
      openCoinForensics: function (sym) { teacherState.activeTab = 'missed'; openTradeAuditModal(sym, false); },
      openBrainCleaner: openStandaloneBrainCleanerModal,
      purgeAllLukewarmNoiseNow: purgeAllLukewarmNoiseNow,
      retrainCleanBrainAndPublish: retrainCleanBrainAndPublish,
      getState: function () { return teacherState; }
    };

    return {
      openTradeAuditModal: openTradeAuditModal,
      renderModalTradesList: renderModalTradesList,
      runDnaRefinementForActiveModalCoin: runDnaRefinementForActiveModalCoin,
      sendOrderToPaperBotBridge: sendOrderToPaperBotBridge,
      exportUnifiedRankingCsv: exportUnifiedRankingCsv
    };
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);