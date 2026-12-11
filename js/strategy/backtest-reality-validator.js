/**
 * VALIDADOR QUANT TOP 0.1% (PROVA REAL DE BACKTEST) — js/strategy/backtest-reality-validator.js (v1.0)
 * Zero Build Step | Não Destrutivo | Safari iOS & PC | Funciona em chart.html e backtest.html
 *
 * Executa 5 Testes de Tortura Institucional sobre os trades do Backtest:
 * 1. Significância Estatística (t-Statistic & penalidade anti-sorte para múltiplos setups testados)
 * 2. Tortura de Fricção Real 2x (0,15% -> 0,30% de taxas + slippage de cascata no Stop)
 * 3. Dependência de Outliers (Remove os Top 2 maiores pumps para testar robustez da base)
 * 4. Simulação de Monte Carlo (1.000 cenários embaralhados -> Drawdown 95% e Risco de Ruína)
 * 5. Auditoria de Dados Reais vs Sintéticos (% de sinais que tinham OI e LSR históricos reais)
 */
(function (root) {
  'use strict';

  const state = {
    hooked: false,
    lastSingleRun: null,
    batchRunsBySym: new Map(),
    lastBatchResetTs: 0
  };

  function fmtSigned(v, dec = 2, suf = '') {
    if (!Number.isFinite(v)) return '--';
    return `${v > 0 ? '+' : ''}${v.toFixed(dec)}${suf}`;
  }

  function hookEnginePassively() {
    const eng = root.EncryptosBacktestEngine;
    if (!eng || eng.__quantValidatorHooked) return Boolean(eng?.__quantValidatorHooked);
    eng.__quantValidatorHooked = true;

    const origRun = eng.runFullOptimization.bind(eng);
    eng.runFullOptimization = function (ctx = {}) {
      const res = origRun(ctx);
      try {
        if (res && res.ok && res.best) {
          const isLockedSetup = Boolean(
            ctx.forceStrategyId ||
            ctx.forcePanelMaster ||
            (typeof document !== 'undefined' && document.getElementById('sel-rule-lock') && document.getElementById('sel-rule-lock').value !== 'AUTO')
          );
          const snap = {
            ts: Date.now(),
            symbol: res.symbol,
            tf: res.tf,
            trialsTested: isLockedSetup ? 1 : Math.max(1, (res.strategies || []).length),
            isLockedSetup,
            bestName: res.best.strategy?.name || 'Estratégia',
            signals: (res.best.signals || []).filter((s) => s && s.outcome !== 'OPEN'),
            totalBars: (res.features || []).length
          };
          state.lastSingleRun = snap;

          const isBatchPage = typeof window !== 'undefined' && /backtest\.html/i.test(window.location.pathname || '');
          if (isBatchPage) {
            if (Date.now() - state.lastBatchResetTs > 90000 && state.batchRunsBySym.has(res.symbol)) {
              state.batchRunsBySym.clear();
            }
            state.lastBatchResetTs = Date.now();
            state.batchRunsBySym.set(res.symbol, snap);
          }
          updateValidatorButtonBadge();
        }
      } catch (_) {}
      return res;
    };

    state.hooked = true;
    return true;
  }

  function runFiveInstitutionalTests() {
    const isBatchPage = typeof window !== 'undefined' && /backtest\.html/i.test(window.location.pathname || '');
    const runs = (isBatchPage && state.batchRunsBySym.size > 1)
      ? Array.from(state.batchRunsBySym.values())
      : (state.lastSingleRun ? [state.lastSingleRun] : []);

    if (!runs.length) {
      return { ok: false, reason: 'Rode primeiro o Backtest (ou "🤖 Ler com IA") para auditar os trades.' };
    }

    const allSignals = [];
    let maxTrials = 1;
    let lockedEverywhere = true;
    for (const r of runs) {
      if (!r.isLockedSetup) lockedEverywhere = false;
      if (r.trialsTested > maxTrials) maxTrials = r.trialsTested;
      for (const s of r.signals) {
        allSignals.push({ ...s, symbol: r.symbol, tf: r.tf });
      }
    }

    const n = allSignals.length;
    if (n < 3) {
      return { ok: false, reason: `Apenas ${n} trade(s) fechado(s) na janela. Aumente o número de moedas no Lote.` };
    }

    const returns = allSignals.map((s) => Number(s.resultPct) || 0);
    const oosSignals = allSignals.filter((s) => s.inOutSample === 'OOS');
    const oosReturns = oosSignals.map((s) => Number(s.resultPct) || 0);

    // 1. Estatística t & Limiar Anti-Overfitting (Deflated Threshold p/ Múltiplas Estratégias)
    const sumNet = returns.reduce((a, b) => a + b, 0);
    const mean = sumNet / n;
    const variance = n > 1 ? returns.reduce((acc, r) => acc + Math.pow(r - mean, 2), 0) / (n - 1) : 1;
    const std = Math.max(1e-6, Math.sqrt(variance));
    const tStat = Number((mean / (std / Math.sqrt(n))).toFixed(2));
    const requiredT = lockedEverywhere ? 1.96 : Number(Math.max(2.0, Math.sqrt(2 * Math.log(Math.max(2, maxTrials)))).toFixed(2));
    const oosSum = Number(oosReturns.reduce((a, b) => a + b, 0).toFixed(2));

    // 2. Tortura de Fricção Dobrada (0,15% -> 0,30% roundtrip p/ simular slippage real em cascata)
    const extraFrictionPct = 0.15;
    const stressedReturns = returns.map((r) => r - extraFrictionPct);
    const stressedNetSum = Number(stressedReturns.reduce((a, b) => a + b, 0).toFixed(2));
    const stressedOosSum = Number(oosReturns.map((r) => r - extraFrictionPct).reduce((a, b) => a + b, 0).toFixed(2));
    const survives2xFees = stressedNetSum > 0 && (oosSignals.length < 3 || stressedOosSum >= -1.0);

    // 3. Dependência de Outliers (Remove os Top 2 maiores trades vencedores)
    const sortedDesc = [...returns].sort((a, b) => b - a);
    const withoutTop2 = sortedDesc.slice(Math.min(2, Math.floor(n * 0.25)));
    const netWithoutTop2 = Number(withoutTop2.reduce((a, b) => a + b, 0).toFixed(2));
    const outlierResilient = netWithoutTop2 >= -Math.max(2.5, Math.abs(sumNet) * 0.20);

    // 4. Monte Carlo Bootstrap (1.000 cenários embaralhados com reposição)
    const MC_RUNS = 1000;
    const mcDrawdowns = new Array(MC_RUNS);
    let mcProfitableRuns = 0;
    for (let m = 0; m < MC_RUNS; m++) {
      let eq = 0, peak = 0, maxDd = 0;
      for (let k = 0; k < n; k++) {
        const pick = returns[Math.floor(Math.random() * n)];
        eq += pick;
        if (eq > peak) peak = eq;
        const dd = peak - eq;
        if (dd > maxDd) maxDd = dd;
      }
      mcDrawdowns[m] = maxDd;
      if (eq > 0) mcProfitableRuns++;
    }
    mcDrawdowns.sort((a, b) => a - b);
    const mcDd95Pct = Number((mcDrawdowns[Math.floor(MC_RUNS * 0.95)] || 0).toFixed(2));
    const mcWinProbPct = Math.round((mcProfitableRuns / MC_RUNS) * 100);

    // 5. Cobertura Real de Derivativos (OI & LSR reais vs fallback sintético nas velas antigas)
    const realOiSignals = allSignals.filter((s) => Number.isFinite(s.featureSnap?.oiNow) && s.featureSnap.oiNow > 0).length;
    const realLsrSignals = allSignals.filter((s) => Number.isFinite(s.featureSnap?.lsrNow) && s.featureSnap.lsrNow > 0).length;
    const realDerivCoveragePct = Math.round((Math.min(realOiSignals, realLsrSignals) / n) * 100);

    // Veredito Final Honesto Top 0.1%
    let verdict = 'REJECTED';
    let verdictTitle = '🔴 REPROVADO — ILUSÃO ESTATÍSTICA OU COMIDO POR TAXAS';
    let verdictColor = '#ff4d6d';
    let nextStep = 'Não opere este setup com dinheiro real. Trave 1 setup fixo (ex: Mestre v3.5 ou Ciclo Wyckoff 50%) em 300 velas de 15m no Lote de 20–35 moedas.';

    if (survives2xFees && tStat >= requiredT && n >= 25 && oosSignals.length >= 8 && oosSum > 0 && outlierResilient) {
      verdict = 'APPROVED';
      verdictTitle = '🟢 APROVADO QUANT — VANTAGEM REAL COMPROVADA P/ PAPER & MICRO-LIVE';
      verdictColor = '#00d992';
      nextStep = 'Edge estatístico real! Próximo passo: rodar 50 sinais ao vivo no Paper Bot / Supabase e iniciar Micro-Live na Binance com risco reduzido de 0,10% por trade.';
    } else if (survives2xFees && sumNet > 0 && (n < 25 || !lockedEverywhere)) {
      verdict = 'NEEDS_SAMPLE';
      verdictTitle = '🟡 PROMISSOR, MAS AMOSTRA CURTA / RISCO DE OVERFITTING';
      verdictColor = '#f5b700';
      nextStep = !lockedEverywhere
        ? `Você testou ${maxTrials} combinações no modo Auto (alta chance de sorte). Vá em backtest.html, TRAVE este setup específico no seletor "Gatilho" e rode em 20 a 35 moedas (300 velas)!`
        : `Faltam trades para certeza científica (${n}/25 mín). Rode este mesmo setup travado em uma cesta de 25 a 35 moedas no backtest.html!`;
    }

    return {
      ok: true,
      coinsCount: runs.length,
      lockedEverywhere,
      maxTrials,
      totalTrades: n,
      oosTrades: oosSignals.length,
      sumNet: Number(sumNet.toFixed(2)),
      oosSum,
      meanTradePct: Number(mean.toFixed(2)),
      tStat,
      requiredT,
      stressedNetSum,
      stressedOosSum,
      survives2xFees,
      netWithoutTop2,
      outlierResilient,
      mcDd95Pct,
      mcWinProbPct,
      realDerivCoveragePct,
      verdict,
      verdictTitle,
      verdictColor,
      nextStep
    };
  }

  function openQuantAuditModal() {
    if (typeof document === 'undefined') return;
    let m = document.getElementById('eq-quant-proof-modal');
    if (!m) {
      m = document.createElement('div');
      m.id = 'eq-quant-proof-modal';
      m.style.cssText = 'position:fixed;inset:0;z-index:2147483646;background:rgba(0,0,0,.86);backdrop-filter:blur(6px);display:flex;align-items:center;justify-content:center;padding:12px;font-family:"JetBrains Mono",monospace;';
      m.onclick = (e) => { if (e.target === m) m.style.display = 'none'; };
      document.body.appendChild(m);
    }

    const r = runFiveInstitutionalTests();
    if (!r.ok) {
      m.innerHTML = `
        <div style="width:100%;max-width:440px;background:#11161d;border:1px solid #f5b700;border-radius:16px;padding:16px;color:#edf2f7;font-size:12px;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
            <strong style="color:#f5b700;">🔬 Prova Real Quant (Top 0,1%)</strong>
            <button id="eq-qp-close" type="button" style="background:#171e28;color:#fff;border:0;border-radius:8px;padding:4px 9px;">✕</button>
          </div>
          <p style="color:#7c8b9e;line-height:1.5;">${r.reason}</p>
        </div>`;
      m.style.display = 'flex';
      document.getElementById('eq-qp-close').onclick = () => { m.style.display = 'none'; };
      return;
    }

    const rowHtml = (ok, title, val, sub) => `
      <div style="background:#090c10;border:1px solid ${ok ? 'rgba(0,217,146,.38)' : 'rgba(255,77,109,.4)'};border-radius:11px;padding:9px 11px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <span style="color:#edf2f7;font-weight:700;font-size:11px;">${ok ? '✅' : '⚠️'} ${title}</span>
          <strong style="color:${ok ? '#00d992' : '#ff4d6d'};font-size:11.5px;">${val}</strong>
        </div>
        <div style="color:#7c8b9e;font-size:10px;margin-top:3px;">${sub}</div>
      </div>`;

    m.innerHTML = `
      <div style="width:100%;max-width:560px;max-height:90dvh;overflow-y:auto;background:#11161d;border:1px solid ${r.verdictColor};border-radius:18px;padding:15px;color:#edf2f7;font-size:11.5px;">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;border-bottom:1px solid #202938;padding-bottom:10px;margin-bottom:10px;">
          <div>
            <div style="color:${r.verdictColor};font-weight:800;font-size:12px;">${r.verdictTitle}</div>
            <div style="color:#7c8b9e;font-size:10px;margin-top:3px;">
              Auditados: <strong style="color:#fff;">${r.totalTrades} trades</strong> (${r.oosTrades} no Teste Cego OOS) em <strong style="color:#38bdf8;">${r.coinsCount} moeda(s)</strong> · Modo: <strong>${r.lockedEverywhere ? 'Setup Travado (Rigor Máx)' : `Auto (${r.maxTrials} setups testados)`}</strong>
            </div>
          </div>
          <button id="eq-qp-close" type="button" style="background:#171e28;color:#fff;border:0;border-radius:8px;padding:5px 10px;font-weight:800;">✕</button>
        </div>

        <div style="display:flex;flex-direction:column;gap:7px;">
          ${rowHtml(
            r.tStat >= r.requiredT && r.totalTrades >= 25,
            '1. Prova Anti-Sorte (t-Statistic & Amostra)',
            `t = ${r.tStat} (mín ${r.requiredT})`,
            `Média/trade: ${fmtSigned(r.meanTradePct, 2, '%')} · Amostra: ${r.totalTrades} trades (ideal >= 25 c/ setup travado) · OOS 30%: ${fmtSigned(r.oosSum, 1, '%')}`
          )}
          ${rowHtml(
            r.survives2xFees,
            '2. Tortura de Taxas + Slippage Dobrado (0,30%)',
            `${fmtSigned(r.sumNet, 1, '%')} ➔ ${fmtSigned(r.stressedNetSum, 1, '%')}`,
            `Simula STOP_MARKET derrapando em cascata + Funding (0,30% por operação). OOS c/ 0,30%: ${fmtSigned(r.stressedOosSum, 1, '%')}`
          )}
          ${rowHtml(
            r.outlierResilient,
            '3. Resiliência Sem os Top 2 "Pumps Sortudos"',
            fmtSigned(r.netWithoutTop2, 1, '%'),
            'Remove as 2 maiores porradas para provar que a base não sangra esperando uma única loteria.'
          )}
          ${rowHtml(
            r.mcWinProbPct >= 80,
            '4. Monte Carlo (1.000 Cenários Embaralhados)',
            `${r.mcWinProbPct}% Lucro · DD95 -${r.mcDd95Pct}%`,
            `Em 95% dos piores cenários possíveis de sequência de stops, o rebaixamento máximo fica até -${r.mcDd95Pct}%.`
          )}
          ${rowHtml(
            r.realDerivCoveragePct >= 65,
            '5. Fidelidade de Dados Reais (OI & LSR Binance)',
            `${r.realDerivCoveragePct}% Reais`,
            r.realDerivCoveragePct < 65
              ? 'DICA: Em 500 velas de 15m, as primeiras 300 não têm OI/LSR histórico na Binance! Mude "Histórico" p/ 300 velas.'
              : 'Maioria dos sinais ocorreu sobre histórico real de Open Interest e LSR da Binance (sem fallback sintético).'
          )}
        </div>

        <div style="margin-top:10px;background:#0b1726;border:1px solid rgba(56,189,248,.45);border-radius:12px;padding:10px;font-size:10.5px;line-height:1.5;color:#e2e8f0;">
          <strong style="color:#38bdf8;">🧭 PRÓXIMO PASSO DO ENGENHEIRO QUANT:</strong><br/>
          ${r.nextStep}
        </div>
      </div>`;
    m.style.display = 'flex';
    document.getElementById('eq-qp-close').onclick = () => { m.style.display = 'none'; };
  }

  function updateValidatorButtonBadge() {
    if (typeof document === 'undefined') return;
    let btn = document.getElementById('btn-quant-reality-check');
    if (!btn) {
      const anchor =
        document.getElementById('btn-start-batch') ||
        document.getElementById('btn-run-ai');
      if (!anchor || !anchor.parentElement) return;
      btn = document.createElement('button');
      btn.id = 'btn-quant-reality-check';
      btn.type = 'button';
      btn.title = 'Executar os 5 Testes Institucionais Anti-Ilusão sobre o Backtest';
      btn.className = 'px-3 py-1.5 rounded-xl bg-[#f5b700]/15 hover:bg-[#f5b700]/25 border border-[#f5b700]/50 font-mono text-[11px] font-extrabold text-[#fde047] transition shrink-0';
      btn.onclick = openQuantAuditModal;
      anchor.insertAdjacentElement('afterend', btn);
    }
    const isBatch = /backtest\.html/i.test(window.location?.pathname || '') && state.batchRunsBySym.size > 1;
    const cnt = isBatch
      ? Array.from(state.batchRunsBySym.values()).reduce((s, x) => s + x.signals.length, 0)
      : (state.lastSingleRun?.signals?.length || 0);
    btn.textContent = cnt > 0 ? `🔬 Prova Real (${cnt}t)` : '🔬 Prova Real Quant';
  }

  function boot() {
    hookEnginePassively();
    updateValidatorButtonBadge();
    setInterval(() => {
      if (!state.hooked) hookEnginePassively();
      if (!document.getElementById('btn-quant-reality-check')) updateValidatorButtonBadge();
    }, 1500);
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  } else {
    hookEnginePassively();
  }

  root.EncryptosRealityValidator = {
    VERSION: '1.0.0',
    runFiveInstitutionalTests,
    openQuantAuditModal
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
