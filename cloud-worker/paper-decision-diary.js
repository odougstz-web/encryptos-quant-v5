'use strict';
// Diagnostic-only ring, separate from the live diagnostics and Paper account.
// The collector workflow is a singleton. Ring rows + checkpoint advance in the
// same atomic multipath PATCH, so retrying an unacknowledged batch is idempotent.
const {createHash}=require('node:crypto');
const PATH='paper_decision_diary_v1';
const CAPACITY=4096, MAX_STATES=160, MAX_PENDING=512, MAX_BATCH=64;
const STATE_TTL=12*3600000;
const code=(v,max=80)=>typeof v==='string'&&/^[\p{L}\p{N}_-]+$/u.test(v)&&v.length<=max?v:null;
const id=(v,max=128)=>typeof v==='string'&&/^[A-Za-z0-9_:-]+$/.test(v)&&v.length<=max?v:null;
const number=v=>Number.isSafeInteger(v)&&v>=0?v:null;
function reasonCode(v){
  if(typeof v!=='string')return 'UNSPECIFIED';
  const reason=v.trim().replace(/^Execução PAPER:\s*/i,'');
  const legacy=[[/Escudo: Esticada s\/ reteste/i,'LEGACY_EXTENDED_NO_RETEST'],[/Escudo: Pavio de Rejeição/i,'LEGACY_REJECTION_WICK'],[/Escudo: Parede ASK/i,'LEGACY_ASK_WALL'],[/^⏳ 2º Andar/i,'LEGACY_WAIT_LTB_OI'],[/^⏳ Respiro na Média/i,'LEGACY_WAIT_RELOAD_OI'],[/^⏳ Absorvendo/i,'LEGACY_WAIT_EXP_BTC'],[/^Tridente ativo/i,'LEGACY_WAIT_BOX_BREAK'],[/^Aguardando candles da corretora/i,'LEGACY_WAIT_CANDLES'],[/^posição_recuperada_do_ledger/i,'LEDGER_RECOVERED']];
  for(const [pattern,label] of legacy)if(pattern.test(reason))return label;
  const ledger=reason.match(/Firebase ledger (GET|PUT|COMPACT PUT|ARCHIVE PUT|ARCHIVE GET) HTTP (\d{3})(?: (CONDITIONAL_QUERY_CONFLICT|PAYLOAD_SIZE|TRIGGER_LIMIT|DEPTH_LIMIT|INVALID_KEY|PERMISSION|INVALID_JSON|TIMEOUT|PROVIDER_ERROR_UNCLASSIFIED))?/i);
  if(ledger)return 'LEDGER_'+ledger[1].replace(/ /g,'_').toUpperCase()+'_HTTP_'+ledger[2]+(ledger[3]?'_'+ledger[3].toUpperCase():'');
  // Never store free-form HTTP/ledger errors, arbitrary payloads or indicator
  // values. Keep the stable gate code, including legacy code-with-detail form.
  return code(reason)||code(reason.match(/^([A-Za-z][A-Za-z0-9_-]+)(?=\(|:)/)?.[1])||'UNCLASSIFIED_REASON';
}
function project(row,now,source='WORKER_DECISION'){
  const symbol=id(row?.symbol,28);
  if(!symbol||!/^([A-Z0-9]+)$/.test(symbol))return null;
  const journal=row.entryJournal||{};
  const stage=code(journal.stage)||code(row.stage)||'UNKNOWN';
  const verdict=code(row.verdict)||code(row.status)||'UNKNOWN';
  const tf=['1m','5m','15m','30m','1h','4h','1d','1w'].includes(row.tf)?row.tf:'UNKNOWN';
  const side=row.side==='SHORT'?'SHORT':'LONG';
  const opened=verdict==='OPENED'&&journal.ledgerConfirmed===true&&Boolean(id(row.positionId||journal.positionId));
  const reason=reasonCode(verdict==='QUALIFIED'&&row.reason==='vetado_auditoria'?row.structureAudit?.entryDecision?.reason:row.reason||journal.reason);
  const ts=number(row.updatedAt)||number(row.ts)||now;
  const data={ts,symbol,side,tf,setup:code(row.strategyKey)||'UNKNOWN',source,stage,verdict,reason,
    cycle:number(row.cycle),selected:source==='WORKER_DECISION',triggered:typeof journal.triggered==='boolean'?journal.triggered:null,
    ledgerConfirmed:opened};
  if(source==='WORKER_DECISION'){
    data.signalId=id(row.signalId);data.configRevision=id(row.configRevision,80);
    data.e3ShadowState=code(journal.e3RefinementShadow?.state||row.structureAudit?.e3RefinementShadow?.state);
    const paid=journal.paidWaveShadow||row.structureAudit?.paidWaveShadow;
    if(paid?.mode==='SHADOW_ONLY'&&code(paid.state)&&id(paid.anchorPositionId)){
      data.paidWaveState=paid.state;
      data.paidWaveAnchor=paid.anchorPositionId;
      if(id(paid.rootPositionId)&&paid.rootPositionId!==paid.anchorPositionId)data.paidWaveRoot=paid.rootPositionId;
    }
    const wave=journal.waveIdentityShadow||row.structureAudit?.waveIdentityShadow;
    if(wave?.mode==='SHADOW_ONLY'&&wave.symbol===symbol&&code(wave.state)){
      data.waveIdentityState=code(wave.state);
      for(const [k,v] of Object.entries({waveProofKey:wave.proofKey,waveOriginId:wave.originPositionId,waveParentId:wave.parentPositionId})){const x=id(v);if(x)data[k]=x;}
      if(code(wave.liquidityScope))data.waveLiquidityScope=code(wave.liquidityScope);
      for(const [k,v] of Object.entries({waveOriginAt:wave.originAt,waveBreakMs:wave.breakMs,wavePriorUses:wave.previousUses,waveLiquidityCoverageSec:wave.liquidationCoverageSec})){const x=number(v);if(x!==null)data[k]=x;}
      for(const [k,v] of Object.entries({waveOriginEntry:wave.originEntry,waveParentLeader:wave.parentLeader,waveHeldShortLevel:wave.heldShortLevel,waveNearShortUsd:wave.nearShortUsd}))if(Number.isFinite(v)&&v>=0)data[k]=v;
    }
    data.reentryEpisodeState=code(journal.reentryEpisodeShadow?.state||row.structureAudit?.reentryEpisodeShadow?.state);
    data.ignitionAcceptanceState=code(journal.ignitionAcceptance?.state||row.structureAudit?.ignitionAcceptance?.state);
    data.waveRenewalState=code(journal.waveRenewalState||row.structureAudit?.waveRenewal?.state);
    const entryWindowState=code(journal.entryWindowState||row.structureAudit?.entryWindow?.state);
    if(entryWindowState)data.entryWindowState=entryWindowState;
    const waveCeilingState=code(journal.waveCeilingState||row.structureAudit?.waveCeiling?.state);
    if(waveCeilingState)data.waveCeilingState=waveCeilingState;
    const proofState=code(journal.entryProofState||row.structureAudit?.entryProof?.watches?.[0]||row.structureAudit?.entryProof?.state);
    if(proofState)data.entryProofState=proofState;
    for(const [key,val] of Object.entries({dominantCycleState:journal.dominantCycleState||row.structureAudit?.macroCycle?.dominant?.state,cycleEntryState:journal.cycleEntryState||row.structureAudit?.cycleEntry?.state,cycleEntryWatch:journal.cycleEntryWatch||row.structureAudit?.cycleEntry?.watches?.[0]})){const v=code(val);if(v)data[key]=v;}
    const pulse=code(journal.marketPulse?.state);
    if(pulse){data.marketPulseState=pulse;data.marketPulseObservedAt=number(journal.marketPulse?.observedAt);const fusion=code(journal.marketPulse?.fusion?.watch);if(fusion)data.marketPulseFusion=fusion;}
    data.operationalReentryState=code(journal.operationalReentryState||row.structureAudit?.operationalReentry?.state);
    data.operationalStructureState=code(journal.operationalStructureState||row.structureAudit?.operationalStructure?.state);
    data.macroCycleState=code(journal.macroCycleState||row.structureAudit?.macroCycle?.state);
    data.lotShadowState=code(journal.lotMinimumShadow?.reason||row.structureAudit?.lotMinimumShadow?.reason);
    data.triggerKind=code(journal.triggerKind);data.workerVersion=typeof journal.workerVersion==='string'&&/^\d+\.\d+\.\d+$/.test(journal.workerVersion)?journal.workerVersion:null;
    data.positionId=opened?id(row.positionId||journal.positionId):null;
    if(opened)data.telegramStatus=code(row.telegramStatus)||null;
  }
  return data;
}
function fingerprint(row){
  // Cyclic signal IDs, times and score fluctuations do not by themselves
  // constitute a change. Distinct confirmed executions must always survive.
  return createHash('sha256').update(JSON.stringify([row.tf,row.setup,row.source,row.stage,row.verdict,row.reason,row.selected,row.triggered,row.triggerKind,row.e3ShadowState,row.reentryEpisodeState,row.ignitionAcceptanceState,row.macroCycleState,row.operationalStructureState,row.operationalReentryState,row.waveRenewalState,row.lotShadowState,row.workerVersion,row.configRevision,row.ledgerConfirmed,row.positionId,row.telegramStatus,...(row.paidWaveState?[row.paidWaveState,row.paidWaveAnchor,row.paidWaveRoot]:[]),...(row.waveIdentityState?[row.waveIdentityState,row.waveProofKey,row.waveOriginId,row.waveParentId,row.waveLiquidityScope]:[]),...(row.entryWindowState?[row.entryWindowState]:[]),...(row.waveCeilingState?[row.waveCeilingState]:[]),...(row.entryProofState?[row.entryProofState]:[]),...(row.dominantCycleState?[row.dominantCycleState]:[]),...(row.cycleEntryState?[row.cycleEntryState]:[]),...(row.cycleEntryWatch?[row.cycleEntryWatch]:[]),...(row.marketPulseState?[row.marketPulseState]:[]),...(row.marketPulseFusion?[row.marketPulseFusion]:[])])).digest('hex').slice(0,24);
}
function createDecisionDiary({read,write,now=Date.now,capacity=CAPACITY,maxPending=MAX_PENDING}={}){
  if(!Number.isSafeInteger(capacity)||capacity<=0||capacity>CAPACITY||!Number.isSafeInteger(maxPending)||maxPending<=0||maxPending>MAX_PENDING)throw new TypeError('diary bound');
  let checkpoint=null,pending=[],inFlight=null,retry=null,localDropped=0,lastError=null,lastWrittenAt=null;
  function status(){return {schema:1,mode:'STATE_CHANGES_ONLY',capacity,ready:!!checkpoint,pending:pending.length,
    dropped:(checkpoint?.dropped||0)+localDropped,lastError,lastWrittenAt,
    firstSeq:checkpoint?.seq?Math.max(1,checkpoint.seq-capacity+1):null,lastSeq:checkpoint?.seq??null};}
  function enqueue(row){
    if(!row)return;
    const key=row.symbol+'_'+row.side,fp=fingerprint(row);
    const last=pending.findLast(x=>x.key===key)||checkpoint?.states?.[key];
    if(last?.fp===fp&&row.ts>=last.ts&&row.ts-last.ts<STATE_TTL)return;
    if(pending.length>=maxPending){localDropped++;return;}
    pending.push({key,fp,ts:row.ts,row});
  }
  function observeCycle(samples,coverage,cycle){
    try{
      const seen=new Set();
      for(const sample of Array.isArray(samples)?samples:[]){
        const row=project(sample,now());if(!row)continue;
        seen.add(row.symbol);enqueue(row);
      }
      for(const [symbol,row] of Object.entries(coverage?.bySymbol||{})){
        if(seen.has(symbol))continue;
        enqueue(project({...row,symbol,cycle,stage:'INTAKE',verdict:row.status},now(),'WORKER_INTAKE'));
      }
    }catch(_){lastError='DIARY_PROJECTION';}
  }
  async function once(){
    try{
      if(!checkpoint){
        const saved=await read(PATH+'/checkpoint');
        if(saved!==null&&(!saved||saved.schema!==1||saved.capacity!==capacity||number(saved.seq)===null||!saved.states||typeof saved.states!=='object'||Array.isArray(saved.states)||Object.keys(saved.states).length>MAX_STATES))throw Error('CHECKPOINT_INVALID');
        if(saved&&Object.entries(saved.states).some(([key,value])=>!id(key,40)||!value||!(/^[a-f0-9]{24}$/.test(value.fp))||number(value.ts)===null))throw Error('CHECKPOINT_INVALID');
        checkpoint=saved||{schema:1,capacity,seq:0,states:{},dropped:0};
      }
      if(!retry){
        const batch=pending.slice(0,MAX_BATCH),states={...checkpoint.states},patch={};let seq=checkpoint.seq;
        for(const item of batch){
          const prior=states[item.key];
          if(prior?.fp===item.fp&&item.ts>=prior.ts&&item.ts-prior.ts<STATE_TTL)continue;
          seq++;
          // First retained evaluated appearance. Not a claim of the first
          // market occurrence or a reset of the underlying market wave.
          const firstSelectedAt=number(prior?.firstSelectedAt)??(item.row.selected?item.ts:null);
          const waveProofKey=item.row.waveProofKey||id(prior?.waveProofKey);
          const proofFirstSeenAt=waveProofKey===prior?.waveProofKey?number(prior?.proofFirstSeenAt):(item.row.waveProofKey?item.ts:null);
          states[item.key]={fp:item.fp,ts:item.ts,...(firstSelectedAt!==null?{firstSelectedAt}:{}),
            ...(waveProofKey?{waveProofKey}:{}),...(proofFirstSeenAt!==null?{proofFirstSeenAt}:{})};
          patch['rows/'+String((seq-1)%capacity).padStart(4,'0')]={seq,...item.row,
            ...(firstSelectedAt!==null?{firstSelectedAt}:{}),...(item.row.waveProofKey&&proofFirstSeenAt!==null?{proofFirstSeenAt}:{})};
        }
        const capturedDrops=localDropped;
        if(seq===checkpoint.seq&&!capturedDrops){pending.splice(0,batch.length);lastError=null;return;}
        const bounded=Object.fromEntries(Object.entries(states).sort((a,b)=>b[1].ts-a[1].ts).slice(0,MAX_STATES));
        const next={schema:1,capacity,seq,states:bounded,dropped:(number(checkpoint.dropped)||0)+capturedDrops};
        retry={patch:{...patch,checkpoint:next},batch:batch.length,next,capturedDrops};
      }
      if(await write(PATH,retry.patch)!==true)throw Error('WRITE_UNCONFIRMED');
      checkpoint=retry.next;pending.splice(0,retry.batch);localDropped-=retry.capturedDrops;retry=null;lastError=null;lastWrittenAt=now();
    }catch(err){lastError=err?.message==='CHECKPOINT_INVALID'?'CHECKPOINT_INVALID':'IO_UNCONFIRMED';}
  }
  function flush(){
    if(inFlight)return inFlight;
    if(!pending.length&&!localDropped&&!retry)return Promise.resolve(status());
    inFlight=once().then(status).finally(()=>{inFlight=null;});
    return inFlight;
  }
  async function handoff(){
    // Best effort, bounded: do not extend the normal trading loop. A single
    // network request may already be in flight at shutdown. Loss is reported.
    const drain=async()=>{for(let n=0;n<10&&(pending.length||localDropped);n++){await flush();if(lastError)break;}return status();};
    let timer;try{return await Promise.race([drain(),new Promise(resolve=>{timer=setTimeout(()=>resolve(status()),12500);})]);}finally{clearTimeout(timer);}
  }
  return {observeCycle,flush,handoff,status};
}
module.exports={createDecisionDiary,project,reasonCode,PATH,CAPACITY};
