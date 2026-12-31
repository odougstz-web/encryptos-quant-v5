'use strict';
// User-selected observations, entirely separate from PAPER entries and sizing.
// No market subscriptions, order APIs, or ledger writes are added here.
const {closed,describe}=require('./paper-fractal');
const {createHash,createCipheriv,createDecipheriv,randomBytes}=require('node:crypto');
const MAX=15, FRESH=45000, GAP=180000, TFS=['5m','15m','1h'];
const validSymbol=s=>typeof s==='string'&&/^[A-Z0-9]{1,25}USDT$/.test(s);
const esc=x=>String(x??'—').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const price=x=>Number.isFinite(x)?'$'+x.toFixed(8).replace(/0+$/,'').replace(/\.$/,''):'—';
const time=t=>new Date(t).toLocaleTimeString('pt-BR',{timeZone:'America/Sao_Paulo',hour12:false});
const fresh=(ts,now,age=FRESH)=>Number.isSafeInteger(ts)&&now>=ts&&now-ts<=age;
const chart=s=>'<a href="https://odougstz-web.github.io/encryptos-quant-v5/chart.html?symbol='+s+'">Gráfico</a>';
const instructions='Use /monitorar ENJUSDT on · /monitorar ENJUSDT off · /monitorados. Somente avisos do painel, sem ordens.';
function parseMonitor(text){
  const clean=String(text??'').trim();
  if(/^\/?monitorados(?:@[a-z0-9_]+)?$/i.test(clean)||/^\/?monitorar(?:@[a-z0-9_]+)?$/i.test(clean))return {command:'monitorados'};
  const m=clean.match(/^\/?monitorar(?:@[a-z0-9_]+)?\s+([a-z0-9]{1,25})\s+(on|off)$/i);
  if(!m)return null;
  const s=m[1].toUpperCase(),symbol=s.endsWith('USDT')?s:s+'USDT';
  return validSymbol(symbol)?{command:'monitorar',symbol,action:m[2].toLowerCase()}:null;
}
function projected(snapshot,symbol,stream,now){
  if(!fresh(snapshot?.ts,now)||snapshot.timelineNativeContext?.status!=='OBSERVED'||!fresh(snapshot.timelineNativeContext.sourceBatchMs,now))return null;
  const panel=snapshot.timelinePanelContext?.find(x=>x.symbol===symbol);
  if(!panel||!fresh(panel.observedAt,now)||!panel.frames||!['5m','15m'].some(tf=>panel.frames[tf]?.liveStatus==='OBSERVED'))return null;
  const frames={};
  for(const tf of TFS){
    const rows=closed(stream,symbol,tf,now);
    const d=describe(rows);
    if(d)frames[tf]={event:d.event,at:d.at,close:d.close,high:d.high,low:d.low,recovered:!!d.recovered};
  }
  const row=snapshot.scannedQueue?.find(x=>x.symbol===symbol);
  const wave=[snapshot.liquidationTop10Context?.find(x=>x.symbol===symbol),row?.structureAudit?.liquidationWave,row?.entryJournal?.contextV1?.liquidationWave]
    .find(x=>x?.symbol===symbol&&fresh(x.asOfMs,now)&&Array.isArray(x.coverage)&&x.coverage.some(w=>w.coverageSec>=60));
  const p=panel.frames['5m']||{},micro=panel.frames['1m']||{};
  return {frames,phase:panel.phase,transition:micro.emaTransition?.at??null,
    flow:{oi:p.oiTrend??null,lsr:p.lsrTrend??null,btc:p.relativeBtc??null,
      oiWindow:p.oiWindow?.changePct??null,ema:p.liveEma??null},
    wave:wave?{stage:wave.stage,at:wave.asOfMs,coverage:wave.coverage}:null,
    decision:row?.entryJournal?.ledgerConfirmed&&(row.entryJournal.positionId||row.positionId)?{id:row.entryJournal.positionId||row.positionId,setup:row.strategyKey,price:row.price}:null,
    sourceAt:snapshot.timelineNativeContext.sourceBatchMs};
}
const accepted=e=>['ACCEPTED','DEFENDED_RETEST'].includes(e);
function changes(prev,next,enabledAt){
  const messages=[];
  for(const tf of TFS){
    const a=prev.frames?.[tf],b=next.frames[tf];
    if(!a||!b||b.at<=a.at||b.at<=enabledAt)continue;
    let label=null;
    if(b.event==='BREAK_PENDING'&&!accepted(a.event)&&a.event!=='BREAK_PENDING'&&(tf!=='5m'||(next.flow?.oi==='UP'&&next.flow?.lsr==='DOWN'&&next.flow?.btc==='UP')))label='Rompimento em teste (aguarda aceitação)';
    else if(accepted(b.event)&&!accepted(a.event))label=b.event==='DEFENDED_RETEST'?'Reteste defendido':'Rompimento aceito';
    else if(b.event==='INVALIDATION'&&a.event!=='INVALIDATION')label='Perda estrutural do fundo';
    else if(b.event==='FALSE_BREAK'&&a.event!=='FALSE_BREAK'&&(tf!=='5m'||accepted(a.event)||a.event==='BREAK_PENDING'))label='Rompimento devolvido / rejeição';
    else if((b.recovered&&!a.recovered)||(b.event==='SWEEP'&&a.event!=='SWEEP'&&tf!=='5m'))label='Varredura e recuperação do nível';
    if(label)messages.push('<b>'+tf+' · '+label+'</b>\nFechamento '+price(b.close)+' · teto '+price(b.high)+' · fundo '+price(b.low)+' · '+time(b.at)+' BRT');
  }
  if(next.transition&&next.transition>enabledAt&&next.transition!==prev.transition&&next.phase!==prev.phase){
    const f=next.flow;
    if(next.phase==='REVERSAL_CONTEXT_UP'&&f.btc==='UP'&&f.ema==='POSITIVE'&&f.oi==='UP'&&f.lsr==='DOWN')
      messages.push('<b>Virada compradora no painel</b>\nEMA 1m virou positiva, 5m positivo, OI ↑, LSR ↓ e força relativa BTC ↑. Contexto, não ordem.');
    if(next.phase==='REVERSAL_CONTEXT_DOWN'&&f.btc==='DOWN'&&f.ema==='NEGATIVE')
      messages.push('<b>Enfraquecimento no painel</b>\nEMA 1m virou negativa, 5m negativo e força relativa BTC ↓.');
  }
  if(next.wave&&next.wave.at>enabledAt&&prev.wave&&next.wave.stage!==prev.wave.stage){
    if(next.wave.stage==='UPPER_SWEEP_OBSERVED_ACCEPTED')messages.push('<b>Limpeza de liquidez acima + aceitação observada</b>');
    if(next.wave.stage==='REJECTION_AFTER_OBSERVED_SWEEP')messages.push('<b>Rejeição após limpeza de liquidez observada</b>');
  }
  if(next.decision?.id&&next.decision.id!==prev.decision?.id)messages.push('<b>Abertura PAPER confirmada</b> · '+esc(next.decision.setup)+' · '+price(next.decision.price));
  return messages;
}
function compact(prev,next){
  // Keep the last verified observation if a timeframe is temporarily missing;
  // preserve the last execution identity and observed liquidation stage.
  return {frames:{...(prev?.frames||{}),...next.frames},phase:next.phase,transition:next.transition||prev?.transition||null,
    wave:next.wave||prev?.wave||null,decision:next.decision||prev?.decision||null};
}
function message(symbol,lines,obs){
  const direction=x=>({UP:'↑',DOWN:'↓',FLAT:'·'})[x]||'—';
  const f=obs?.flow,flow=f?'OI 5m '+direction(f.oi)+' · LSR '+direction(f.lsr)+' · força BTC '+direction(f.btc):'';
  const levels=['15m','1h'].filter(tf=>obs?.frames?.[tf]).map(tf=>tf+': teto '+price(obs.frames[tf].high)+' / fundo '+price(obs.frames[tf].low)).join(' · ');
  return ['<b>🔔 MONITOR · '+symbol+'</b>',...lines,flow,levels,chart(symbol),'Apenas contexto observado, sem ordem real.'].filter(Boolean).join('\n\n');
}
function createSymbolMonitor({read,write,send,getSnapshot,getStream=()=>null,now=Date.now,onError=()=>{}}){
  let state=null,chain=Promise.resolve(),busy=false,stopped=false;
  const health={ready:false,mode:'ALERT_ONLY',active:0,sent:0,failed:0,lastError:null};
  const exclusive=fn=>{const task=chain.then(fn);chain=task.catch(()=>{});return task;};
  async function load(){
    if(state)return;
    const raw=await read();
    if(raw!==null&&(!raw||raw.schema!==1||raw.monitors&&typeof raw.monitors!=='object'||Array.isArray(raw.monitors)))throw Error('INVALID_STATE');
    const monitors=raw?.monitors||{};
    if(Object.keys(monitors).length>MAX||Object.entries(monitors).some(([s,v])=>!validSymbol(s)||!Number.isSafeInteger(v?.enabledAt)))throw Error('INVALID_WATCH');
    state={schema:1,monitors};health.ready=true;health.active=Object.keys(monitors).length;
  }
  async function save(monitors){
    const next={schema:1,monitors};
    try{if(await write(next)!==true)throw Error('WRITE_UNCONFIRMED');}
    catch(e){state=null;health.ready=false;throw e;}
    state=next;health.active=Object.keys(monitors).length;
  }
  function list(){
    const items=Object.entries(state.monitors);
    return '<b>🔔 MONITORES ATIVOS ('+items.length+'/'+MAX+')</b>\n'+(items.length?items.map(([s,v])=>s+' · '+(v.coverageLost?'aguardando dados':v.baseline?'observando':'aguardando painel')).join('\n'):'Nenhum.')+'\n\n'+instructions;
  }
  function command(q){
    return exclusive(async()=>{
      if(stopped)return 'Monitor indisponível.';
      try{
        await load();
        if(q.command==='monitorados')return list();
        if(q.command!=='monitorar'||!validSymbol(q.symbol)||!['on','off'].includes(q.action))return instructions;
        const symbol=q.symbol,monitors={...state.monitors};
        if(q.action==='off'){
          if(!monitors[symbol])return symbol+' já está desligado.';
          delete monitors[symbol];await save(monitors);return '🔕 '+symbol+' desligado. Demais monitores mantidos.';
        }
        if(monitors[symbol])return '🔔 '+symbol+' já está ativo.';
        if(Object.keys(monitors).length>=MAX)return 'Limite de '+MAX+' moedas. Desligue uma com /monitorar MOEDA off.';
        const at=now(),obs=projected(getSnapshot(),symbol,getStream(),at);
        monitors[symbol]={enabledAt:at,baseline:obs?compact(null,obs):null,missingSince:obs?null:at,coverageLost:false};
        await save(monitors);
        return '🔔 '+symbol+' monitoramento ON. '+(obs?'Contexto atual registrado; aviso apenas de mudanças novas.':'Aguardando cobertura recente do painel (avisarei se ficar indisponível).')+'\n'+instructions;
      }catch(_){health.lastError='PERSISTENCE';onError('monitor: estado não confirmado');return '⚠️ Não consegui confirmar o monitoramento. Consulte /monitorados ou tente novamente.';}
    });
  }
  async function tick(){
    if(busy||stopped)return;
    busy=true;
    try{await exclusive(async()=>{
      if(stopped)return;
      await load();const snapshot=getSnapshot(),at=now();
      let dirty=false;const updated={...state.monitors},notices=[];
      for(const [symbol,r] of Object.entries(state.monitors)){
        const obs=projected(snapshot,symbol,getStream(),at);
        let n={...r};let lines=[];
        if(!obs){
          if(!n.missingSince)n.missingSince=at;
          if(at-n.missingSince>=GAP&&!n.coverageLost){n.coverageLost=true;lines=['Cobertura recente indisponível. O monitor continua ligado e aguarda o painel; nenhum sinal será inventado.'];}
        }else{
          if(n.coverageLost)lines.push('Cobertura do painel restabelecida.');
          // Rebaseline after long outages; tolerate a single short collection gap.
          if(n.baseline&&!n.coverageLost&&(!n.missingSince||at-n.missingSince<90000))lines.push(...changes(n.baseline,obs,n.enabledAt));
          n.baseline=compact(n.baseline,obs);n.missingSince=null;n.coverageLost=false;
        }
        if(JSON.stringify(n)!==JSON.stringify(r)){dirty=true;updated[symbol]=n;}
        if(lines.length)notices.push({symbol,text:message(symbol,lines,obs),coverageOnly:!obs});
      }
      // Claim all transitions before send. A worker restart cannot replay them;
      // ambiguous sends are not retried. The command and tick use the same lock.
      if(dirty)await save(updated);
      // Pack updates by symbol into a few bounded Telegram messages rather
      // than blocking later watches behind a long sequence of network sends.
      let batch='';
      const flush=async()=>{
        if(!batch||stopped)return;
        const text=batch;batch='';
        try{if((await send(text))?.ok===true)health.sent++;else health.failed++;}
        catch{health.failed++;}
      };
      for(const notice of notices){
        if(stopped||!state?.monitors[notice.symbol])continue;
        if(!notice.coverageOnly&&!fresh(snapshot?.ts,now(),90000)){health.failed++;continue;}
        if(batch.length+notice.text.length+2>3700)await flush();
        batch+=(batch?'\n\n':'')+notice.text;
      }
      await flush();
      health.lastError=null;
    });}catch(_){health.lastError='PERSISTENCE';onError('monitor: leitura/escrita não confirmada');}
    finally{busy=false;}
  }
  return {command,tick,stop:()=>{stopped=true;},status:()=>({...health,busy})};
}
// The existing project publishes market telemetry publicly. Encrypt private
// watch preferences at rest, with a stable key derived from the bot credential
// already held by the singleton worker. No raw watch list or token is logged.
function encryptedMonitorStore(secret,{read,write}){
  if(typeof secret!=='string'||!secret)throw Error('MONITOR_SECRET_REQUIRED');
  const key=createHash('sha256').update('encryptos-telegram-monitor-v1\0').update(secret).digest();
  return {
    async read(){
      const doc=await read();if(doc===null)return null;
      if(doc?.schema!==1||!doc.iv||!doc.tag||!doc.ciphertext)throw Error('MONITOR_ENVELOPE_INVALID');
      const iv=Buffer.from(doc.iv,'base64'),tag=Buffer.from(doc.tag,'base64'),payload=Buffer.from(doc.ciphertext,'base64');
      if(iv.length!==12||tag.length!==16||payload.length>262144)throw Error('MONITOR_ENVELOPE_INVALID');
      const decipher=createDecipheriv('aes-256-gcm',key,iv);decipher.setAuthTag(tag);
      return JSON.parse(Buffer.concat([decipher.update(payload),decipher.final()]).toString('utf8'));
    },
    async write(state){
      const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
      const payload=Buffer.concat([cipher.update(JSON.stringify(state),'utf8'),cipher.final()]);
      return write({schema:1,iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),ciphertext:payload.toString('base64')});
    }
  };
}
module.exports={parseMonitor,projected,changes,createSymbolMonitor,encryptedMonitorStore,instructions};
