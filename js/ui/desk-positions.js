(function (root) {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
  const finite = value => (typeof value === 'number' || (typeof value === 'string' && value.trim())) &&
    Number.isFinite(Number(value)) ? Number(value) : null;
  const signed = value => value === null ? '—' : (value > 0 ? '+' : '') + value.toFixed(1) + '%';
  const collection = value => Object.values(value || {}).filter(row => row && typeof row === 'object');
  const openTf = (value) => /^(1m|5m|15m|30m|1h|4h|1d)$/.test(value) ? value : '';
  const boundedStage = value => {
    const n = finite(value);
    return Number.isInteger(n) && n >= 0 && n <= 4 ? n : null;
  };
  function ladder(row) {
    const explicit = boundedStage(row.ladderStep) ?? boundedStage(row.surfStage);
    if (explicit !== null) return explicit;
    if (row.vacWarned === true) return 4;
    if (row.partialTaken === true) return finite(row.mfePct) >= 6 ? 3 : 2;
    if (row.beLocked === true) return 1;
    return null;
  }
  function groupEvents(raw) {
    const rows = collection(raw).sort((a,b) => Number(b.at) - Number(a.at));
    const closed = new Map(), opened = new Map();
    for (const ev of rows) {
      if (!/^[A-Za-z0-9_-]{1,120}$/.test(ev.positionId || '')) continue;
      if (ev.type === 'CLOSED' && !closed.has(ev.positionId)) {
        const record = ev.closeRecord?.history || ev.closeRecord;
        if (record && Number(ev.at) > 0) closed.set(ev.positionId, {
          ...record, id:ev.positionId, symbol:ev.symbol || record.symbol,
          source:ev.source || record.source, closedAt:record.closedAt || ev.at
        });
      }
      if (ev.type === 'OPENED' && !opened.has(ev.positionId)) opened.set(ev.positionId,ev);
    }
    return { closed:[...closed.values()], opened:[...opened.values()].filter(ev=>!closed.has(ev.positionId)) };
  }
  function openIds(book, events) {
    const rows = collection(book?.open);
    const ids = [];
    for (const row of rows) {
      const ev = events.find(e=>e.symbol===row.symbol && e.source===row.source && e.side===row.side);
      if (ev && !ids.includes(ev.positionId)) ids.push(ev.positionId);
      if(ids.length>=35)break;
    }
    return ids;
  }
  function model(book, details, now = Date.now(), paperMarks = [], timelineContexts = []) {
    const age = now - Number(details?.updatedAt);
    const state = age >= 0 && age <= 120000 ? details : null;
    const records = collection(state?.open);
    const marks=collection(paperMarks);
    const timelines=new Map(collection(timelineContexts).filter(t=>t.mode==='CONTEXT_ONLY'&&finite(t.asOf)>0&&now-t.asOf>=0&&now-t.asOf<=120000).map(t=>[t.symbol,t]));
    const keyOf = p => [p.source, p.symbol, p.side, p.entry].join('|');
    const all = collection(book?.open).map(p => {
      const cloud = p.source === 'PAPER_CLOUD';
      const matching = records.filter(w => ['OPEN','CLOSING'].includes(w.status) &&
        w.symbol === p.symbol && w.side === p.side && w.source === p.source &&
        finite(p.entry) > 0 && finite(w.entry) === finite(p.entry));
      const canonical = matching.length === 1 ? matching[0] : null;
      const w = canonical?.snapshot;
      const markRows = marks.filter(m => cloud && p.status === 'OPEN' && m.symbol === p.symbol &&
        m.side === p.side && finite(m.entry) === finite(p.entry) && (!canonical?.id || m.id === canonical.id) &&
        finite(m.roePct)!==null && finite(m.mfePct)!==null && finite(m.ts)>0 && now-m.ts>=0 && now-m.ts<=120000);
      const mark = markRows.length === 1 ? markRows[0] : null;
      const savedAt = finite(w?.lastTickSec) > 0 && Number(w.lastTickSec) > Number(w.openedSec || 0)
        ? Number(w.lastTickSec)*1000 : null;
      const published = !cloud || savedAt !== null;
      const newest = mark && (!savedAt || mark.ts >= savedAt) ? mark : null;
      const rollingSurf = cloud && (newest?.rollingSurf===true || [1,2].includes(w?.paperStructuralSurfVersion));
      const stageNow = finite(newest?.partialStage ?? w?.partialStage);
      const rawTarget = newest?.rollingSurf ? newest.liquidityTarget : w?.paperLiquiditySurf?.target;
      const targetAge = now-Number(rawTarget?.seenAt);
      const surfTarget = rollingSurf&&finite(rawTarget?.price)>0&&(
        (rawTarget.source==='BOOK_USDM'&&targetAge>=0&&targetAge<=(rawTarget.feed==='USD_M_DEPTH20_WS'?15000:75000))||
        (rawTarget.source==='SHORTS_ESTIMADOS'&&targetAge>=0&&targetAge<=300000)||
        (['TOPO_15M_ESTIMADO','TOPO_1H_ESTIMADO','TOPO_4H_ESTIMADO'].includes(rawTarget.source)&&newest&&newest.surfData==='USD_M_VERIFIED'))
        ? rawTarget:null;
      const low = newest?.rollingSurf ? newest.liquidityBelow : w?.paperLiquiditySurf?.lowerTarget;
      const lowAge=now-Number(low?.seenAt);
      const surfBelow=rollingSurf&&finite(low?.price)>0&&lowAge>=0&&(
        (low.source==='LONGS_ESTIMADOS'&&lowAge<=300000)||
        (low.source==='BOOK_USDM'&&lowAge<=(low.feed==='USD_M_DEPTH20_WS'?15000:75000)))?low:null;
      const marketContext=newest?.marketContext?.mode==='CONTEXT_ONLY'&&finite(newest.marketContext.asOf)>0&&now-newest.marketContext.asOf>=0&&now-newest.marketContext.asOf<=120000?newest.marketContext:null;
      const forceSample=newest?.forcedSample?.source==='USD_M_FORCE_ORDER_SAMPLE' ? newest.forcedSample : null;
      const macro=newest?.macro?.mode==='CONTEXT_ONLY'&&now-newest.macro.observedAt>=0&&now-newest.macro.observedAt<=120000?newest.macro:null;
      const netProtection=newest?.netProtection||w?.paperNetProtection;
      const status = p.status === 'CLOSING' ? 'Fechamento pendente'
        : rollingSurf&&(stageNow===2||w?.paperStructuralSurfVersion===2&&stageNow===1) ? 'Surf · liquidez dinâmica'
        : w?.vacWarned ? 'Vácuo no topo · stop ajustado'
        : w?.partialTaken ? 'Parcial feita · surf livre'
        : p.breakEvenProtected ? 'Protegida no 0x0'
        : w ? 'Monitorando escada' : 'Posição aberta';
      return { ...p, fundingDiary:newest?.fundingDiary||w?.paperFundingDiary||null, liquidationWave:newest?.liquidationWave||w?.paperLiquidationCheckpoints?.at(-1)||null,prePartialRejection:newest?.prePartialRejection||w?.paperPrePartialRejection||null, paperMoneyScale:finite(book?.paperSession?.brlPerUsd),cloud, rollingSurf, stageNow, macro, timeline:timelineView(timelines.get(p.symbol),now), netProtection, surfTarget, surfBelow, forceSample, marketContext, liveRecord:canonical, id: keyOf(p), statusLabel: status, roe: newest ? finite(newest.roePct) : published ? finite(w?.lastRoePct ?? w?.roePct) : null,
        mfe: newest ? finite(newest.mfePct) : published ? finite(w?.mfePct ?? w?.maxWavePct) : null,
        markAt: newest?.ts ?? savedAt, markState: !cloud ? '' : newest ? 'ROE do Paper'
          : published ? 'Último valor salvo' : 'Aguardando atualização do ROE',  stage: w ? (ladder(w) ?? (cloud ? 0 : null)) : null,
        group: w?.subBotId || w?.botId, tf: openTf(w?.tf || w?.profileTimeframe), setup: w?.setupTag || w?.strategyName };
    });
    const closed = collection(state?.closed).filter(r => r.symbol && finite(r.closedAt ?? r.closedSec) > 0)
      .map(r => ({ ...r, id: 'closed|' + r.id, closed: true, statusLabel: r.reason || 'Fechada',
        paperHistoricalProjection:!!book?.paperSession&&timestamp(r)<book.paperSession.startedAt,
        paperMoneyScale:book?.paperSession?(timestamp(r)<book.paperSession.startedAt?book.paperSession.initialBrl/book.paperSession.legacyInitialEquityUsd:book.paperSession.brlPerUsd):null,
        tf: openTf(r.tf || r.profileTimeframe), roe: finite(r.roePct), mfe: finite(r.mfePct ?? r.maxWavePct), stage: null }))
      .sort((a,b) => timestamp(b) - timestamp(a));
    return { cloud: book ? all.filter(p => p.cloud) : null, local: book ? all.filter(p => !p.cloud) : null, closed: state ? closed : null };
  }
  const timelineFrames=['1m','5m','15m','30m','1h','4h','1D','1W'];
  const emaLabel={POSITIVE:'Verde',NEGATIVE:'Vermelho',NEUTRAL:'Neutro'};
  const dirLabel={UP:'↑',DOWN:'↓',FLAT:'='};
  const phaseLabel={REVERSAL_CONTEXT_UP:'Virada de alta observada',REVERSAL_CONTEXT_DOWN:'Virada de baixa observada',EMA_TRANSITION_ONLY:'Mudança de EMA observada',MONITORING:'Monitorando 1m',UNAVAILABLE:'1m sem leitura recente'};
  function timelineView(context,now){
    if(!context)return null;
    const at=finite(context.observedAt);
    const live=at!==null&&now-at>=0&&now-at<=120000;
    return {phase:live?(phaseLabel[context.phase]||'Monitorando'):'Sem observação recente',
      observedAt:live?at:null, frames:timelineFrames.map(tf=>{
        const f=context.frames?.[tf]||{};
        const observed=live&&f.liveStatus==='OBSERVED';
        const range=finite(f.rangeLevel);
        const a=finite(f.rangeTransition?.from),b=finite(f.rangeTransition?.to);
        const hist=finite(f.historicalSamples);
        return {tf, observed, ema:observed&&Object.hasOwn(emaLabel,f.liveEma)?f.liveEma:null,
          transition:observed&&Object.hasOwn(emaLabel,f.emaTransition?.from)&&Object.hasOwn(emaLabel,f.emaTransition?.to)?[f.emaTransition.from,f.emaTransition.to]:null,
          range:observed&&range!==null&&range>=0&&range<=5?range:null,
          rangeChange:observed&&a!==null&&b!==null&&a>=0&&a<=5&&b>=0&&b<=5?[a,b]:null,
          oi:observed?dirLabel[f.oiTrend]||'—':'—',oiChange:observed?dirLabel[f.oiChange]||'—':'—',
          lsr:observed?dirLabel[f.lsrTrend]||'—':'—',btc:observed?dirLabel[f.relativeBtc]||'—':'—',
          activity:observed?dirLabel[f.activity]||'—':'—',
          historical:hist!==null&&hist>0?Math.min(600,Math.floor(hist)):null};
      })};
  }
  function timelineHtml(row,expanded){
    if(row.closed)return '';
    const t=row.timeline;
    if(!t)return '<section class="dp-timeline"><div class="dp-tl-head"><strong>Timeline · eAssets</strong><span>Contexto aguardando dados</span></div></section>';
    const time=t.observedAt?new Intl.DateTimeFormat('pt-BR',{timeStyle:'medium',timeZone:'America/Sao_Paulo'}).format(t.observedAt)+' BRT':'sem leitura recente';
    const tiles=t.frames.map(f=>'<div class="dp-tl-tile" data-ema="'+esc(f.ema||'UNKNOWN')+'"><b>'+esc(f.tf)+'</b><span>'+esc(emaLabel[f.ema]||'—')+'</span><small>'+esc(f.rangeChange?'R'+f.rangeChange[0]+'→R'+f.rangeChange[1]:f.range!==null?'R'+f.range:'R—')+'</small></div>').join('');
    const key='timeline|'+row.id;
    const facts=t.frames.map(f=>'<div class="dp-tl-fact"><strong>'+esc(f.tf)+'</strong><span>'+esc(f.transition?emaLabel[f.transition[0]]+' → '+emaLabel[f.transition[1]]:f.observed?'Sem virada registrada':'Sem leitura ao vivo')+'</span><span>'+esc('OI '+f.oi+' · Δ OI '+f.oiChange+' · LSR '+f.lsr)+'</span><span>'+esc('EXP BTC '+f.btc+' · Atividade '+f.activity)+'</span><small>'+esc(f.historical===null?'Histórico não importado':'Histórico '+f.historical+'/600')+'</small></div>').join('');
    return '<section class="dp-timeline"><div class="dp-tl-head"><strong>Timeline · eAssets</strong><span>'+esc(time)+'</span></div><p class="dp-tl-phase">'+esc(t.phase)+' · contexto, não sinal</p><div class="dp-tl-grid">'+tiles+'</div><details data-position-key="'+esc(key)+'" class="dp-tl-detail"'+(expanded.has(key)?' open':'')+'><summary>Ver fluxo e histórico por TF</summary><div class="dp-tl-facts">'+facts+'</div></details></section>';
  }
  function timestamp(row) {
    const ts = Number(row.closedAt ?? row.closedSec);
    return ts < 1e12 ? ts * 1000 : ts;
  }
  function marketBookHtml(book,price,now=Date.now()){
    if(!book||!['USD_M_DEPTH500_REST','USD_M_DEPTH20_WS'].includes(book.source)||finite(book.ts)===null||now-book.ts<0||now-book.ts>15000)return '<p class="dp-mark-state">Livro: aguardando profundidade recente.</p>';
    const cash=n=>finite(n)!==null?'US$ '+Number(n).toLocaleString('pt-BR',{maximumFractionDigits:0}):'—';
    const stamp=new Intl.DateTimeFormat('pt-BR',{timeStyle:'medium',timeZone:'America/Sao_Paulo'}).format(book.ts);
    const columns=[['ASK · acima',book.asks,'ask'],['BID · abaixo',book.bids,'bid']].map(([title,bands,side])=>{
      const accepted=Array.isArray(bands)?bands.filter(b=>finite(b.low)>0&&finite(b.high)>=finite(b.low)&&finite(b.usd)>=0).slice(0,5):[];
      const max=Math.max(1,...accepted.map(b=>Number(b.usd)));
      return '<div class="dp-liq-side" data-side="'+side+'"><b>'+title+'</b>'+accepted.map(b=>'<div class="dp-liq-band"><span>'+esc(price(b.low)+(b.low===b.high?'':' – '+price(b.high)))+'</span><strong>'+esc(cash(b.usd))+'</strong><i style="width:'+Math.min(100,100*Number(b.usd)/max)+'%"></i></div>').join('')+'</div>';
    }).join('');
    return '<p class="dp-mark-state">'+esc('Binance USD-M · '+(book.source==='USD_M_DEPTH500_REST'?'REST até 500 níveis/lado':'WS até 20 níveis/lado')+' · '+stamp+' · '+book.bidLevels+'/'+book.askLevels+' níveis · '+price(book.low)+' a '+price(book.high))+'</p><div class="dp-liq-cols">'+columns+'</div><small>Faixas de 0,5% do preço médio; até 5 maiores por lado. Ordens visíveis podem ser canceladas. Não são liquidações.</small>';
  }
  function cohortHtml(cohort,price,now=Date.now()){
    if(cohort?.mode!=='ESTIMATED_OI_REGIONS'||cohort.source!=='BINANCE_USDM'||cohort.model!=='USDM_COHORT_V2'||!(finite(cohort.ts)>0)||now-cohort.ts<0||now-cohort.ts>900000)return '';
    const cash=n=>finite(n)!==null?'US$ '+Number(n).toLocaleString('pt-BR',{maximumFractionDigits:0}):'—';
    const cohortRows=['upper','lower'].flatMap(side=>(Array.isArray(cohort[side])?cohort[side]:[]).slice(0,5).filter(z=>finite(z.price)>0&&['15m','1h','4h','1d'].includes(z.tf)).map(z=>'<p>'+esc((side==='upper'?'Acima':'Abaixo')+' · '+z.tf+' · '+price(z.price)+(finite(z.deltaValue)!==null?' · Δ OI '+cash(z.deltaValue):''))+'</p>')).join('');
    return (cohortRows||'<p class="dp-mark-state">Nenhuma região não revisitada identificada pelo modelo.</p>')+'<small>Regiões de formação de OI não revisitadas; Δ OI não é volume de liquidação previsto.</small>';
  }
  function liquidityHtml(row,price,now=Date.now()){
    if(row.closed||!row.cloud)return '';
    const context=row.marketContext;
    const liq=context?.liquidations;
    const fresh=liq?.source==='USD_M_FORCE_ORDER_SAMPLE'&&finite(liq.ts)>0&&now-liq.ts>=0&&now-liq.ts<=120000;
    const cash=n=>finite(n)!==null?'US$ '+Number(n).toLocaleString('pt-BR',{maximumFractionDigits:0}):'—';
    const windows=fresh&&Array.isArray(liq.windows)?[1,5,15].map(m=>{
      const w=liq.windows.find(x=>x.minutes===m);
      if(!w||finite(w.coverageSec)===null||finite(w.count)===null||finite(w.longsUsd)===null||finite(w.shortsUsd)===null)return '<div><b>'+m+'m</b><span>—</span></div>';
      return '<div><b>'+m+'m</b><span>LONG '+esc((w.coverageSec>0||w.count>0?cash(w.longsUsd):'—'))+'</span><span>SHORT '+esc((w.coverageSec>0||w.count>0?cash(w.shortsUsd):'—'))+'</span><small>'+esc(w.count+' eventos · '+w.coverageSec+'/'+m*60+'s observados'+(w.coverageSec<m*60?' · parcial':''))+'</small></div>';
    }).join(''):'';
    const estimated=[row.surfTarget,row.surfBelow].filter(x=>x&&['SHORTS_ESTIMADOS','LONGS_ESTIMADOS'].includes(x.source));
    const cohort=context?.estimated;
    const cohortRows=cohortHtml(cohort,price,now);
    const zones=cohortRows|| (estimated.length?estimated.map(z=>'<p>'+esc((z.source==='SHORTS_ESTIMADOS'?'Shorts acima: ':'Longs abaixo: ')+price(z.price)+(finite(z.estimatedUsd)>0?' · '+cash(z.estimatedUsd):''))+'</p>').join(''):'<p class="dp-mark-state">Sem bolsão de liquidação estimado recente. Topos e fundos estruturais não são heatmap.</p>');
    return '<section class="dp-liquidity"><div class="dp-liq-head"><strong>Liquidez e liquidações</strong><span>Contexto · não sinal</span></div><div data-depth-symbol="'+esc(row.symbol)+'" data-worker-depth-at="'+esc(finite(context?.book?.ts)??0)+'" data-worker-depth-mid="'+esc(finite(context?.book?.mid)??0)+'">'+marketBookHtml(context?.book,price,now)+'</div><h4>Liquidações executadas · amostra USD-M</h4>'+(windows?'<p class="dp-mark-state">'+esc(new Intl.DateTimeFormat('pt-BR',{timeStyle:'medium',timeZone:'America/Sao_Paulo'}).format(liq.ts))+' · Brasília</p><div class="dp-liq-windows">'+windows+'</div><small>Sem eventos recebidos não prova ausência de liquidações. A cobertura reinicia com a conexão.</small>':'<p class="dp-mark-state">Aguardando janelas do worker; sem dados ≠ zero.</p>')+'<h4>Bolsões estimados · modelo</h4><div data-cohort-symbol="'+esc(row.symbol)+'" data-worker-cohort-at="'+esc(cohortRows?cohort.ts:0)+'">'+zones+'</div>'+'</section>';
  }
  function rowHtml(row, { price, close, expanded = new Set(), live = false }) {
    const progress = row.closed ? '' : '<div class="dp-progress">' +
      '<span class="dp-bars" aria-hidden="true">' + [0,1,2,3,4].map(i => '<i' +
      (row.stage !== null && i <= row.stage ? ' class="is-lit"' : '') + '></i>').join('') +
      '</span><span>Escada ' + (row.stage === null ? '—' : row.stage + '/4') + '</span></div>';
    const surfInfo = !row.closed&&row.rollingSurf
      ? '<p class="dp-mark-state">'+esc(row.surfTarget
        ? 'Acima: '+price(row.surfTarget.price)+(row.surfTarget.source==='BOOK_USDM'?' · livro USD-M':row.surfTarget.source==='SHORTS_ESTIMADOS'?' · shorts estimados':' · '+row.surfTarget.source.replace('TOPO_','topo ').replace('_ESTIMADO',' estimado'))
        : row.stageNow>=1?'Acima: sem zona recente':'Surf dinâmico após parcial')+'</p>'+
        (row.stageNow>=1?'<p class="dp-mark-state">'+esc(row.surfBelow
          ? 'Abaixo: '+price(row.surfBelow.price)+(row.surfBelow.source==='LONGS_ESTIMADOS'?' · longs estimados':' · livro USD-M')
          :'Abaixo: sem zona recente')+'</p>':'') : '';
    const moneyScale=finite(row.paperMoneyScale),money=value=>finite(value)!==null&&moneyScale>0
      ? new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(value*moneyScale):'—';
    const amounts=moneyScale>0?'<p>'+esc((row.paperHistoricalProjection?'Histórico proporcional · ':'PAPER · ')+
      (row.closed?'Resultado '+money(row.netUsd??row.pnlUsd):'Margem '+money(row.marginUsd)+' · Nocional '+money(row.notionalUsd)))+'</p>':'';
    const shadow=row.prePartialRejection;
    const rejection=shadow?.mode==='PAPER_EXECUTED'?'<p>'+esc('Parcial PAPER · rejeição confirmada '+price(shadow.level))+'</p>':shadow?.mode==='SHADOW_ONLY'?'<p>'+esc(shadow.state==='CONFIRMED'
      ? 'Parcial em estudo · rejeição confirmada '+price(shadow.level)+(shadow.projection?' · resultado simulado '+money(shadow.projection.netUsd):' · sem lote executável')
      : 'Parcial em estudo · parede ASK rastreada '+price(shadow.level))+'</p>':'';
    const details = amounts+rejection+(row.netProtection&&row.stageNow>=1?'<p>'+esc('0x0 líquido da posição: '+price(row.netProtection.price))+'</p>':'')+'<dl class="dp-facts"><div><dt>Entrada</dt><dd>' + esc(price(row.entry)) +
      '</dd></div><div><dt>' + (row.closed ? 'Saída' : 'Stop') + '</dt><dd>' +
      esc(price(row.closed ? row.exit : row.stop)) + '</dd></div><div><dt>Período</dt><dd>' +
      esc(row.tf || '—') + '</dd></div><div><dt>Alavancagem</dt><dd>' + (finite(row.leverage) > 0 ? esc(row.leverage) + 'x' : '—') +
      '</dd></div></dl>' +
      (row.macro?.references?.length ? '<p>'+esc('Referências macro: '+row.macro.references.map(r=>r.source.replace('TOPO_','').replace('_ESTIMADO','')+' '+price(r.price)).join(' · '))+'</p>':'')+
      (row.macro?.eassets ? '<p>'+esc('eAssets contexto: EMA 1m '+(row.macro.eassets.ema?.['1m']??'—')+' · EMA 15m '+(row.macro.eassets.ema?.['15m']??'—')+' · EMA 1D '+(row.macro.eassets.ema?.['1D']??'—')+' · OI 5m '+(row.macro.eassets.oiTrend5??'—')+' · EXP BTC 5m '+(row.macro.eassets.btc5??'—'))+'</p>':'')+
      (row.setup ? '<p>' + esc(row.setup) + '</p>' : '') +
      (row.forceSample && !row.marketContext?.liquidations ? '<p>'+esc(row.forceSample.count>0
        ? 'Amostra de liquidações recebidas (5m): shorts USD '+row.forceSample.shortsUsd+' · longs USD '+row.forceSample.longsUsd
        : 'Liquidações USD-M: nenhum evento recebido na janela (feed amostral).')+'</p>':'') +
      (row.closed ? '<p>' + esc(new Intl.DateTimeFormat('pt-BR', { dateStyle:'short', timeStyle:'short', timeZone:'America/Sao_Paulo' }).format(timestamp(row))) + ' · Brasília</p>' : '') +
      '<a class="dp-button" target="_top" href="./chart.html?symbol=' + encodeURIComponent(row.symbol) +
      (row.tf ? '&amp;tf=' + encodeURIComponent(row.tf) : '') + '">Abrir gráfico ↗</a>';
    const saved = (row.markState ? '<p class="dp-mark-state">'+esc(row.markState)+(row.markAt?' · '+esc(new Intl.DateTimeFormat('pt-BR',{timeStyle:'medium',timeZone:'America/Sao_Paulo'}).format(row.markAt)):'')+'</p>' : '');
    const asset = '<span class="cx-id"><i class="cx-token">'+esc(row.symbol?.[0]||'—')+'</i><span><strong>'+esc(row.symbol)+'</strong>'+
      '<small class="dp-side" data-side="'+esc(row.side)+'">'+esc(row.side||'—')+
      (finite(row.leverage)>0?' · '+esc(row.leverage)+'x':'')+(row.group?' · '+esc(row.group):'')+'</small></span></span>';
    const quote = live ? '<span data-live-price></span>' : esc(row.closed ? price(row.exit) : '—');
    return '<article class="dp-position"'+(live?' data-live-position="'+esc(row.id)+'"':'')+'>'+asset+
      '<span class="dp-position-status">'+esc(row.statusLabel)+'</span>'+
      '<span class="cx-entry">'+esc(price(row.entry))+'</span><span class="cx-quote">'+quote+'</span>'+
      '<span class="cx-mfe">'+signed(row.mfe)+'</span><strong class="dp-roe" data-tone="'+
      (row.roe>0?'gain':row.roe<0?'loss':'neutral')+'">'+signed(row.roe)+' ROE</strong>'+
      (progress||'<span class="dp-progress">—</span>')+
      '<details class="dp-analysis" data-position-key="'+esc(row.id)+'"'+(expanded.has(row.id)?' open':'')+'>'+
      '<summary class="dp-button">Análise</summary><div class="dp-analysis-body">'+
      saved+surfInfo+(live?'<div class="dp-live-line"><span data-live-state>Conectando preço ao vivo…</span><strong class="dp-roe" data-live-roe></strong></div>':'')+
      details+fundingDiaryHtml(row.fundingDiary,moneyScale)+liquidationWaveHtml(row.liquidationWave,price)+liquidityHtml(row,price)+timelineHtml(row,expanded)+'</div></details>'+
      (close && row.cloud && row.status === 'OPEN' && /^[A-Z0-9]+$/.test(row.symbol) ?
        '<button class="dp-button dp-close" type="button" data-dp-close="'+esc(row.symbol)+'">× Fechar</button>' : '')+'</article>';
  }
  function workerLiquidationContext(radar,symbol,now=Date.now()){
    const ts=finite(radar?.ts);
    if(ts===null||now-ts<0||now-ts>120000)return null;
    const matches=collection(radar.liquidationTop10Context).filter(r=>r.symbol===symbol&&r.mode==='CONTEXT_ONLY'&&finite(r.asOfMs)!==null&&now-r.asOfMs>=0&&now-r.asOfMs<=120000);
    return matches.length===1?matches[0]:null;
  }
  function fundingDiaryHtml(f,scale){
    if(!f)return '';
    const n=Number(f.observedNetUsd), count=(f.events||[]).filter(x=>x.status==='OBSERVED_SETTLED').length;
    return '<div class="pos-note">Funding liquidado (diário, sem crédito no saldo): '+(count&&Number.isFinite(n)?(n>=0?'+':'')+(scale>0?new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(n*scale):'$'+n.toFixed(4))+' · '+count+' evento(s)':'sem evento verificável')+' · '+(f.status==='OBSERVED'?'cobertura observada':f.status==='UNAVAILABLE'?'indisponível':'cobertura parcial')+'</div>';
  }
  function liquidationWaveHtml(w,formatPrice,now=Date.now()){
    if(!w||w.mode!=='CONTEXT_ONLY')return '';
    const labels={LIQUIDATIONS_UNAVAILABLE:'Feed amostral indisponível',UPPER_SWEEP_OBSERVED_ACCEPTED:'Limpeza superior observada e defendida',NEW_FUEL_COMPATIBLE:'Novo combustível compatível',PRICE_UP_OI_DOWN_CAUSE_UNVERIFIED:'Alta com OI caindo · causa não comprovada',REJECTION_AFTER_OBSERVED_SWEEP:'Rejeição após limpeza observada',MONITORING:'Monitorando'};
    const cash=v=>finite(v)===null?'—':'US$ '+Number(v).toLocaleString('pt-BR',{maximumFractionDigits:0});
    const coverage=collection(w.coverage).find(v=>v.minutes===5);
    const native=w.positioning?.native,stamp=finite(w.asOfMs);
    const change=v=>finite(v)===null?'—':Number(v).toFixed(2)+'%';
    const stats=coverage?'5m shorts '+cash(coverage.shortsUsd)+' · longs '+cash(coverage.longsUsd)+' · cobertura '+coverage.coverageSec+'/300s':'Sem amostra válida';
    const region=collection(w.regions).slice(0,2).map(r=>r.tf+' '+formatPrice(r.level)+' · '+cash(r.sampledUsd)).join(' | ');
    return '<div class="dp-mark-state"><strong>'+esc(labels[w.stage]||'Contexto da onda')+'</strong> · '+esc(stamp!==null&&now-stamp<=120000?'agora':'última observação')+'<p>'+esc(stats)+'</p><p>'+esc('Δ OI contratos '+change(native?.oiDeltaPct)+' · Δ LSR '+change(native?.lsrDeltaPct)+(native?' · 15m USD-M':''))+'</p>'+(region?'<p>'+esc('Regiões testadas: '+region)+'</p>':'')+'</div>';
  }
  function workerSupplementalContext(radar,symbol,now=Date.now()){
    const ts=finite(radar?.ts);
    if(ts===null||now-ts<0||now-ts>120000)return null;
    const row=collection(radar.scannedQueue).find(x=>x.symbol===symbol);
    const coverage=radar.scanCoverage?.bySymbol?.[symbol];
    const range=row?.structureAudit?.rangeLiquidityContext||coverage?.rangeLiquidityContext;
    const diagonal=row?.structureAudit?.diagonalShadow;
    const fresh=x=>finite(x?.asOfMs)!==null&&now-x.asOfMs>=0&&now-x.asOfMs<=120000;
    return {range:range?.mode==='OBSERVATION_ONLY'&&range.symbol===symbol&&fresh(range)?range:null,
      diagonal:diagonal?.mode==='SHADOW_ONLY'&&fresh(diagonal)?diagonal:null};
  }
  function supplementalContextHtml(context,formatPrice){
    const range=context?.range,d=context?.diagonal;
    if(!range&&!d)return '';
    const row=[];
    if(range){
      const prev=finite(range.range?.previous),level=finite(range.range?.current),rr=finite(range.corridor?.roomRR);
      row.push('Range eAssets · '+(prev===null?'—':'R'+prev)+' → '+(level===null?'—':'R'+level)+(range.range?.release===true?' · soltura observada':''));
      row.push('Fluxo compatível com novo combustível: '+(range.flow?.supports===true?'sim':range.flow?.supports===false?'sem confluência':'indisponível'));
      row.push('Corredor firme observado: '+(range.corridor?.status==='OBSERVED'&&rr!==null?rr.toFixed(2)+'R':'indisponível'));
    }
    if(d)row.push('Diagonal 5m · observação: '+(d.state==='LTB_CONFIRMADA'?'fechou acima no 1m':String(d.state||'indisponível'))+
      (finite(d.ceiling)!==null?' · '+formatPrice(d.ceiling):''));
    return '<div class="dp-mark-state"><strong>Contexto extra · não é gatilho</strong>'+row.map(x=>'<p>'+esc(x)+'</p>').join('')+'</div>';
  }
  function workerTimelineContext(radar,symbol,now=Date.now()){
    const ts=finite(radar?.ts);
    if(ts===null||now-ts<0||now-ts>120000)return null;
    for(const group of [radar.timelinePanelContext,radar.timelineTop5Context,radar.timelineOpenContext]){
      const matches=collection(group).filter(r=>r.symbol===symbol&&r.mode==='CONTEXT_ONLY'&&
        finite(r.asOf)!==null&&now-r.asOf>=0&&now-r.asOf<=120000);
      if(matches.length===1)return matches[0];
    }
    return null;
  }
  const api = { groupEvents, openIds, model, rowHtml, timelineView, timelineHtml, workerTimelineContext,workerLiquidationContext,workerSupplementalContext,supplementalContextHtml,liquidationWaveHtml, marketBookHtml, liquidityHtml, cohortHtml };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.EncryptosDeskPositions = api;
})(typeof globalThis === 'object' ? globalThis : this);
