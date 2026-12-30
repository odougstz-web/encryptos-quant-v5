'use strict';
// A separate notification-only projection: never reserve/open a position,
// never write the Ledger, never change the PAPER universe or ranking.
const MAX_AGE=20000, DEDUPE_MS=45*60000;
const validNumber=x=>Number.isFinite(x)&&x>0;
const escape=x=>String(x??'').replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
const num=(x,n=8)=>Number.isFinite(x)?Number(x.toPrecision(n)).toString():'—';
function selectManualCandidate({funnel,excluded,watching,after=null}) {
  const rows=(funnel?.top5Seed||[]).filter(row=>row?.bucketState==='TRIGGERED'&&
    /^[A-Z0-9_]{2,30}USDT$/.test(row.symbol)&&!excluded.has(row.symbol)&&!watching?.[row.symbol]);
  const index=rows.findIndex(row=>row.symbol===after);
  return rows[(index+1)%rows.length]||null;
}
function projectManualAlert({symbol,result,now,quote,alpha,paperOpened=false}) {
  const sig=result?.signal, a=result?.radarEntry?.structureAudit, receipt=a?.legacyReceipt;
  if(result?.veto||!sig||sig.symbol!==symbol||sig.side!=='LONG'||!['E1','E2','E3'].includes(sig.strategyKey)||
    !receipt||receipt.symbol!==symbol||typeof receipt.eventId!=='string'||!receipt.eventId||receipt.closed!==false||!Number.isSafeInteger(receipt.decidedMs)||
    now<receipt.decidedMs||now-receipt.decidedMs>MAX_AGE||!quote||quote.marketSymbol!==symbol||
    quote.marketSource!=='BINANCE_USDM'||quote.marketOpenTimeMs!==receipt.openMs||
    !Number.isSafeInteger(quote.marketObservedAtMs)||now-quote.marketObservedAtMs>MAX_AGE||
    quote.marketObservedAtMs>now||!validNumber(quote.close)||!validNumber(sig.entry)||
    !validNumber(sig.stop)||sig.stop>=sig.entry||!validNumber(sig.liq1)||sig.liq1<=sig.entry||
    quote.close<sig.stop||quote.close>=sig.liq1||quote.close>sig.entry*1.01)return null;
  return {symbol,setup:sig.strategyKey,tf:sig.tf,entry:sig.entry,price:quote.close,stop:sig.stop,
    liq1:sig.liq1,liq2:sig.liq2,target:sig.target,score:sig.score,oi:sig.oiEff,lsr:sig.lsrVal,tps:sig.trMin1,
    eventId:receipt.eventId,decidedMs:receipt.decidedMs,quotedMs:quote.marketObservedAtMs,alpha:alpha===true,paperOpened:paperOpened===true};
}
function renderManualAlert(a,site){
  const hour=new Date(a.quotedMs).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit',second:'2-digit'});
  const link=site+'/chart.html?symbol='+encodeURIComponent(a.symbol)+'&tf='+encodeURIComponent(a.tf);
  return ['👀 <b>OPORTUNIDADE MANUAL • '+escape(a.symbol)+'</b>',
    escape(a.setup)+' · LONG · '+escape(a.tf)+(a.alpha?' · Alpha':' · fora do Alpha PAPER'),
    'Preço observado: <code>$'+num(a.price)+'</code> ('+hour+' BRT)',
    'Referência da entrada: <code>$'+num(a.entry)+'</code> · Invalidação: <code>$'+num(a.stop)+'</code>',
    'Referências estruturais: <code>$'+num(a.liq1)+'</code> / <code>$'+num(a.liq2)+'</code> / <code>$'+num(a.target)+'</code>',
    'OI: '+num(a.oi,4)+' · LSR: '+num(a.lsr,4)+' · '+num(a.tps,5)+' negócios/min · score '+num(a.score,4),
    (a.paperOpened?'Entrada PAPER confirmada; ':'Análise do motor original; ')+'nenhuma ordem real enviada. Valide o preço atual antes de decidir.',
    '<a href="'+escape(link)+'">Abrir gráfico</a>'].join('\n');
}
function createManualOpportunityWatcher({audit,readQuote,claim,send,site,clock=Date.now,onIssue=()=>{}}){
  let pending=null,state={mode:'ALERT_ONLY',scope:'ALL_PANEL',seen:0,sent:0,alphaSent:0,nonAlphaSent:0,failed:0,skipped:0,last:null,lastOffered:null};
  const status=()=>({...state,busy:Boolean(pending),last:state.last&&{...state.last}});
  async function deliver({candidate,alpha,approvedResult,paperOpened=false,stillEligible=()=>true}){
      if(!candidate||!stillEligible())return;
      const symbol=candidate.symbol;
      if(!approvedResult)state.lastOffered=symbol;
      const result=approvedResult||await audit(candidate);
      if(!stillEligible())return;
      let alert=projectManualAlert({symbol,result,now:clock(),quote:readQuote(symbol,result?.signal?.tf),alpha,paperOpened});
      if(!alert){state.skipped++;return;}
      state.seen++;
      // Claim a per-symbol slot before delivery; across worker rotations and
      // uncertain Telegram outcomes the same opportunity is never retried.
      if(!await claim(symbol,alert,DEDUPE_MS)){state.skipped++;return;}
      if(!stillEligible())return;
      alert=projectManualAlert({symbol,result,now:clock(),quote:readQuote(symbol,result?.signal?.tf),alpha,paperOpened});
      if(!alert){state.skipped++;return;}
      const receipt=await send(renderManualAlert(alert,site));
      const confirmed=receipt?.ok===true&&Number.isSafeInteger(Number(receipt.messageId))&&Number(receipt.messageId)>0;
      state.last={symbol,alpha:alert.alpha,paperOpened:alert.paperOpened,at:clock(),status:confirmed?'SENT':receipt?.uncertain||receipt?.ok?'UNKNOWN':'FAILED'};
      if(confirmed){state.sent++;if(alert.alpha)state.alphaSent++;else state.nonAlphaSent++;}else state.failed++;
    }
  function offerBatch(jobs=[]){
    if(!jobs.length||pending)return false;
    pending=Promise.resolve().then(async()=>{
      for(const job of jobs)try{await deliver(job);}catch(e){state.failed++;onIssue(String(e?.message||e));}
    }).finally(()=>{pending=null;});
    return true;
  }
  function offer(job){return job?.candidate&&job.stillEligible?.()!==false?offerBatch([job]):false;}
  function handoff(){return pending||Promise.resolve();}
  return {offer,offerBatch,status,handoff};
}
module.exports={selectManualCandidate,projectManualAlert,renderManualAlert,createManualOpportunityWatcher,DEDUPE_MS};
