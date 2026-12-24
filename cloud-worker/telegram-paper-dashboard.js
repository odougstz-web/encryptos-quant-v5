'use strict';
// Read-only console over the last published worker snapshot. No strategy,
// ledger mutation, extra Firebase reads or orders are reachable from commands.
const COMMANDS=[
 ['menu','Menu de consultas'],['radar','Oportunidades avaliadas'],['posicoes','Posições PAPER abertas'],
 ['hoje','Fechamentos de hoje (Brasília)'],['moeda','Análise de uma moeda: /moeda SKYAI'],
 ['liquidez','Liquidez observada: /liquidez SKYAI'],['vetos','Últimos motivos de espera e veto'],['status','Bot e dados']
];
const esc=x=>String(x??'—').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const finite=x=>x!==null&&x!==undefined&&x!==''&&Number.isFinite(Number(x));
const num=(x,n=2)=>finite(x)?Number(x).toLocaleString('pt-BR',{maximumFractionDigits:n,minimumFractionDigits:n}):'—';
const pct=x=>finite(x)?num(x)+'%':'—';
const px=x=>finite(x)?'$'+Number(x).toFixed(8).replace(/0+$/,'').replace(/\.$/,''):'—';
const localTime=ts=>finite(ts)?new Date(ts).toLocaleTimeString('pt-BR',{timeZone:'America/Sao_Paulo',hour12:false}):'—';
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
const menu=()=>['<b>ENCRYPTOS • CENTRAL PAPER</b>','Apenas consulta. As operações continuam sob o controle do Desk.',...COMMANDS.map(([c,d])=>'/'+c+' · '+d),'/start · abrir menu'].join('\n');
function parse(text){
 const m=String(text??'').trim().match(/^\/([a-z_]+)(?:@[a-zA-Z0-9_]+)?(?:\s+([a-zA-Z0-9]{1,24}))?$/i);
 if(!m)return null;
 const c=m[1].toLowerCase(),command=({start:'menu',help:'menu',top:'radar',analise:'moeda',liq:'liquidez',saldo:'status'})[c]||c;
 if(!COMMANDS.some(([x])=>x===command))return null;
 if(m[2]&&!['moeda','liquidez'].includes(command))return null;
 return {command,symbol:symbolOf(m[2])};
}
function render(q,s,now=Date.now()){
 if(!q||q.command==='menu')return menu();
 if(!s||!finite(s.ts)||now<s.ts||now-s.ts>90000)return '<b>ENCRYPTOS • PAPER</b>\n⚠️ Ciclo recente indisponível. Tente novamente em instantes.';
 const a=s.paperLedger?.summary,fx=a?.paperSession?.brlPerUsd, ready=s.paperLedger?.ready===true&&s.paperLedger?.migrationsReady===true&&!!a;
 const c=s.activeConfig||{}, queue=Array.isArray(s.scannedQueue)?s.scannedQueue:[], nowLabel='\n<i>Ciclo '+esc(s.cycle)+' · '+localTime(s.ts)+' BRT · v'+esc(s.version)+'</i>';
 let out=[];
 const recent=Array.isArray(s.recentDecisions)?s.recentDecisions:[];
 const opens=ready&&Array.isArray(a.open)?a.open:[];
 const marks=Array.isArray(s.paperPositionMarks)?s.paperPositionMarks:[];
 const decision=r=>r?.entryJournal?.ledgerConfirmed===true?'ABERTURA CONFIRMADA':r?.verdict==='APPROVED'?'QUALIFICADO · não é abertura':r?.monitoringState==='ARMING'?'ARMANDO':r?.verdict==='VETOED'?'AGUARDANDO / VETADO':'EM AVALIAÇÃO';
 const position=p=>{const mark=marks.find(x=>x.symbol===p.symbol&&x.side===p.side);
  return ['<b>'+esc(p.symbol)+' · '+esc(p.side)+' '+num(p.leverage,0)+'x</b>',
    'Entrada '+px(p.entry)+' · Stop '+px(p.stop),
    'Margem '+money(p.marginUsd,fx)+' · Restante '+pct(finite(p.remainingFraction)?p.remainingFraction*100:null),
    'Último ROE estimado: '+pct(mark?.roePct)+(mark?.surfData==='USD_M_VERIFIED'?' · feed verificado':' · última marca, não cotação confirmada')].join('\n');};
 const timeline=sym=>{
  const context=[...(s.timelineOpenContext||[]),...(s.timelineTop5Context||[]),...(s.timelinePanelContext||[])].find(x=>x.symbol===sym);
  if(!context?.frames)return 'EMA Trend multi-TF: sem observação recente.';
  const map={POSITIVE:'↑',NEGATIVE:'↓',NEUTRAL:'·'};
  return 'EMA Trend · '+['1m','5m','15m','1h','4h','1D'].map(tf=>{
    const f=context.frames[tf];return tf+' '+(f?.liveStatus==='OBSERVED'?map[f.liveEma]||'—':'—');
  }).join(' | ');
 };
 const facts=r=>[esc(r.strategyKey||r.setup||'—')+' · '+esc(r.tf||'—')+' · Score '+num(r.score,0),
   'Preço '+px(r.price??r.entry)+' · OI Trend '+num(r.oiEff)+' · LSR '+num(r.lsrVal??r.lsr5),
   esc(label(r.vetoReason??r.reason??r.entryJournal?.reason))];
 const liquidity=sym=>{
  const mark=marks.find(x=>x.symbol===sym),r=queue.find(x=>x.symbol===sym);
  const wave=(s.liquidationTop10Context||[]).find(x=>x.symbol===sym)||mark?.liquidationWave||r?.structureAudit?.liquidationWave;
  const w=finite(wave?.asOfMs)&&now-wave.asOfMs>=0&&now-wave.asOfMs<=90000?wave:null;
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
  out=['<b>🔍 '+esc(q.symbol)+' • CONTEXTO</b>',...(p?[position(p)]:[]),...(r?[decision(r),...facts(r)]:prior?['Última decisão: '+localTime(prior.ts),...facts(prior)]:['Sem análise neste ciclo; não é sinal de entrada.']),timeline(q.symbol),...liquidity(q.symbol).slice(1)];break;
 }
 case 'liquidez':if(!q.symbol)return 'Use /liquidez SKYAI (ou outro símbolo).';out=liquidity(q.symbol);break;
 default:return menu();
 }
 return out.filter(Boolean).join('\n\n')+nowLabel;
}
function projectToday(positions,session,now){
 if(!positions||!session?.id)return null;
 return Object.values(positions).filter(x=>x.status==='CLOSED'&&x.paperSessionId===session.id&&finite(x.closedAt)&&localDay(x.closedAt)===localDay(now))
   .map(x=>({symbol:x.symbol,closedAt:x.closedAt,netUsd:finite(x.closeRecord?.netUsd)?Number(x.closeRecord.netUsd):null,reason:x.closeRecord?.reason})).sort((a,b)=>b.closedAt-a.closedAt);
}
// Exact private chat only. Never infer authorization from an incoming update.
// No task altering operations, no retries on ambiguous sends, no log of token.
function createQueryPoller({chatId,request,getSnapshot,now=Date.now,onError=()=>{}}){
 const id=String(chatId??''),enabled=/^[1-9]\d*$/.test(id);
 let nextOffset=0,busy=false,stopped=false;
 const started=now(),maxAge=60000;
 async function poll(){
  if(!enabled||stopped||busy)return;
  busy=true;
  try{
   const response=await request('getUpdates',{offset:nextOffset,limit:25,timeout:0,allowed_updates:['message']});
   if(!response?.ok||!Array.isArray(response.result))return;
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
   // Bounded per poll. Advance the offset before any read-only replies, so
   // restarting or a transport failure cannot resend a stale command batch.
   if(response.result.length){const ack=await request('getUpdates',{offset:nextOffset,limit:1,timeout:0,allowed_updates:['message']});if(!ack?.ok)return;}
   for(const query of accepted.slice(-5)){
    if(stopped)break;
    await request('sendMessage',{chat_id:id,text:render(query,getSnapshot(),now()),parse_mode:'HTML',disable_web_page_preview:true});
   }
  }catch(_){onError('telegram dashboard: consulta indisponível');}
  finally{busy=false;}
 }
 async function start(){
  if(!enabled||stopped)return false;
  try{await request('setMyCommands',{scope:{type:'chat',chat_id:id},commands:COMMANDS.map(([command,description])=>({command,description}))});}catch(_){}
  return true;
 }
 return {enabled,poll,start,stop:()=>{stopped=true;}};
}
module.exports={COMMANDS,parse,render,projectToday,createQueryPoller,money};
