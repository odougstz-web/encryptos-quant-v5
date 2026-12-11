/**
 * AUTÓPSIA FORENSE DE CANDLE + MELHOR TF POR MOEDA + ML 40-50% — js/candle-forensics-ml.js (v1.0)
 * Módulo enxuto (~240 linhas) | Zero Build Step | Safari iOS & PC | Sync Firebase + Ler com IA
 */
(function (root) {
  'use strict';

  const BANK_KEY = 'eq_forensic_ml_bank_v1';
  const DNA_VAULT_KEY = 'eq_tv_saved_dna_v1';

  const state = {
    bank: loadBank(),
    mode: 'SIGNALS', // 'SIGNALS' | 'ALL' | 'OFF'
    chart: null,
    series: null,
    candles: [],
    markersByTime: new Map(),
    forensicByTime: new Map(),
    lockedTime: null,
    cardHovered: false,
    hideTimer: null
  };

  function loadBank() {
    try {
      const s = JSON.parse(localStorage.getItem(BANK_KEY) || 'null');
      if (s && Array.isArray(s.samples)) return s;
    } catch (_) {}
    return { version: 1, updatedAt: 0, samples: [] };
  }

  function saveBank() {
    state.bank.updatedAt = Date.now();
    try { localStorage.setItem(BANK_KEY, JSON.stringify(state.bank)); } catch (_) {}
    synthesizeDnaToVault();
    pushBankToCloud();
  }

  async function pushBankToCloud() {
    const cfg = root.EncryptosCloudSync?.getConfig?.();
    if (!cfg?.enabled || !cfg?.dbUrl) return;
    const auth = cfg.authSecret ? `?auth=${encodeURIComponent(cfg.authSecret)}` : '';
    try {
      await fetch(`${cfg.dbUrl.replace(/\/+$/, '')}/encryptos_v5/forensic_ml_bank.json${auth}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ updatedAt: state.bank.updatedAt, count: state.bank.samples.length, samples: state.bank.samples.slice(-250) })
      });
    } catch (_) {}
  }

  async function pullBankFromCloud() {
    const cfg = root.EncryptosCloudSync?.getConfig?.();
    if (!cfg?.enabled || !cfg?.dbUrl) return;
    const auth = cfg.authSecret ? `?auth=${encodeURIComponent(cfg.authSecret)}` : '';
    try {
      const r = await fetch(`${cfg.dbUrl.replace(/\/+$/, '')}/encryptos_v5/forensic_ml_bank.json${auth}`, { cache: 'no-store' });
      if (!r.ok) return;
      const d = await r.json();
      if (Array.isArray(d?.samples) && Number(d.updatedAt || 0) > Number(state.bank.updatedAt || 0)) {
        state.bank.samples = d.samples;
        state.bank.updatedAt = d.updatedAt;
        try { localStorage.setItem(BANK_KEY, JSON.stringify(state.bank)); } catch (_) {}
        synthesizeDnaToVault();
      }
    } catch (_) {}
  }

  function toast(msg, tone = 'ok') {
    if (root.__EQ_CHART_BRIDGE__?.toast) return root.__EQ_CHART_BRIDGE__.toast(msg, tone);
    const w = document.getElementById('toast-wrap');
    if (!w) return;
    const el = document.createElement('div');
    el.className = 'pointer-events-auto px-3 py-2 rounded-xl border font-mono text-[11px] bg-[#11161d]/95 border-[#00d992]/50 text-[#00d992] shadow-xl';
    el.textContent = msg;
    w.appendChild(el);
    setTimeout(() => el.remove(), 3000);
  }

  function fmtP(p) {
    if (!Number.isFinite(p) || p <= 0) return '--';
    return p >= 1000 ? p.toFixed(1) : p >= 10 ? p.toFixed(2) : p >= 1 ? p.toFixed(3) : p.toFixed(5);
  }

  /* -----------------------------------------------------------------------
   * 1. VETOR FORENSE & SIMILARIDADE ML (FOCO EM EXPLOSÕES DE 40% A 50%)
   * ----------------------------------------------------------------------- */
  function extractVector(f) {
    return [
      Math.min(1, (f.coilDurationBars || 0) / 8),
      Math.min(1, Math.max(f.preMaxRangeLvl || 0, f.rangeLvl || 0) / 5),
      Math.min(1, (f.tpsJumpRatio || 1) / 3.0),
      f.oiGreenBull ? 1 : 0,
      f.lsrGreenBull ? 1 : 0,
      Math.max(-1, Math.min(1, (f.cvdImb4Pct || 0) / 8)),
      Math.max(-1, Math.min(1, (f.expBtc || 0) / 10)),
      (f.rsi >= 48 && f.rsi <= 69) ? 1 : Math.max(0, 1 - Math.abs((f.rsi || 50) - 58) / 24),
      Math.max(0, 1 - (f.distFromBaseAtr || 0) / 3.2),
      f.boxSweepReclaimUp ? 1 : (f.rangeReleaseUp ? 0.85 : (f.freshBullStart ? 0.55 : 0.15))
    ];
  }

  function scoreForensicMl(f) {
    if (!f) return { prob: 0, megaReadyCount: 0, checks: [] };
    const v = extractVector(f);
    const checks = [
      { ok: Boolean(f.coiledFuel || (f.coilDurationBars || 0) >= 4), lbl: `Causa R${Math.max(f.preMaxRangeLvl || 0, f.rangeLvl || 0)} (${f.coilDurationBars || 0}v)` },
      { ok: Boolean(f.oiGreenBull && f.lsrGreenBull), lbl: 'Squeeze (OI↑ + LSR↓)' },
      { ok: Boolean((f.tpsJumpRatio || 1) >= 1.45 && (f.cvdImb4Pct || 0) >= 1.8), lbl: `Ignição TPS ${(f.tpsJumpRatio || 1).toFixed(1)}x + CVD` },
      { ok: Boolean(f.symbol === 'BTCUSDT' || (f.expBtc || 0) > 0 || f.heldHigherLowVsBtc), lbl: 'Forte vs BTC' },
      { ok: Boolean((f.distFromBaseAtr || 0) <= 2.4 && (f.rsi || 50) <= 71 && f.noBullRejectWick), lbl: 'Raiz Limpa (Sem Topo)' }
    ];
    const megaReadyCount = checks.filter((c) => c.ok).length;
    const priorScore = (megaReadyCount / 5) * 100;

    const samples = state.bank.samples;
    if (!samples.length) return { prob: Math.round(priorScore), megaReadyCount, checks };

    let winSimSum = 0, winWeight = 0, lossSimMax = 0;
    for (const s of samples) {
      if (!Array.isArray(s.vec) || s.vec.length !== v.length) continue;
      let distSq = 0;
      for (let i = 0; i < v.length; i++) distSq += (v[i] - s.vec[i]) * (v[i] - s.vec[i]);
      const sim = Math.exp(-distSq * 0.85); // 0..1
      if (s.type === 'LOSS') {
        if (sim > lossSimMax) lossSimMax = sim;
      } else {
        const w = (s.mfePct || 0) >= 35 ? 3.0 : (s.mfePct || 0) >= 18 ? 2.0 : 1.0;
        winSimSum += sim * w;
        winWeight += w;
      }
    }
    const learnedSim = winWeight > 0 ? (winSimSum / winWeight) * 100 : priorScore;
    const trapPenalty = lossSimMax > 0.78 ? (lossSimMax - 0.72) * 55 : 0;
    const blend = Math.min(0.82, samples.length * 0.12);
    const prob = Math.max(5, Math.min(99, Math.round(priorScore * (1 - blend) + learnedSim * blend - trapPenalty)));
    return { prob, megaReadyCount, checks };
  }

  // Transforma os candles salvos em DNA real no Cofre p/ o "Ler com IA" usar na hora!
  function synthesizeDnaToVault() {
    const wins = state.bank.samples.filter((s) => s.type !== 'LOSS');
    if (wins.length < 2) return;
    const rate = (fn) => wins.filter(fn).length / wins.length;
    const gates = [];
    if (rate((s) => s.oiBull) >= 0.65) gates.push('G_OI_GREEN');
    if (rate((s) => s.lsrBull) >= 0.65) gates.push('G_LSR_GREEN');
    if (rate((s) => (s.tpsJump || 1) >= 1.55) >= 0.60) gates.push('G_TPS_16X');
    if (rate((s) => (s.distBase || 0) <= 2.3) >= 0.65) gates.push('G_EARLY_ENTRY');
    if (rate((s) => s.expAccel) >= 0.60) gates.push('G_EXP_ACCEL');

    const dnaSpec = {
      id: 'SAVED__ML_FORENSIC_40_50',
      name: `🧬 IA Forense ML 40-50% (${wins.length} velas aprendidas)`,
      baseRuleId: 'IGN_EARLY_EXPLOSION',
      gateIds: gates.slice(0, 4),
      riskPid: 'SURF_HL_STRUCT',
      isSavedDna: true,
      savedAt: Date.now()
    };
    try {
      const list = JSON.parse(localStorage.getItem(DNA_VAULT_KEY) || '[]').filter((x) => x && x.id !== dnaSpec.id);
      list.unshift(dnaSpec);
      localStorage.setItem(DNA_VAULT_KEY, JSON.stringify(list.slice(0, 20)));
    } catch (_) {}
  }

  // Injeta a regra aprendida direto no EncryptosBacktestEngine (Lote, Chart e Robô)
  function hookBacktestEngine() {
    const eng = root.EncryptosBacktestEngine;
    if (!eng || eng.__forensicHooked) return;
    eng.__forensicHooked = true;
    const origCatalog = eng.getBaseRulesCatalog.bind(eng);
    eng.getBaseRulesCatalog = function (symbol) {
      const cat = origCatalog(symbol);
      const mlRule = {
        id: 'ML_FORENSIC_HUNTER_50',
        name: `🧬 IA Forense ML 40-50% (${state.bank.samples.length} autópsias)`,
        isLongOnly: true,
        tags: ['Similaridade ML ≥ 72%', 'Causa + Squeeze + HFT', 'Alvo Onda 40-50%'],
        check: (f) => {
          if (!f.noBullRejectWick || !f.btcRegimeOkBull || !f.fundingSafeBull || f.close <= f.open) return null;
          const sc = scoreForensicMl(f);
          return (sc.prob >= 72 && sc.megaReadyCount >= 4) ? 'LONG' : null;
        }
      };
      cat.longRules.unshift(mlRule);
      cat.all.unshift(mlRule);
      return cat;
    };
  }

  /* -----------------------------------------------------------------------
   * 2. CÁLCULO FORENSE VELA A VELA (INDICADORES + ONDA REAL FUTURA MFE/MAE)
   * ----------------------------------------------------------------------- */
  function recomputeForensics(candles) {
    state.forensicByTime.clear();
    if (!Array.isArray(candles) || candles.length < 35 || !root.EncryptosBacktestEngine) return;
    const snap = root.__EQ_CHART_BRIDGE__?.getState?.() || {};
    const sym = snap.symbol || (document.getElementById('sym-input')?.value || 'BTCUSDT').toUpperCase();
    const tf = snap.tf || document.querySelector('#tf-bar button.text-\\[\\#00d992\\]')?.getAttribute('data-tf') || '15m';

    const feats = root.EncryptosBacktestEngine.buildFeatureMatrix({
      symbol: sym,
      tf,
      candles,
      btcCandles: snap.btcCandles || [],
      oiPoints: snap.oiPoints || [],
      lsrPoints: snap.lsrPoints || [],
      fundingRate: snap.fundingRate ?? null,
      eassetsSnapshot: snap.eassetsCoin || null,
      timelineRows: snap.timelineRows || []
    });

    for (let i = 0; i < feats.length; i++) {
      const f = feats[i];
      if (!f) continue;
      // Mede o que aconteceu DEPOIS desse candle (até 160 velas à frente) para estudar trades de 40-50%
      let maxH = f.close, minBeforePeak = f.low, runningMin = f.low, barsToPeak = 0;
      const horizon = Math.min(candles.length, i + 160);
      for (let k = i + 1; k < horizon; k++) {
        if (candles[k].low < runningMin) runningMin = candles[k].low;
        if (candles[k].high > maxH) {
          maxH = candles[k].high;
          minBeforePeak = runningMin;
          barsToPeak = k - i;
        }
      }
      const mfePct = Number((((maxH - f.close) / f.close) * 100).toFixed(2));
      const maePct = Number((((minBeforePeak - f.close) / f.close) * 100).toFixed(2));
      const ml = scoreForensicMl(f);
      const isMegaOrigin = i < candles.length - 5 && mfePct >= 18 && maePct >= -3.2 && f.close > f.open && (f.distFromBaseAtr || 0) <= 2.3;

      state.forensicByTime.set(f.time, { f, tf, mfePct, maePct, barsToPeak, ml, isMegaOrigin });
    }
    renderAiSidebarForensicBox();
  }

  function saveCandleAutopsy(time, type = 'WIN') {
    const item = state.forensicByTime.get(time);
    if (!item) return;
    const { f, tf, mfePct, maePct } = item;
    const id = `${f.symbol}_${tf}_${f.time}`;
    state.bank.samples = state.bank.samples.filter((s) => s.id !== id);
    state.bank.samples.push({
      id,
      symbol: f.symbol,
      tf,
      time: f.time,
      type: type === 'LOSS' ? 'LOSS' : (mfePct >= 25 ? 'MEGA_40_50' : 'WIN'),
      mfePct,
      maePct,
      tpsJump: Number((f.tpsJumpRatio || 1).toFixed(2)),
      oiBull: Boolean(f.oiGreenBull),
      lsrBull: Boolean(f.lsrGreenBull),
      distBase: Number((f.distFromBaseAtr || 0).toFixed(2)),
      expAccel: Boolean(f.expRising && f.expBtcRising),
      vec: extractVector(f),
      savedAt: Date.now()
    });
    saveBank();
    recomputeForensics(state.candles);
    renderForensicCard(time, true);
    toast(`🧬 Autópsia salva no ML (${state.bank.samples.length} amostras)! Clique em "🤖 Ler com IA" p/ aplicar.`);
  }

  function autoHarvestChartWinners() {
    let added = 0;
    state.forensicByTime.forEach((item, t) => {
      const mk = state.markersByTime.get(t) || '';
      const isWinSignal = mk.includes('✅') && item.mfePct >= 3.5;
      if ((item.isMegaOrigin || isWinSignal) && item.ml.megaReadyCount >= 3) {
        const id = `${item.f.symbol}_${item.tf}_${t}`;
        if (!state.bank.samples.some((s) => s.id === id)) {
          state.bank.samples.push({
            id, symbol: item.f.symbol, tf: item.tf, time: t,
            type: item.mfePct >= 25 ? 'MEGA_40_50' : 'WIN',
            mfePct: item.mfePct, maePct: item.maePct,
            tpsJump: Number((item.f.tpsJumpRatio || 1).toFixed(2)),
            oiBull: Boolean(item.f.oiGreenBull), lsrBull: Boolean(item.f.lsrGreenBull),
            distBase: Number((item.f.distFromBaseAtr || 0).toFixed(2)),
            expAccel: Boolean(item.f.expRising && item.f.expBtcRising),
            vec: extractVector(item.f), savedAt: Date.now()
          });
          added++;
        }
      }
    });
    if (added > 0) {
      saveBank();
      recomputeForensics(state.candles);
      toast(`⚡ ${added} velas vencedoras/explosivas extraídas p/ o ML! Toque em "🤖 Ler com IA".`);
    } else {
      toast('Nenhuma nova vela explosiva fora do banco neste gráfico.', 'info');
    }
  }

  /* -----------------------------------------------------------------------
   * 3. CARD FLUTUANTE DE AUTÓPSIA FORENSE (HOVER MOUSE OU TOQUE NO DEDO)
   * ----------------------------------------------------------------------- */
  function renderForensicCard(time, isLocked = false) {
    const card = document.getElementById('eq-forensic-card');
    if (!card || state.mode === 'OFF') return;
    const item = state.forensicByTime.get(time);
    if (!item) return;

    const mkText = state.markersByTime.get(time) || '';
    const isSignalOrMega = Boolean(mkText || item.isMegaOrigin);
    if (state.mode === 'SIGNALS' && !isSignalOrMega && !isLocked) return;

    if (state.hideTimer) { clearTimeout(state.hideTimer); state.hideTimer = null; }
    const { f, tf, mfePct, maePct, barsToPeak, ml } = item;
    const dt = new Date(time * 1000).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    const saved = state.bank.samples.find((s) => s.id === `${f.symbol}_${tf}_${time}`);
    const phase = f.boxSweepReclaimUp ? '🧲 SWEEP + RECLAIM' : f.rangeReleaseUp ? '📦➔🚀 SAÍDA DECISÃO' : f.inDecisionZone ? '📦 DENTRO DA CAIXA' : '⚡ FLUXO VELA';

    card.classList.remove('hidden');
    card.innerHTML = `
      <div class="flex items-center justify-between gap-2 border-b border-[#202938] pb-1.5">
        <div>
          <span class="text-[10px] font-extrabold ${mfePct >= 20 ? 'text-[#f5b700]' : 'text-[#00d992]'}">🔬 AUTÓPSIA FORENSE ${isLocked ? '📌' : ''}</span>
          <div class="text-[10px] text-[#7c8b9e]">${f.symbol} • ${tf.toUpperCase()} • ${dt}</div>
        </div>
        <button type="button" id="eq-for-close" class="px-1.5 py-0.5 rounded bg-[#171e28] text-[#7c8b9e] hover:text-white text-[10px]">✕</button>
      </div>
      <div class="grid grid-cols-2 gap-1.5 bg-[#090c10] rounded-xl p-2 border border-[#202938] text-[10px]">
        <div>
          <span class="text-[#7c8b9e] block">Onda Pós-Candle (MFE)</span>
          <strong class="${mfePct >= 20 ? 'text-[#f5b700]' : 'text-[#00d992]'} text-xs">+${mfePct}%</strong> <span class="text-[#7c8b9e]">(${barsToPeak}v)</span>
        </div>
        <div>
          <span class="text-[#7c8b9e] block">Calor Contra (MAE)</span>
          <strong class="text-[#ff4d6d] text-xs">${maePct}%</strong> <span class="text-[#38bdf8]">ML:${ml.prob}%</span>
        </div>
      </div>
      <div class="space-y-1 text-[10px] text-[#edf2f7]">
        <div class="flex justify-between"><span>Gatilho: <strong class="text-[#38bdf8]">${phase}</strong></span><span>Score: <strong>${f.ignitionScoreLong}/100</strong></span></div>
        <div class="flex justify-between"><span>Caixa: <strong class="text-[#f5b700]">R${Math.max(f.preMaxRangeLvl || 0, f.rangeLvl || 0)} (${f.coilDurationBars || 0}v)</strong></span><span>Base: <strong>${(f.distFromBaseAtr || 0).toFixed(1)} ATR</strong></span></div>
        <div class="flex justify-between"><span>OI / LSR: <strong class="${f.oiGreenBull ? 'text-[#00d992]' : 'text-[#ff4d6d]'}">${f.oiGreenBull ? 'OI↑' : 'OI↓'}</strong> · <strong class="${f.lsrGreenBull ? 'text-[#00d992]' : 'text-[#ff4d6d]'}">${f.lsrGreenBull ? 'LSR↓' : 'LSR↑'}</strong></span><span>RSI: <strong>${(f.rsi || 50).toFixed(1)}</strong></span></div>
        <div class="flex justify-between"><span>HFT TPS: <strong class="text-[#38bdf8]">${f.tpsNow}/s (${(f.tpsJumpRatio || 1).toFixed(1)}x)</strong></span><span>CVD 4v: <strong class="${(f.cvdImb4Pct || 0) >= 0 ? 'text-[#00d992]' : 'text-[#ff4d6d]'}">${(f.cvdImb4Pct || 0) >= 0 ? '+' : ''}${(f.cvdImb4Pct || 0).toFixed(1)}%</strong></span></div>
        <div class="flex justify-between"><span>EXP USD / BTC: <strong>${(f.exp || 0).toFixed(1)}</strong> / <strong class="${(f.expBtc || 0) > 0 ? 'text-[#00d992]' : 'text-[#ff4d6d]'}">${(f.expBtc || 0).toFixed(1)}</strong></span><span>Pavio Sup: <strong>${((f.upperWickPct || 0) * 100).toFixed(0)}%</strong></span></div>
        ${mkText ? `<div class="text-[9.5px] text-[#c084fc] truncate">Sinal Gráfico: ${mkText}</div>` : ''}
      </div>
      <div class="flex items-center gap-1.5 pt-1">
        <button type="button" id="eq-for-save-win" class="flex-1 py-1.5 px-2 rounded-lg bg-gradient-to-r from-[#00d992] to-[#38bdf8] text-[#090c10] font-extrabold text-[10px]">
          ${saved && saved.type !== 'LOSS' ? '✓ Gain Salvo no ML' : `🧬 Salvar Gain no ML (${mfePct >= 25 ? '40-50%' : 'Padrão'})`}
        </button>
        <button type="button" id="eq-for-save-loss" title="Ensinar a IA a evitar este falso gatilho" class="py-1.5 px-2 rounded-lg bg-[#ff4d6d]/20 border border-[#ff4d6d]/40 text-[#ff4d6d] font-bold text-[10px]">
          🚫 Trap
        </button>
      </div>
    `;
    document.getElementById('eq-for-close').onclick = () => { state.lockedTime = null; card.classList.add('hidden'); };
    document.getElementById('eq-for-save-win').onclick = () => saveCandleAutopsy(time, 'WIN');
    document.getElementById('eq-for-save-loss').onclick = () => saveCandleAutopsy(time, 'LOSS');
  }

  /* -----------------------------------------------------------------------
   * 4. DESCOBRIDOR DO MELHOR TIMEFRAME + ESTRATÉGIA POR MOEDA (1M A 4H)
   * ----------------------------------------------------------------------- */
  async function openBestTfScannerModal() {
    const eng = root.EncryptosBacktestEngine;
    if (!eng) return toast('Motor backtest-engine.js indisponível.', 'err');
    const sym = (document.getElementById('sym-input')?.value || 'BTCUSDT').trim().toUpperCase();

    let modal = document.getElementById('eq-best-tf-modal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'eq-best-tf-modal';
      modal.className = 'fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-3 font-mono';
      document.body.appendChild(modal);
    }
    modal.classList.remove('hidden');
    modal.innerHTML = `<div class="w-full max-w-xl bg-[#11161d] border border-[#00d992]/50 rounded-2xl p-4 text-xs text-[#edf2f7]">⏳ Testando <strong>${sym}</strong> em <strong>1m × 5m × 15m × 1H × 4H</strong> (buscando estratégias com ondas longas e OOS 30% positivo)...</div>`;

    const tfs = ['1m', '5m', '15m', '1h', '4h'];
    const pMap = { '1m': '5m', '5m': '5m', '15m': '15m', '1h': '1h', '4h': '4h' };
    const fJson = async (u) => { try { const r = await fetch(u); return r.ok ? await r.json() : null; } catch (_) { return null; } };
    const mapK = (k) => ({ time: Math.floor(k[0] / 1000), open: +k[1], high: +k[2], low: +k[3], close: +k[4], volume: +k[7] || (+k[5] * +k[4]), trades: +k[8] || 0, takerBuyVol: +k[10] || (+k[7] * 0.5) });

    const rows = (await Promise.all(tfs.map(async (tf) => {
      const [kl, btc, oi, lsr] = await Promise.all([
        fJson(`https://fapi.binance.com/fapi/v1/klines?symbol=${sym}&interval=${tf}&limit=500`),
        sym === 'BTCUSDT' ? Promise.resolve(null) : fJson(`https://fapi.binance.com/fapi/v1/klines?symbol=BTCUSDT&interval=${tf}&limit=500`),
        fJson(`https://fapi.binance.com/futures/data/openInterestHist?symbol=${sym}&period=${pMap[tf]}&limit=200`),
        fJson(`https://fapi.binance.com/futures/data/globalLongShortAccountRatio?symbol=${sym}&period=${pMap[tf]}&limit=200`)
      ]);
      if (!Array.isArray(kl) || kl.length < 45) return null;
      const candles = kl.map(mapK);
      const opt = eng.runFullOptimization({
        symbol: sym, tf, mode: 'IGNITION_LONG', candles,
        btcCandles: sym === 'BTCUSDT' ? candles : (Array.isArray(btc) ? btc.map(mapK) : []),
        oiPoints: Array.isArray(oi) ? oi.map((x) => ({ time: Math.floor(x.timestamp / 1000), value: parseFloat(x.sumOpenInterestValue || x.sumOpenInterest) })) : [],
        lsrPoints: Array.isArray(lsr) ? lsr.map((x) => ({ time: Math.floor(x.timestamp / 1000), value: parseFloat(x.longShortRatio) })) : []
      });
      if (!opt?.ok || !opt.best) return null;
      const st = opt.best.stats;
      const atrPct = opt.features.slice(-80).reduce((s, x) => s + ((x.atr / x.close) * 100), 0) / 80;
      const feePen = (tf === '1m' && atrPct < 0.40) ? -35 : 0;
      const waveBonus = Math.min(25, (st.maxWavePct || 0) * 0.65);
      const score = Number((st.oosNetPct * 2.1 + st.netReturnPct * 0.8 + st.expectancyPct * 12 + waveBonus - st.maxDrawdownPct * 1.3 + feePen).toFixed(1));
      return { tf, strat: opt.best.strategy.name, stopLbl: opt.best.strategy.stopLabel, st, atrPct, score };
    }))).filter(Boolean).sort((a, b) => b.score - a.score);

    const best = rows[0];
    modal.innerHTML = `
      <div class="w-full max-w-xl bg-[#11161d] border border-[#00d992]/60 rounded-2xl p-4 space-y-3 shadow-2xl text-xs">
        <div class="flex items-center justify-between border-b border-[#202938] pb-2">
          <div>
            <strong class="text-[#00d992] text-sm">🏆 Melhor Timeframe &amp; Estratégia — ${sym}</strong>
            <div class="text-[10px] text-[#7c8b9e]">Ranqueado por Teste Cego (30% OOS) + Maior Onda Surfada pós-taxas (0,15%)</div>
          </div>
          <button type="button" id="eq-tf-close" class="px-2.5 py-1 rounded-lg bg-[#171e28] text-white">✕</button>
        </div>
        <div class="space-y-2 max-h-[60vh] overflow-y-auto clean-scroll">
          ${rows.map((r, i) => `
            <div class="bg-[#090c10] border ${i === 0 ? 'border-[#00d992]' : 'border-[#202938]'} rounded-xl p-2.5 flex flex-wrap items-center justify-between gap-2">
              <div class="min-w-0 flex-1">
                <div class="flex items-center gap-2">
                  <span class="px-2 py-0.5 rounded font-extrabold text-[10px] ${i === 0 ? 'bg-[#00d992] text-[#090c10]' : 'bg-[#171e28] text-[#38bdf8]'}">${i === 0 ? '🏆 CAMPEÃO ' : ''}${r.tf.toUpperCase()}</span>
                  <strong class="text-white truncate">${r.strat}</strong>
                </div>
                <div class="text-[10.5px] text-[#7c8b9e] mt-1">
                  Win: <strong class="text-white">${r.st.winRate}%</strong> (${r.st.wins}W/${r.st.losses}L) · Líq: <strong class="${r.st.netReturnPct >= 0 ? 'text-[#00d992]' : 'text-[#ff4d6d]'}">${r.st.netReturnPct >= 0 ? '+' : ''}${r.st.netReturnPct}%</strong> · OOS 30%: <strong class="text-[#38bdf8]">${r.st.oosNetPct >= 0 ? '+' : ''}${r.st.oosNetPct}%</strong> · Maior Onda: <strong class="text-[#f5b700]">+${r.st.maxWavePct}%</strong>
                </div>
              </div>
              <button type="button" data-apply-tf="${r.tf}" class="px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#00d992] to-[#38bdf8] text-[#090c10] font-extrabold text-[10.5px] shrink-0">
                ⚡ Abrir ${r.tf.toUpperCase()} + IA
              </button>
            </div>
          `).join('')}
        </div>
      </div>
    `;
    document.getElementById('eq-tf-close').onclick = () => modal.classList.add('hidden');
    modal.querySelectorAll('[data-apply-tf]').forEach((btn) => {
      btn.onclick = () => {
        const targetTf = btn.getAttribute('data-apply-tf');
        modal.classList.add('hidden');
        document.querySelector(`#tf-bar button[data-tf="${targetTf}"]`)?.click();
        setTimeout(() => document.getElementById('btn-run-ai')?.click(), 1300);
      };
    });
    if (best) toast(`🏆 Melhor TF para ${sym}: ${best.tf.toUpperCase()} (Maior onda +${best.st.maxWavePct}%)`);
  }

  /* -----------------------------------------------------------------------
   * 5. PAINEL ML FORENSE ACOPLADO AO "🤖 LER COM IA" E HOOK DO GRÁFICO
   * ----------------------------------------------------------------------- */
  function renderAiSidebarForensicBox() {
    const aiPanel = document.getElementById('side-panel-ai');
    if (!aiPanel || !state.candles.length) return;
    const lastT = state.candles[state.candles.length - 1]?.time;
    const lastItem = state.forensicByTime.get(lastT);
    if (!lastItem) return;

    let box = document.getElementById('eq-ai-forensic-summary');
    if (!box) {
      box = document.createElement('div');
      box.id = 'eq-ai-forensic-summary';
      box.className = 'bg-[#090c10] border border-[#f5b700]/45 rounded-xl p-2.5 space-y-2 text-[10.5px] mb-2';
      aiPanel.prepend(box);
    }
    const { ml } = lastItem;
    const megaCnt = state.bank.samples.filter((s) => s.type === 'MEGA_40_50').length;
    box.innerHTML = `
      <div class="flex items-center justify-between">
        <strong class="text-[#f5b700]">🧬 Radar ML 40–50% (${state.bank.samples.length} velas · ${megaCnt} Mega)</strong>
        <span class="px-1.5 py-0.5 rounded font-extrabold ${ml.prob >= 72 ? 'bg-[#00d992]/20 text-[#00d992]' : 'bg-[#171e28] text-[#38bdf8]'}">${ml.prob}% Match</span>
      </div>
      <div class="grid grid-cols-1 gap-0.5 text-[10px]">
        ${ml.checks.map((c) => `<div class="${c.ok ? 'text-[#00d992]' : 'text-[#7c8b9e]'}">${c.ok ? '✓' : '○'} ${c.lbl}</div>`).join('')}
      </div>
      <div class="flex gap-1.5 pt-1">
        <button type="button" id="eq-btn-harvest-chart" class="flex-1 py-1.5 rounded-lg bg-[#f5b700]/20 border border-[#f5b700]/40 text-[#f5b700] font-bold text-[10px]">⚡ Auto-Colher Gains do Gráfico</button>
        <button type="button" id="eq-btn-best-tf-side" class="py-1.5 px-2 rounded-lg bg-[#38bdf8]/20 border border-[#38bdf8]/40 text-[#38bdf8] font-bold text-[10px]">🏆 Melhor TF</button>
      </div>
    `;
    document.getElementById('eq-btn-harvest-chart').onclick = autoHarvestChartWinners;
    document.getElementById('eq-btn-best-tf-side').onclick = openBestTfScannerModal;
  }

  function attachChartInstance(chart) {
    if (!chart || state.chart === chart) return;
    state.chart = chart;

    const origAddCandle = chart.addCandlestickSeries.bind(chart);
    chart.addCandlestickSeries = function (opts) {
      const series = origAddCandle(opts);
      state.series = series;

      const origSetData = series.setData.bind(series);
      series.setData = function (data) {
        const res = origSetData(data);
        if (Array.isArray(data) && data.length > 30) {
          state.candles = data;
          state.lockedTime = null;
          setTimeout(() => recomputeForensics(data), 60);
        }
        return res;
      };

      const origSetMarkers = series.setMarkers.bind(series);
      series.setMarkers = function (markers) {
        state.markersByTime.clear();
        const list = Array.isArray(markers) ? [...markers] : [];
        for (const m of list) {
          if (m && m.time && m.text) {
            const prev = state.markersByTime.get(m.time);
            state.markersByTime.set(m.time, prev ? `${prev} | ${m.text}` : m.text);
          }
        }
        // Destaca no gráfico origens históricas de Mega-Ondas (+20% a +50%+) com diamante dourado
        state.forensicByTime.forEach((it, t) => {
          if (it.isMegaOrigin && !state.markersByTime.has(t)) {
            list.push({ time: t, position: 'belowBar', color: '#f5b700', shape: 'circle', text: `💎+${it.mfePct.toFixed(0)}%` });
          }
        });
        list.sort((a, b) => a.time - b.time);
        setTimeout(renderAiSidebarForensicBox, 80);
        return origSetMarkers(list);
      };
      return series;
    };

    chart.subscribeCrosshairMove((param) => {
      if (state.lockedTime !== null || state.mode === 'OFF') return;
      if (!param || !param.time) {
        if (!state.cardHovered && !state.hideTimer) {
          state.hideTimer = setTimeout(() => {
            if (!state.cardHovered && state.lockedTime === null) document.getElementById('eq-forensic-card')?.classList.add('hidden');
          }, 1600);
        }
        return;
      }
      renderForensicCard(param.time, false);
    });

    chart.subscribeClick((param) => {
      if (!param || !param.time || state.mode === 'OFF') return;
      state.lockedTime = param.time;
      renderForensicCard(param.time, true);
    });
  }

  function hookLightweightChartsGlobal() {
    const wrapLib = (lib) => {
      if (!lib || typeof lib.createChart !== 'function' || lib.__eqForensicWrapped) return lib;
      lib.__eqForensicWrapped = true;
      const origCreate = lib.createChart.bind(lib);
      lib.createChart = function (container, opts) {
        const c = origCreate(container, opts);
        if (container && container.id === 'tv-chart-mount') attachChartInstance(c);
        return c;
      };
      return lib;
    };

    if (root.LightweightCharts) {
      wrapLib(root.LightweightCharts);
    } else {
      let _lw = undefined;
      try {
        Object.defineProperty(root, 'LightweightCharts', {
          configurable: true,
          get: () => _lw,
          set: (v) => { _lw = wrapLib(v); }
        });
      } catch (_) {}
    }
  }

  function mountUiControls() {
    hookBacktestEngine();
    pullBankFromCloud();

    const aiBtn = document.getElementById('btn-run-ai');
    if (aiBtn && aiBtn.parentElement && !document.getElementById('btn-best-tf-finder')) {
      const btn = document.createElement('button');
      btn.id = 'btn-best-tf-finder';
      btn.type = 'button';
      btn.className = 'px-2.5 py-1.5 rounded-xl bg-[#f5b700]/20 hover:bg-[#f5b700]/30 border border-[#f5b700]/50 text-[#f5b700] font-mono text-[11px] font-extrabold transition';
      btn.textContent = '🏆 Melhor TF';
      btn.onclick = openBestTfScannerModal;
      aiBtn.parentElement.insertBefore(btn, aiBtn);
      aiBtn.addEventListener('click', () => {
        synthesizeDnaToVault();
        setTimeout(renderAiSidebarForensicBox, 250);
      });
    }

    const mountEl = document.getElementById('tv-chart-mount')?.parentElement;
    if (mountEl && !document.getElementById('eq-forensic-card')) {
      const pill = document.createElement('button');
      pill.id = 'eq-forensic-mode-pill';
      pill.type = 'button';
      pill.className = 'absolute top-2.5 right-20 z-20 px-2.5 py-1 rounded-xl bg-[#11161d]/90 border border-[#00d992]/45 font-mono text-[10px] font-bold text-[#00d992] shadow';
      pill.textContent = '🔬 Forense: Sinais & +20%';
      pill.onclick = () => {
        state.mode = state.mode === 'SIGNALS' ? 'ALL' : state.mode === 'ALL' ? 'OFF' : 'SIGNALS';
        state.lockedTime = null;
        pill.textContent = state.mode === 'SIGNALS' ? '🔬 Forense: Sinais & +20%' : state.mode === 'ALL' ? '🔬 Forense: Qualquer Vela' : '🔬 Forense: OFF';
        if (state.mode === 'OFF') document.getElementById('eq-forensic-card')?.classList.add('hidden');
      };
      mountEl.appendChild(pill);

      const card = document.createElement('div');
      card.id = 'eq-forensic-card';
      card.className = 'hidden absolute top-11 right-16 z-30 w-[295px] max-w-[90vw] bg-[#11161d]/95 backdrop-blur-md border border-[#38bdf8]/60 rounded-2xl p-3 space-y-2 font-mono shadow-2xl';
      card.onmouseenter = () => { state.cardHovered = true; };
      card.onmouseleave = () => { state.cardHovered = false; };
      mountEl.appendChild(card);
    }
  }

  hookLightweightChartsGlobal();
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountUiControls);
    else mountUiControls();
  }

  root.EncryptosCandleForensics = { VERSION: '1.0.0', openBestTfScannerModal, autoHarvestChartWinners, scoreForensicMl };
})(typeof globalThis !== 'undefined' ? globalThis : window);