'use strict';
// Read-only console over the last published worker snapshot. No strategy,
// ledger mutation or orders are reachable from commands; monitor commands only change their own watch list.
const {parseMonitor,instructions:monitorInstructions}=require('./telegram-symbol-monitor');
const COMMANDS=[
 ['menu','Menu de consultas'],['radar','Oportunidades avaliadas'],['posicoes','Posições PAPER abertas'],
 ['hoje','Fechamentos de hoje (Brasília)'],['moeda','Análise de uma moeda: /moeda SKYAI'],
 ['liquidez','Liquidez observada: /liquidez SKYAI'],['vetos','Últimos motivos de espera e veto'],['status','Bot e dados'],
 ['surf','Condução, parciais e alvos dinâmicos'],['historico','Últimos fechamentos da sessão'],['performance','Resultados por setup E1/E2/E3'],
 ['macro','EMA/OI/LSR por timeframe: /macro SKYAI'],['btc','Regime BTC e escudos G1–G8'],
 ['risco','Margem, perda e alavancagem'],['motor','Diagnóstico, fontes e cobertura'],['ml','Aprendizado em observação'],
 ['reentradas','Retomadas monitoradas'],['monitorar','Monitor de moeda: /monitorar ENJUSDT on ou off'],['monitorados','Listar moedas com alertas ativos'],['grafico','Links do gráfico e Desk: /grafico SKYAI']
];
const esc=x=>String(x??'—').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const finite=x=>x!==null&&x!==undefined&&x!==''&&Number.isFinite(Number(x));
const num=(x,n=2)=>finite(x)?Number(x).toLocaleString('pt-BR',{maximumFractionDigits:n,minimumFractionDigits:n}):'—';
const pct=x=>finite(x)?num(x)+'%':'—';
const px=x=>finite(x)?'$'+Number(x).toFixed(8).replace(/0+$/,'').replace(/\.$/,''):'—';
const localTime=ts=>finite(ts)?new Date(ts).toLocaleTimeString('pt-BR',{timeZone:'America/Sao_Paulo',hour12:false}):'—';
const localDate=ts=>finite(ts)?new Date(ts).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo',hour12:false}):'—';
const localDay=ts=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(ts);
const money=(x,fx)=>!finite(x)?'—':finite(fx)&&fx>0?'R$ '+num(Number(x)*fx):'US$ '+num(x);
const symbolOf=raw=>{const s=String(raw??'').trim().toUpperCase();return /^[A-Z0-9]{1,24}$/.test(s)?s.endsWith('USDT')?s:s+'USDT':null;};
const REASONS={
 PAPER_LOTE_ABAIXO_MINIMO_USDM:'Lote abaixo do mínimo da Binance para o risco escolhido',
 PAPER_ORCAMENTO_ROE_INVIAVEL:'Stop estrutural incompatível com perda máxima na margem',
 PAPER_AGUARDA_RECLAIM_ROMPIMENTO_FALSO_5M:'Rompimento 5m devolvido; aguarda recuperação ou nova base',
 PAPER_E2_AGUARDA_RETESTE_SWEEP_15M:'E2: aguarda reteste após rejeição de 15m',
 PAPER_E2_AGUARDA_ROMPIMENTO_LTB_1M:'E2: resistência 1m ainda ativa',
 LEGADO_V14_SNAPSHOT_EASSETS_FORA_DA_VELA:'Aguardando eAssets sincronizado com a vela',
 PAPER_STOP_ESTRUTURAL_ACIMA_TETO:'Teto estrutural legado (posição/ciclo antigo)'
};
const label=r=>{const v=String(r??'aguardando diagnóstico').slice(0,180);return REASONS[v.replace(/^Execução PAPER: /,'')]||v;};
const STAGE={UPPER_SWEEP_OBSERVED_ACCEPTED:'Limpeza acima observada + aceitação',NEW_FUEL_COMPATIBLE:'Expansão compatível com novo combustível',PRICE_UP_OI_DOWN_CAUSE_UNVERIFIED:'Preço sobe com OI caindo · causa não comprovada',REJECTION_AFTER_OBSERVED_SWEEP:'Rejeição após limpeza observada',LIQUIDATIONS_UNAVAILABLE:'Liquidações indisponíveis'};
const menu=()=>['<b>ENCRYPTOS • CENTRAL PAPER</b>','Consultas e monitoramento. As operações continuam sob o controle do Desk.',
 '<b>Mercado e oportunidades</b>',...['radar','moeda','macro','btc','liquidez','grafico'].map(c=>'/'+c+' · '+COMMANDS.find(x=>x[0]===c)[1]),
 '<b>Alertas personalizados</b>',monitorInstructions,'<b>Operações, risco e resultado</b>',...['posicoes','surf','reentradas','historico','hoje','performance','risco'].map(c=>'/'+c+' · '+COMMANDS.find(x=>x[0]===c)[1]),
 '<b>Motor e aprendizagem</b>',...['status','motor','vetos','ml'].map(c=>'/'+c+' · '+COMMANDS.find(x=>x[0]===c)[1]),'/start ou /menu · abrir menu'].join('\n');
const menuKeyboard={keyboard:[['/radar','/posicoes','/surf'],['/hoje','/historico','/performance'],['/btc','/macro','/liquidez'],['/risco','/motor','/vetos'],['/ml','/reentradas','/status'],['/moeda','/grafico','/menu'],['/monitorar','/monitorados']].map(row=>row.map(text=>({text}))),resize_keyboard:true,is_persistent:true,input_field_placeholder:'Escolha uma consulta PAPER'};
const SITE='https://odougstz-web.github.io/encryptos-quant-v5';
const chart=sym=>'<a href="'+SITE+'/chart.html?symbol='+encodeURIComponent(sym)+'">Gráfico</a> · <a href="'+SITE+'/desk.html?symbol='+encodeURIComponent(sym)+'">Desk</a>';

function parse(text){
 const watch=parseMonitor(text);if(watch)return watch;
 const m=String(text??'').trim().match(/^\/([a-z_]+)(?:@[a-zA-Z0-9_]+)?(?:\s+([a-zA-Z0-9]{1,24}))?$/i);
 if(!m)return null;
 const c=m[1].toLowerCase(),command=({start:'menu',help:'menu',top:'radar',sinais:'radar',analise:'moeda',liq:'liquidez',saldo:'status',trade:'surf',diario:'historico',timeline:'macro',diagnostico:'motor'})[c]||c;
 if(!COMMANDS.some(([x])=>x===command))return null;
 if(m[2]&&!['moeda','liquidez','surf','historico','macro','risco','grafico','reentradas'].includes(command))return null;
 return {command,symbol:symbolOf(m[2])};
}
function render(q,s,now=Date.now()){
 if(!q||q.command==='menu')return menu();
 if(['monitorar','monitorados'].includes(q.command))return monitorInstructions;
 if(!s||!finite(s.ts)||now<s.ts||now-s.ts>90000)return '<b>ENCRYPTOS • PAPER</b>\n⚠️ Ciclo recente indisponível. Tente novamente em instantes.';
 const a=s.paperLedger?.summary,fx=a?.paperSession?.brlPerUsd, ready=s.paperLedger?.ready===true&&s.paperLedger?.migrationsReady===true&&!!a;
 const c=s.activeConfig||{}, queue=Array.isArray(s.scannedQueue)?s.scannedQueue:[], nowLabel='\n<i>Ciclo '+esc(s.cycle)+' · '+localTime(s.ts)+' BRT · v'+esc(s.version)+'</i>';
 let out=[];
 const recent=Array.isArray(s.recentDecisions)?s.recentDecisions:[];
 const opens=ready&&Array.isArray(a.open)?a.open:[];
 const marks=Array.isArray(s.paperPositionMarks)?s.paperPositionMarks:[];
 const decision=r=>r?.entryJournal?.ledgerConfirmed===true?'ABERTURA CONFIRMADA':r?.verdict==='APPROVED'?'QUALIFICADO · não é abertura':r?.monitoringState==='ARMING'?'ARMANDO':r?.verdict==='VETOED'?'AGUARDANDO / VETADO':'EM AVALIAÇÃO';
 const position=p=>{const mark=marks.find(x=>x.symbol===p.symbol&&x.side===p.side);const fresh=finite(mark?.ts)&&now>=mark.ts&&now-mark.ts<=90000;
  return ['<b>'+esc(p.symbol)+' · '+esc(p.side)+' '+num(p.leverage,0)+'x</b>',
    'Entrada '+px(p.entry)+' · Stop '+px(p.stop),
    'Margem '+money(p.marginUsd,fx)+' · Restante '+pct(finite(p.remainingFraction)?p.remainingFraction*100:null),
    'Último ROE estimado: '+pct(mark?.roePct)+(fresh&&mark?.surfData==='USD_M_VERIFIED'?' · feed verificado':' · última marca, não cotação confirmada')].join('\n');};
 const timelineContext=sym=>{
  const context=[...(s.timelineOpenContext||[]),...(s.timelineTop5Context||[]),...(s.timelinePanelContext||[])].find(x=>x.symbol===sym);
  return context?.frames&&finite(context.asOf)&&now>=context.asOf&&now-context.asOf<=90000?context:null;
 };
 const timeline=sym=>{
  const context=timelineContext(sym);
  if(!context)return 'EMA Trend multi-TF: sem observação recente.';
  const map={POSITIVE:'↑',NEGATIVE:'↓',NEUTRAL:'·'};
  return 'EMA Trend · '+['1m','5m','15m','1h','4h','1D'].map(tf=>{
    const f=context.frames[tf];return tf+' '+(f?.liveStatus==='OBSERVED'?map[f.liveEma]||'—':'—');
  }).join(' | ');
 };
 const list=Array.isArray(s.sessionHistory?.rows)?s.sessionHistory.rows:null;
 const dir=(v)=>({UP:'↑',DOWN:'↓',FLAT:'·',POSITIVE:'↑',NEGATIVE:'↓',NEUTRAL:'·'})[v]||'—';
 const detailsFor=sym=>queue.find(x=>x.symbol===sym)||null;
 const facts=r=>[esc(r.strategyKey||r.setup||'—')+' · '+esc(r.tf||'—')+' · Score '+num(r.score,0),
   'Preço '+px(r.price??r.entry)+' · OI Trend '+num(r.oiEff)+' · LSR '+num(r.lsrVal??r.lsr5),
   esc(label(r.vetoReason??r.reason??r.entryJournal?.reason))];
 const liquidity=sym=>{
  const mark=marks.find(x=>x.symbol===sym),r=queue.find(x=>x.symbol===sym);
  const w=[(s.liquidationTop10Context||[]).find(x=>x.symbol===sym),mark?.liquidationWave,r?.structureAudit?.liquidationWave]
    .filter(x=>finite(x?.asOfMs)&&now-x.asOfMs>=0&&now-x.asOfMs<=90000).sort((a,b)=>b.asOfMs-a.asOfMs)[0];
  const book=mark?.marketContext?.book;
  const liveBook=book?.symbol===sym&&finite(book.ts)&&now-book.ts>=0&&now-book.ts<=15000?book:null;
  const est=mark?.marketContext?.estimated;
  const estimated=est?.mode==='ESTIMATED_OI_REGIONS'&&finite(est.ts)&&now-est.ts>=0&&now-est.ts<=900000?est:null;
  const target=mark?.liquidityTarget,below=mark?.liquidityBelow;
  const sample=mark?.forcedSample;
  const windows=w?.coverage||(sample?.source==='USD_M_FORCE_ORDER_SAMPLE'&&finite(sample.ts)&&now-sample.ts>=0&&now-sample.ts<=90000?sample.windows:[]);
  return [ '<b>🧲 '+esc(sym)+' · LIQUIDEZ</b>',
    'Referência acima: '+(target?.price?px(target.price)+' · '+esc(target.source):'sem alvo observado recente'),
    'Referência abaixo: '+(below?.price?px(below.price)+' · '+esc(below.source):'sem alvo observado recente'),
    w?'Contexto: '+esc(STAGE[w.stage]||w.stage):'Liquidações: contexto recente indisponível',
    ...(Array.isArray(windows)?windows.slice(0,3).map(x=>num(x.minutes,0)+'m · cobertura '+num(x.coverageSec,0)+'s · shorts US$ '+num(x.shortsUsd,0)+' / longs US$ '+num(x.longsUsd,0)):[]),
    ...(w?.positioning?.native?['OI contratos (15m): '+pct(w.positioning.native.oiDeltaPct)+' · LSR Δ '+pct(w.positioning.native.lsrDeltaPct)]:[]),
    ...(w?.regions||[]).slice(0,3).map(x=>esc(x.tf)+' '+px(x.level)+' · amostra US$ '+num(x.sampledUsd,0)),
    ...(liveBook?['Livro visível '+esc(liveBook.source)+' · '+localTime(liveBook.ts),
       ...(liveBook.asks||[]).slice(0,2).map(x=>'ASK '+px(x.largestPrice)+' · US$ '+num(x.usd,0)),
       ...(liveBook.bids||[]).slice(0,2).map(x=>'BID '+px(x.largestPrice)+' · US$ '+num(x.usd,0))]:['Livro recente indisponível nesta consulta.']),
    ...(estimated?['Regiões estimadas OI (não são ordens): '+[...(estimated.upper||[]).slice(0,2),...(estimated.lower||[]).slice(0,2)].map(x=>esc(x.tf)+' '+px(x.price)).join(' · ')]:[]),
    'Feed amostral: ausência de eventos não significa ausência de liquidações.'
  ];
 };
 switch(q.command){
 case 'status':
 out=['<b>ENCRYPTOS • STATUS PAPER</b>',s.botActive===true&&s.paused===false?'🟢 Entradas habilitadas':'🟠 Entradas não confirmadas como habilitadas',
  ready?'Ledger confirmado · '+a.openCount+' aberta(s)':'Ledger indisponível',
  'Saldo realizado: '+money(a?.equityUsd,fx),'Banca inicial: '+money(a?.initialEquityUsd,fx),
  'Margem máx. '+pct(c.paperMarginPct)+' · perda na margem '+pct(c.paperLossRoePct),
  'BTC: '+esc(s.btcRegime?.label||'indisponível'),'WebSocket: '+(finite(s.paperUsdmStream?.lastEventAt)&&now-s.paperUsdmStream.lastEventAt<=90000?'recebendo':'sem confirmação recente')];break;
 case 'radar':
 out=['<b>📡 RADAR • AVALIAÇÕES DO CICLO</b>',...(queue.length?queue.slice(0,5).map((r,i)=>['<b>'+(i+1)+'. '+esc(r.symbol)+'</b> · '+decision(r),...facts(r)].join('\n')):['Nenhuma avaliação publicada neste ciclo.'])];break;
 case 'posicoes':
 out=['<b>📂 POSIÇÕES PAPER</b>',...(!ready?['Ledger indisponível.']:opens.length?opens.slice(0,12).map(position):['Nenhuma posição aberta confirmada.']),ready&&opens.length>12?'Exibindo 12 de '+opens.length:''];break;
 case 'hoje': {
  const closed=Array.isArray(s.todayClosed)?s.todayClosed:null;
  const known=closed?.filter(x=>finite(x.netUsd))||[];
  out=['<b>📒 FECHAMENTOS • HOJE (BRT)</b>',!ready||!closed?'Histórico canônico indisponível.':closed.length?closed.length+' fechamento(s) · '+(known.length===closed.length?'resultado total ':'resultado conhecido (parcial) ')+money(known.reduce((v,x)=>v+Number(x.netUsd),0),fx):'Nenhum fechamento registrado hoje nesta sessão.',
  ...(ready&&closed?closed.slice(0,8).map(x=>esc(x.symbol)+' · '+localTime(x.closedAt)+' · '+money(x.netUsd,fx)+' · '+esc(label(x.reason))):[]),
  closed&&known.length!==closed.length?'Há fechamentos sem resultado verificável.':'','Saldo realizado da sessão: '+money(a?.equityUsd,fx),'Resultado das operações fechadas, não inclui P&L aberto.'];break;
 }
 case 'vetos':
 out=['<b>🛡️ ESPERAS E VETOS RECENTES</b>',...recent.filter(x=>x.verdict==='VETOED'||x.verdict==='SKIPPED').slice(0,8).map(x=>esc(x.symbol)+' · '+localTime(x.ts)+' · '+esc(label(x.reason)))];if(out.length===1)out.push('Nenhum veto recente publicado.');break;
 case 'moeda': {
  if(!q.symbol)return 'Use /moeda SKYAI (ou outro símbolo).';
  const r=queue.find(x=>x.symbol===q.symbol),p=opens.find(x=>x.symbol===q.symbol),prior=recent.find(x=>x.symbol===q.symbol);
  out=['<b>🔍 '+esc(q.symbol)+' • CONTEXTO</b>',...(p?[position(p)]:[]),...(r?[decision(r),...facts(r)]:prior?['Última decisão: '+localTime(prior.ts),...facts(prior)]:['Sem análise neste ciclo; não é sinal de entrada.']),timeline(q.symbol),...(r?.structureAudit?.e3RefinementShadow?['E3 observação (SHADOW): '+esc(r.structureAudit.e3RefinementShadow.state)+' · '+esc((r.structureAudit.e3RefinementShadow.reasons||[]).join(' / ')||'sem armadilha específica')]:[]),...liquidity(q.symbol).slice(1)];break;
 }
 case 'liquidez':if(!q.symbol)return 'Use /liquidez SKYAI (ou outro símbolo).';out=liquidity(q.symbol);break;
 case 'surf': {
  if(!ready){out=['<b>🌊 SURF PAPER</b>','Ledger indisponível.'];break;}
  const selected=q.symbol?opens.filter(x=>x.symbol===q.symbol):opens;
  out=['<b>🌊 SURF PAPER · POSIÇÕES ABERTAS</b>',...(selected.length?selected.slice(0,6).map(p=>{
   const mark=marks.find(x=>x.symbol===p.symbol), trail=(s.paperStructuralSurf||[]).find(x=>x.symbol===p.symbol);
   const f=mark?.fundingDiary;
   return [position(p),'MFE observado (preço): '+pct(mark?.mfePct)+' · etapa parcial '+num(mark?.partialStage,0),
    'Estrutura '+esc(trail?.macro?.shadow?.state||mark?.macro?.shadow?.state||'indisponível')+' · TF '+esc(trail?.macro?.shadow?.tf||'—'),
    ...(trail?.adaptiveBe||mark?.adaptiveBe?['0x0 adaptativo '+esc((trail?.adaptiveBe||mark?.adaptiveBe).mode)+' · '+esc((trail?.adaptiveBe||mark?.adaptiveBe).reason)]:[]),
    ...(trail?.coverage?.state==='HISTORY_GAP'||mark?.surfCoverage?.state==='HISTORY_GAP'?['⚠️ Histórico de condução com lacuna não resolvida; preços antigos não são fills.']:[]),
    'Referência acima '+px(mark?.liquidityTarget?.price)+' · abaixo '+px(mark?.liquidityBelow?.price),
    'Funding em diário: '+(f?.events?.length?money(f.observedNetUsd,fx)+' · não contabilizado no saldo':'sem evento verificável'),chart(p.symbol)].join('\n');
  }):['Nenhuma posição aberta confirmada para essa consulta.']),selected.length>6?'Exibindo 6 de '+selected.length:''];break;
 }
 case 'historico': {
  const filtered=list?.filter(x=>!q.symbol||x.symbol===q.symbol);
  out=['<b>📚 HISTÓRICO · SESSÃO ATUAL PAPER</b>',!ready||!filtered?'Histórico canônico indisponível.':filtered.length?'Últimos '+Math.min(8,filtered.length)+' de '+filtered.length+' registros disponíveis nesta consulta.':'Nenhuma operação fechada nesta sessão para essa consulta.',
   ...(ready&&filtered?filtered.slice(0,8).map(x=>['<b>'+esc(x.symbol)+' · '+esc(x.setup||'—')+' · '+esc(x.tf||'—')+'</b> · '+localDate(x.closedAt),
    'Entrada '+px(x.entry)+' → saída '+px(x.exit)+' · '+money(x.netUsd,fx)+' · ROE '+pct(x.roePct),
    'MFE '+pct(x.mfePct)+' · MAE '+pct(x.maePct)+' · '+esc(label(x.reason))].join('\n')):[]),
   s.sessionHistory?.truncated?'Consulta limitada aos 150 últimos fechamentos; histórico original preservado.':'','Não mistura a banca anterior.'];break;
 }
 case 'performance': {
  const summary=s.sessionHistory?.summary;
  out=['<b>📊 PERFORMANCE · SESSÃO ATUAL</b>',ready&&summary?summary.n+' fechadas · '+summary.wins+' positivas / '+summary.losses+' negativas / '+summary.zeros+' 0x0 · '+summary.unknown+' sem valor verificável':'Histórico indisponível.',
   ...(ready&&summary?Object.entries(summary.bySetup).map(([k,v])=>esc(k)+' · '+v.n+' trades · '+v.wins+' positivos · '+money(v.known?v.netUsd:null,fx)):[]),
   'Resultado das fechadas: '+(ready&&summary&&summary.known?money(summary.netUsd,fx):'—'),
   'Saldo realizado da sessão: '+money(a?.equityUsd,fx),'Amostra PAPER, não previsão.'];break;
 }
 case 'macro': {
  if(!q.symbol)return 'Use /macro SKYAI ou /macro BTC.';
  const ctx=timelineContext(q.symbol),r=detailsFor(q.symbol),states=r?.structureAudit?.contextV1?.structure||{};
  out=['<b>🧭 MACRO &amp; MICRO · '+esc(q.symbol)+'</b>',ctx?'Contexto '+esc(ctx.phase)+' · leitura '+localTime(ctx.observedAt):'Timeline recente indisponível.',
   ...['1m','5m','15m','1h','4h','1D','1W'].map(tf=>{
    const f=ctx?.frames?.[tf],st=states[tf==='1D'?'1d':tf];
    return '<b>'+tf+'</b> · '+(f?.liveStatus==='OBSERVED'?'EMA '+dir(f.liveEma)+' | OI '+dir(f.oiTrend)+' | LSR '+dir(f.lsrTrend)+' | Range '+num(f.rangeLevel,0)+' | BTC '+dir(f.relativeBtc):'dados ao vivo indisponíveis')+
       (st?' · estrutura '+esc(st):'')+' · histórico '+(f?num(f.historicalSamples,0)+' amostras':'—');
   }),chart(q.symbol)];break;
 }
 case 'btc': {
  const b=s.btcRegime;
  out=['<b>₿ BTC MESTRE · REGIME</b>',b?esc(b.label)+' · reset '+(b.inAnyReset===true?'sim':b.inAnyReset===false?'não':'não confirmado'):'Contexto BTC indisponível.',
   'RSI 15m '+num(b?.rsi15m,1)+' · 1h '+num(b?.rsi1h,1)+' · 4h '+num(b?.rsi4h,1),
   ...(b?.bots||[]).slice(0,8).map(x=>esc(x.id)+' · '+(x.allowed===true?'🟢':x.allowed===false?'🔴':'⚪')+' '+esc(x.statusLabel||x.name)),chart('BTCUSDT')];break;
 }
 case 'risco': {
  const risk=s.queryRisk||{},r=q.symbol?detailsFor(q.symbol):null,p=r?.plan?.structuralRisk,z=r?.plan?.sizingSnapshot,lot=r?.structureAudit?.lotMinimumShadow;
  out=['<b>⚖️ RISCO · PAPER</b>','Política '+esc(c.paperRiskPolicy||'indisponível'),
   'Saldo realizado '+money(a?.equityUsd,fx)+' · margem restante comprometida '+money(a?.marginUsd,fx),
   'Margem por nova entrada '+pct(c.paperMarginPct)+' · perda máx. na margem '+pct(c.paperLossRoePct)+' · perda máx. banca '+pct(risk.accountRiskPct),
   'Teto alavancagem '+num(c.leverageCap,0)+'x · stop estrutural '+(c.paperRiskPolicy==='STRUCTURAL_MARGIN_V2'?'sem teto fixo de distância':'política legada ou indisponível'),
   ...(q.symbol?[r?esc(q.symbol)+' · '+decision(r):'Sem plano recente para '+esc(q.symbol),p?'Stop '+px(p.stop)+' · distância '+pct(p.stopDistPct)+' · valor estrutural':'Stop estrutural não confirmado',z?'Margem planejada '+money(z.plannedMarginUsd,fx)+' · perda estimada '+money(z.plannedMaxLossUsd,fx):'Dimensionamento não confirmado',r?esc(label(r.vetoReason||r.reason||r.entryJournal?.reason)):'']:[]),
   ...(lot?['SHADOW · não executável: planejado '+num(lot.planned?.notionalUsd,4)+' USDT / mínimo '+num(lot.minimum?.notionalUsd,4)+' USDT',
    'Margem máxima '+money(lot.marginLimitUsd,fx)+' · margem mínima exigida '+money(lot.minimum?.marginUsd,fx)+' · perda estimada no lote mínimo '+money(lot.minimum?.estimatedLossUsd,fx)]:[]),
   'Lote mínimo USD-M e risco financeiro continuam obrigatórios. Posições antigas mantêm seu plano.'];break;
 }
 case 'motor': {
  const k=s.paperUsdmStream||{},t=s.timelineNativeContext||{},h=s.timelineHistoryQueue||{},m=s.paperSurfMarket||{},tg=s.telegramQuery||{};
  const diary=s.paperDecisionDiary,notices=s.paperExitNotices,latency=s.paperCycleLatency,pulse=s.paperMarketPulse;
  const pulseLabels={BROAD_EXPANSION:'Expansão ampla',COOLING_AFTER_BREADTH:'Desaceleração coletiva',ROTATION:'Rotação',SELECTIVE_EXPANSION:'Expansão seletiva',SELECTIVE_SPIKE:'Pico isolado',QUIET:'Mercado quieto'};
  const pulseFresh=pulse?.status==='OBSERVED'&&Number.isSafeInteger(pulse.observedAt)&&now>=pulse.observedAt&&now-pulse.observedAt<=8*60000;
  const cov=Object.values(s.scanCoverage?.bySymbol||{}),counts={};for(const x of cov)counts[x.status]=(counts[x.status]||0)+1;
  out=['<b>🛠️ DIAGNÓSTICO · MOTOR PAPER</b>','Ledger '+(ready?'confirmado':'indisponível')+' · WS '+esc(k.state||'indisponível')+' · última recepção '+localTime(k.lastEventAt),
   'Universo eAssets '+num(k.nativeSymbols,0)+' · timeline '+esc(t.status||'—')+' · '+num(t.symbols,0)+' moedas',
   ...['1m','5m','15m','1h','4h','1d'].map(tf=>tf+' · janelas prontas '+num(k.historyByTf?.[tf]?.ready,0)+'/'+num(k.historyByTf?.[tf]?.target,0)),
   'Histórico REST: '+esc(k.history5m?.rest||'não informado')+' · importação autorizada pendente '+num((h.rows||[]).filter(x=>x.status==='WAIT_AUTHORIZED_IMPORT').length,0),
   'Livro '+(m.depthConnected===true?'conectado':'sem confirmação')+' · liquidações '+(m.forceConnected===true?'conectadas':'sem confirmação'),
   'Telegram: menu '+esc(tg.menu||'não confirmado')+' · última consulta '+localTime(tg.lastPollAt),
   'Triagem: '+(Object.entries(counts).map(([x,n])=>esc(x)+' '+n).join(' · ')||'sem contagem publicada'),
   ...(pulseFresh?['🌐 Mercado coletivo · '+esc(pulseLabels[pulse.state]||pulse.state)+' · SHADOW (sem veto)',
    'USD-M 24h · '+num(pulse.observed,0)+' contratos · '+esc(pulse.transport||'ticker')+(pulse.rosterFreshness==='CACHED'?' · catálogo em cache':'')+' · '+num(pulse.close20,0)+' acima de +20% · '+num(pulse.close30,0)+' acima de +30% · altas '+pct(pulse.positivePct),
    'Maior expansão '+esc(pulse.topHigh?.symbol||'—')+' '+pct(pulse.topHigh?.pct)+' · mega ≥150% '+num(pulse.openHigh150,0)+' · '+localTime(pulse.observedAt)]
   :pulse?['🌐 Mercado coletivo · dados indisponíveis ou desatualizados (sem veto)']:[]),
   ...(notices?['Avisos PAPER · '+num(notices.pending,0)+' pendentes · '+num(notices.sent,0)+' confirmados · '+num(notices.failed+notices.unknown+notices.dropped,0)+' sem confirmação/descartes']:[]),
   ...(latency?['Latência · leitura '+num(latency.beforePositionManagementMs,0)+' ms · posições '+num(latency.positionManagementMs,0)+' ms · entradas '+num(latency.entryEvaluationMs,0)+' ms · Telegram entrada '+num(latency.entryNoticeMs,0)+' ms']:[]),
   ...(diary?['Diário de decisões · '+(diary.ready?'ativo':'carregando')+' · '+num(diary.lastSeq,0)+' sequência · '+num(diary.pending,0)+' pendentes · '+num(diary.dropped,0)+' descartes'+(diary.lastError?' · '+esc(diary.lastError):'')]:[])];break;
 }
 case 'ml': {
  const m=s.agentLearning,cohorts=Object.entries(m?.cohorts||{}).slice(0,12);
  out=['<b>🧬 APRENDIZADO · AGENTES</b>',m?'Modo '+esc(m.mode)+' · '+num(m.samples,0)+' amostras de entradas fechadas · '+num(m.roles?.length,0)+' agentes':'Aprendizado indisponível.',
   ...cohorts.map(([k,v])=>esc(k)+' · '+num(v.metrics?.profit?.n,0)+' amostras · '+num(v.metrics?.profit?.yes,0)+' positivas · '+num(v.metrics?.profit?.tested,0)+' avaliadas OOS · surf '+num(v.metrics?.surf?.yes,0)),
   'Treinamento de observação; não substitui a decisão original nem promete assertividade.'];break;
 }
 case 'reentradas': {
  const watches=Object.values(s.paperReentryWatch||{}).filter(x=>!q.symbol||x.symbol===q.symbol);
  out=['<b>🔄 RETOMADAS MONITORADAS</b>',...(watches.length?watches.slice(0,10).map(w=>esc(w.symbol)+' · '+esc(w.status)+' · nível '+px(w.level||w.reclaimHigh)+' · fundo '+px(w.defendedLow||w.floor)+' · '+esc(w.route||w.kind)) : ['Nenhuma retomada publicada para esta consulta.']),
   'Monitoramento não equivale a ordem ou gatilho confirmado.'];break;
 }
 case 'grafico':if(!q.symbol)return 'Use /grafico SKYAI (ou outro símbolo).';out=['<b>'+esc(q.symbol)+' · ABRIR TERMINAL</b>',chart(q.symbol)];break;
 default:return menu();
 }
 const pages=out.filter(Boolean);let text='';
 for(const section of pages){const next=text?(text+'\n\n'+section):section;if(next.length+nowLabel.length>3700){text+='\n\n<i>Mais detalhes no Desk ou por moeda.</i>';break;}text=next;}
 return text+nowLabel;
}
function projectSessionHistory(positions,session){
 if(!positions||!session?.id)return null;
 const rows=Object.values(positions).filter(x=>x.status==='CLOSED'&&x.paperSessionId===session.id&&finite(x.closedAt)).map(x=>{
   const r=x.closeRecord||{},h=r.history||{},p=r.snapshot||x.snapshot||{};
   return {symbol:x.symbol,closedAt:x.closedAt,netUsd:finite(r.netUsd)?Number(r.netUsd):null,reason:r.reason,
    setup:h.strategyKey||p.strategyKey||'—',tf:h.tf||p.tf||'—',entry:finite(h.entry??p.entry??x.entry)?Number(h.entry??p.entry??x.entry):null,
    exit:finite(r.exit)?Number(r.exit):null,roePct:finite(r.roePct)?Number(r.roePct):null,mfePct:finite(h.mfePct??p.mfePct)?Number(h.mfePct??p.mfePct):null,
    maePct:finite(h.maePct??p.maePct)?Number(h.maePct??p.maePct):null};
 }).sort((a,b)=>b.closedAt-a.closedAt);
 const summary={n:rows.length,wins:0,losses:0,zeros:0,unknown:0,known:0,netUsd:0,bySetup:{}};
 for(const x of rows){
   const key=['E1','E2','E3'].includes(x.setup)?x.setup:'OUTRO';const group=summary.bySetup[key]||={n:0,wins:0,known:0,netUsd:0};group.n++;
   if(!finite(x.netUsd)){summary.unknown++;continue;}
   summary.known++;summary.netUsd+=x.netUsd;group.known++;group.netUsd+=x.netUsd;
   if(Math.abs(x.netUsd)<.000001)summary.zeros++;else if(x.netUsd>0){summary.wins++;group.wins++;}else summary.losses++;
 }
 return {rows:rows.slice(0,150),truncated:rows.length>150,summary};
}
function projectToday(positions,session,now){
 if(!positions||!session?.id)return null;
 return Object.values(positions).filter(x=>x.status==='CLOSED'&&x.paperSessionId===session.id&&finite(x.closedAt)&&localDay(x.closedAt)===localDay(now))
   .map(x=>({symbol:x.symbol,closedAt:x.closedAt,netUsd:finite(x.closeRecord?.netUsd)?Number(x.closeRecord.netUsd):null,reason:x.closeRecord?.reason})).sort((a,b)=>b.closedAt-a.closedAt);
}
// Exact private chat only. Never infer authorization from an incoming update.
// No task altering operations, no retries on ambiguous sends, no log of token.
function createQueryPoller({chatId,request,getSnapshot,monitor=null,now=Date.now,onError=()=>{}}){
 const id=String(chatId??''),enabled=/^[1-9]\d*$/.test(id);
 let nextOffset=0,busy=false,stopped=false;
 const health={enabled,menu:'NOT_REGISTERED',lastPollAt:null,lastReplyAt:null,lastErrorCode:null,replies:0};
 const noteError=code=>{health.lastErrorCode=Number.isSafeInteger(code)?code:'TRANSPORT';};
 const status=()=>({...health});
 const started=now(),maxAge=60000;
 async function poll(){
  if(!enabled||stopped||busy)return;
  busy=true;
  try{
   const response=await request('getUpdates',{offset:nextOffset,limit:25,timeout:0,allowed_updates:['message']});
   if(!response?.ok||!Array.isArray(response.result)){noteError(response?.error_code);return;}
   health.lastPollAt=now();health.lastErrorCode=null;
   const accepted=[];
   for(const update of response.result){
    if(!Number.isSafeInteger(update.update_id)||update.update_id<nextOffset)continue;
    nextOffset=update.update_id+1;
    const m=update.message,date=Number(m?.date)*1000;
    if(m?.chat?.type!=='private'||String(m.chat.id)!==id||String(m.from?.id)!==id||m.from?.is_bot||
       !Number.isFinite(date)||date<started-maxAge||date>now()+5000||now()-date>maxAge)continue;
    const query=parse(m.text);
    if(query)accepted.push(query);
   }
   // Persist idempotent watch-list commands before acknowledgment. A crash
   // cannot silently consume an accepted ON/OFF without persisting it.
   // Read-only queries remain bounded to the most recent five.
   const selected=accepted.filter((q,i)=>['monitorar','monitorados'].includes(q.command)||i>=accepted.length-5);
   const replies=[];
   for(const query of selected){
    if(stopped)break;
    const text=['monitorar','monitorados'].includes(query.command)&&monitor?await monitor.command(query):render(query,getSnapshot(),now());
    replies.push({query,text});
   }
   if(response.result.length){const ack=await request('getUpdates',{offset:nextOffset,limit:1,timeout:0,allowed_updates:['message']});if(!ack?.ok){noteError(ack?.error_code);return;}}
   for(const {query,text} of replies){
    if(stopped)break;
    const reply=await request('sendMessage',{chat_id:id,text,parse_mode:'HTML',disable_web_page_preview:true,...(query.command==='menu'?{reply_markup:menuKeyboard}:{})});
    if(reply?.ok){health.lastReplyAt=now();health.replies++;}else noteError(reply?.error_code);
   }
  }catch(_){noteError();onError('telegram dashboard: consulta indisponível');}
  finally{busy=false;}
 }
 async function start(){
  if(!enabled||stopped)return false;
  try{const r=await request('setMyCommands',{scope:{type:'chat',chat_id:id},commands:COMMANDS.map(([command,description])=>({command,description}))});
    health.menu=r?.ok?'REGISTERED':'REJECTED';if(!r?.ok)noteError(r?.error_code);
  }catch(_){health.menu='UNAVAILABLE';noteError();}
  return true;
 }
 return {enabled,poll,start,status,stop:()=>{stopped=true;}};
}
// One summary per Brasília quarter-hour (UTC offset is a whole number of hours).
// A durable, single-slot claim is made before delivery; ambiguous sends are never
// retried. The singleton worker owns the claim; no strategy/ledger writes.
const POSITION_REPORT_MS=15*60*1000;
function renderPositionReport(s,now=Date.now()){
 const a=s?.paperLedger?.summary;
 if(!finite(s?.ts)||now<s.ts||now-s.ts>90000||s.paperLedger?.ready!==true||
    s.paperLedger?.migrationsReady!==true||!Array.isArray(a?.open))return null;
 const fx=a.paperSession?.brlPerUsd,marks=Array.isArray(s.paperPositionMarks)?s.paperPositionMarks:[];
 const rows=a.open.map(p=>{
  const mark=marks.find(m=>m.symbol===p.symbol&&m.side===p.side&&finite(m.entry)&&Number(m.entry)===Number(p.entry));
  const fresh=finite(mark?.ts)&&now>=mark.ts&&now-mark.ts<=90000&&mark.surfData==='USD_M_VERIFIED';
  const roe=fresh&&finite(mark.roePct)?pct(mark.roePct):'indisponível';
  return '<b>'+esc(p.symbol)+' · '+esc(p.side)+' '+num(p.leverage,0)+'x</b>\n'+
   'ROE estimado '+(fresh&&finite(mark.roePct)&&Number(mark.roePct)>0?'+':'')+roe+
   ' · restante '+pct(finite(p.remainingFraction)?p.remainingFraction*100:null)+'\n'+
   'Entrada '+px(p.entry)+' · stop '+px(p.stop)+
   (fresh&&finite(mark.liquidityTarget?.price)?' · ref. acima '+px(mark.liquidityTarget.price):'');
 });
 const header='<b>📊 ENCRYPTOS • PAPER | ATUALIZAÇÃO 15M</b>\n'+
   localTime(s.ts)+' BRT · '+a.open.length+' posição(ões) aberta(s)\n'+
   'Saldo realizado '+money(a.equityUsd,fx)+' · margem comprometida '+money(a.marginUsd,fx);
 const footer='\n\n<i>ROE estimado: somente marcas USD-M recentes. Saldo não inclui P&L aberto.</i>\n/posicoes · /surf · /hoje';
 let body=header,shown=0;
 for(const row of rows){if(body.length+row.length+footer.length>3650)break;body+='\n\n'+row;shown++;}
 if(!rows.length)body+='\n\nNenhuma posição aberta confirmada.';
 if(shown<rows.length)body+='\n\nMais '+(rows.length-shown)+' no Desk ou /posicoes.';
 return body+footer;
}
function createPositionReporter({chatId,request,getSnapshot,claimSlot,now=Date.now,onError=()=>{}}){
 const id=String(chatId??''),enabled=/^[1-9]\d*$/.test(id);
 let busy=false,stopped=false,lastSlot=-1;
 const health={enabled,intervalMinutes:15,lastAttemptAt:null,lastSentAt:null,lastSlot:null,status:'WAITING_FRESH_SNAPSHOT'};
 async function tick(){
  if(!enabled||stopped||busy)return;
  const at=now(),slot=Math.floor(at/POSITION_REPORT_MS);
  if(slot<=lastSlot)return;
  const makeText=()=>renderPositionReport(getSnapshot(),now());
  if(!makeText())return;
  busy=true;
  try{
   // No catch-up flood: only the current quarter is eligible.
   const claimed=await claimSlot(slot,at);
   lastSlot=slot;
   health.lastSlot=slot;
   if(!claimed){health.status='ALREADY_CLAIMED';return;}
   health.lastAttemptAt=now();
   if(stopped||Math.floor(now()/POSITION_REPORT_MS)!==slot){health.status='SLOT_EXPIRED';return;}
   const body=makeText();
   if(!body){health.status='SNAPSHOT_EXPIRED';return;}
   const r=await request('sendMessage',{chat_id:id,text:body,parse_mode:'HTML',disable_web_page_preview:true});
   if(r?.ok===true){health.status='SENT';health.lastSentAt=now();}
   else health.status='DELIVERY_REJECTED';
  }catch(_){lastSlot=slot;health.status='CLAIM_OR_DELIVERY_UNAVAILABLE';onError('telegram position report: entrega não confirmada');}
  finally{busy=false;}
 }
 return {enabled,tick,status:()=>({...health}),stop:()=>{stopped=true;}};
}
module.exports={COMMANDS,parse,render,projectToday,projectSessionHistory,createQueryPoller,renderPositionReport,createPositionReporter,money};
