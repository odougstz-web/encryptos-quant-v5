(function (root) {
  'use strict';
  function flowLabel(watch) {
    if (!watch) return '';
    const reasons = {
      FETCHING_USD_M:'Consultando agressão real USD-M',
      MISSING_OBSERVED_FLOW:'A fonte não trouxe agressão USD-M observada',
      MISSING_CLOSED_BARS:'Janela de candles USD-M ainda incompleta',
      INVALID_CANDLE:'Janela USD-M com candle inválido',
      NO_COMPATIBLE_SERIES:'Sem série perpétua compatível com 15m',
      UPSTREAM_HTTP:'Fonte USD-M não respondeu com candles',
      UPSTREAM_INVALID:'Fonte USD-M retornou dados inválidos',
      UPSTREAM_INCOMPLETE:'Fonte USD-M retornou janela incompleta',
      UPSTREAM_UNAVAILABLE:'Fonte USD-M indisponível no momento'
    };
    if (watch.state === 'NO_DATA') return reasons[watch.dataReason] || watch.label;
    const source = watch.source === 'DIRECT_USD_M_15M' ? ' · Binance USD-M 15m'
      : watch.source === 'REUSED_USD_M' ? ' · USD-M ' + (watch.contextTf || '') : '';
    return watch.label + source;
  }

  function mount(host, context, select) {
    host.innerHTML = `
      <header><b>SUPER PAINEL</b><a href="./index.html">Radar ↗</a></header>
      <div class="jh-main">
        <div class="jh-dial">
          <svg viewBox="-80 -80 160 160" fill="none" stroke="currentColor" aria-hidden="true">
            <circle r="74" stroke-opacity=".38" stroke-dasharray="24 3 3 3 3 3"/>
            <circle r="68" stroke-width="6" pathLength="120" stroke-dasharray=".28 .72" opacity=".64"/>
            <circle r="64" stroke-width="9" pathLength="12" stroke-dasharray=".04 .96"/>
            <path d="M-80 0h16M64 0h16M0-80v16M0 64v16" stroke-width="2"/>
            <g transform="rotate(130)">
              <circle r="55" pathLength="360" stroke="#163749" stroke-width="5" stroke-dasharray="280 80"/>
              <circle class="jh-arc" r="55" pathLength="360" stroke-width="5"/>
            </g>
            <circle r="47" stroke-dasharray="52 8 4 10" opacity=".5"/>
            <path d="M-26 59h52m-20-3 4 6 4-6" stroke-opacity=".75"/>
          </svg>
          <strong></strong><small></small>
        </div>
        <div class="jh-info">
          <h2></h2><div class="jh-engine"></div>
          <div class="jh-bars"></div><div class="jh-local"></div>
          <div class="jh-cloud"></div><div class="jh-phase"></div><div class="jh-watch"></div><div class="jh-structure"></div>
        </div>
      </div>
      <div class="jh-picks" aria-label="Top 5 do Super Painel"></div>`;
    const find = selector => host.querySelector(selector);
    const picks = find('.jh-picks');
    const bars = ['E1','E2','E3'].map(name => {
      const bar = document.createElement('span');
      find('.jh-bars').append(bar);
      return {bar,name};
    });
    let previous;
    const watchList=root.CarbonX?.watch(select);
    function update() {
      const {symbol,tf,demo,radar,eassetsRanges} = context();
      const rows = demo ? [] : root.SuperSnapshot.read();
      const match = r => r?.symbol === symbol && r.tf === tf;
      const local = rows.find(match);
      const age = Date.now() - radar?.ts;
      const scanned = Array.isArray(radar?.scannedQueue) ? radar.scannedQueue : [];
      const fresh = !demo && age >= 0 && age <= 120000 &&
        (Array.isArray(radar?.scannedQueue) || radar?.scanCoverage?.schemaVersion === 1);
      watchList?.({rows,scanned:fresh?scanned:[],radar:fresh?radar:null,coins:!demo?context().coins:null,current:symbol,tf});
      const remote = fresh && scanned.find(match);
      const value = local?.score ?? remote?.score;
      const score = Number.isFinite(value) && value >= 0 && value <= 100 ? value : null;
      const verdict = demo ? 'Simulação' : !symbol ? 'Selecione uma moeda no ranking' :
        fresh && !remote && scanned.some(row => row.symbol === symbol) ? 'Cloud · sem análise neste período' :
        root.EncryptosEngineControl.workerVerdict(remote ? {...radar, scannedQueue:[remote]} : fresh ? radar : null, symbol);
      const evidence = remote?.phaseEvidence;
      const shadow = remote?.phaseShadow;
      const ledger = radar?.paperLedger;
      const ledgerAge = Date.now() - Number(ledger?.publishedAt);
      const protectedPosition = fresh && ledger?.ready && ledger?.migrationsReady &&
        ledgerAge >= 0 && ledgerAge <= 120000 && Array.isArray(ledger.summary?.open) &&
        ledger.summary.open.find(p=>p.symbol===symbol && p.side===remote?.side && p.breakEvenProtected===true);
      const phaseText = evidence ? [
        'Fase fechada ' + evidence.side + ': ' + (evidence.status==='UNAVAILABLE'?'sem janela confiável':evidence.phase),
        evidence.status==='PARTIAL' ? 'dados parciais' : '',
        shadow ? 'teste ' + (shadow.result==='PASS'?'passaria':shadow.result==='INSUFFICIENT_DATA'?'sem dados suficientes':'aguardaria') + ' · sem alterar o veto' : ''
      ].filter(Boolean).join(' · ') : '';
      const protection = protectedPosition ? 'Ledger Paper · stop 0x0 registrado' : '';
      const struct=remote?.structureAudit;
      const eassetsText = !demo && symbol ? root.EncryptosE123Decision?.describeEassetsRange?.(eassetsRanges,tf) : '';
      const signature = JSON.stringify([symbol,tf,rows,verdict,score,remote?.strategyKey,remote?.phase,remote?.liquidityWatch,phaseText,protection,struct,eassetsText]);
      if (previous === signature) return;
      previous = signature;
      find('h2').textContent = symbol ? symbol.replace(/USDT$/, '') + ' / ' + tf : 'Radar';
      find('strong').textContent = score == null ? '—' : Math.round(score);
      find('small').textContent = score == null ? 'SCORE' : local?.score != null ? 'LOCAL' : 'CLOUD';
      find('.jh-arc').setAttribute('stroke-dasharray', (score ?? 0)*2.8 + ' 360');
      find('.jh-engine').textContent = local?.engine || [remote?.strategyKey,remote?.phase].filter(Boolean).join(' · ');
      find('.jh-bars').hidden = !local;
      bars.forEach(({bar,name},i) => {
        const n = local?.scores[i];
        bar.textContent = name + ' ' + (n ?? '—');
        bar.style.setProperty('--level',(n ?? 0)+'%');
      });
      find('.jh-local').textContent = local ? [local.status,local.reason].filter(Boolean).join(' · ') : '';
      find('.jh-cloud').textContent = verdict;
      find('.jh-cloud').classList.toggle('veto',remote?.verdict === 'VETOED');
      find('.jh-phase').textContent = [phaseText,protection].filter(Boolean).join(' · ');
      const watch = remote?.liquidityWatch;
      find('.jh-watch').textContent = watch
        ? 'Estudo LONG · ' + watch.tf + ' · ' + flowLabel(watch) + (watch.swept && watch.state!=='WATCH_SWEEP' ? ' · varredura' : '') +
          (watch.entryConfluence ? ' · confluência com sinal Cloud' : '')
        : '';
      find('.jh-structure').textContent = [
        eassetsText,
        struct ? root.EncryptosE123Decision?.describeUsdMTrigger?.(struct.paperTrigger) : '',
        struct ? 'Corredor ' + (root.EncryptosE123Decision?.describePaperCorridor?.(struct.corridor) || 'não medido') : '',
        struct?.rrToTarget!=null?'Alvo '+struct.rrToTarget+'R':'',
        struct?.emaException?'Base estrutural confirmada':''
      ].filter(Boolean).join(' · ');
      picks.replaceChildren();
      if (rows.length) {
        const stamp = document.createElement('span');
        stamp.textContent = 'Top 5 local · ' + new Date(rows[0].ts).toLocaleTimeString('pt-BR');
        picks.append(stamp);
      }
      if (!rows.length && !demo) picks.textContent = 'Abra o Radar para atualizar o Top 5 local.';
      for (const row of rows) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = row.symbol.replace(/USDT$/, '') + ' ' + row.tf;
        btn.setAttribute('aria-pressed', String(match(row)));
        btn.onclick = () => select(row);
        picks.append(btn);
      }
    }
    root.addEventListener('storage', e => { if (!e.key || e.key === root.SuperSnapshot.key) update(); });
    root.addEventListener('pageshow', update);
    return update;
  }
  root.DeskHud = {mount};
})(window);
