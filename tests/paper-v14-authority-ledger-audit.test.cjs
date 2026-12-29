'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {partitionPaperEntryAuthority,enforceNativePaperUniverse}=require('../cloud-worker/telegram-top3-notifier.js');
const {readClosedPaperHistory}=require('../js/core/paper-account-ledger.js');
const trainer=require('../cloud-worker/ml-trainer.js');

test('v1.4: apenas LONG com gaveta do Super Painel; SHORT e anotacoes preservados',()=>{
 const rows=[
  {symbol:'AUSDT',side:'LONG',sources:['CLOUD']},
  {symbol:'BUSDT',side:'LONG',sources:['CLOUD','SUPER_PANEL','RADAR_AUTO_LOOP']},
  {symbol:'CUSDT',side:'SHORT',sources:['CLOUD']},
  {symbol:'DUSDT',side:'LONG',sources:['RADAR_AUTO_LOOP']},
  {symbol:'EUSDT',side:'LONG',sources:['SUPER_PANEL']}
 ];
 const panel=[{symbol:'BUSDT',bucket:'E2_PULLBACK',bucketState:'TRIGGERED'}];
 const p=partitionPaperEntryAuthority(rows,panel);
 assert.deepEqual(p.eligible.map(x=>x.symbol),['BUSDT','CUSDT']);
 assert.deepEqual(p.observationOnly.map(x=>x.symbol),['AUSDT','DUSDT','EUSDT']);
 assert.deepEqual(p.eligible[0].sources,rows[1].sources);
 assert.equal(p.bySymbol.get('BUSDT'),panel[0]);
});
test('indisponibilidade do painel nunca ativa fallback LONG; SHORT mantido',()=>{
 const rows=[{symbol:'AUSDT',side:'LONG',sources:['SUPER_PANEL']},{symbol:'BUSDT',side:'SHORT',sources:['CLOUD']}];
 assert.deepEqual(partitionPaperEntryAuthority(rows,[]).eligible,[rows[1]]);
});
function position(id,status='CLOSED',source='PAPER_CLOUD',close={}){
 const history={id,symbol:'TESTUSDT',tf:'5m',entry:1,openedSec:100,closedSec:200,netPct:2,roePct:20,mfePct:4,maePct:0.5,netUsd:1,vec16:Array(16).fill(.2)};
 return {id,status,source,symbol:'TESTUSDT',closeRecord:{history,...close}};
}
test('ledger: fecha somente registros canônicos; ignora Tracker, abertos, reservas e ID divergente',()=>{
 const book={PAPER_A:position('PAPER_A','CLOSED','PAPER_CLOUD',{netUsd:7}),
  PAPER_B:position('PAPER_B','OPEN'),
  PAPER_C:position('PAPER_C','CLOSING'),
  TOP3_A:position('TOP3_A','CLOSED','TOP3_ML'),
  PAPER_D:position('PAPER_Z'),
  PAPER_E:{...position('PAPER_E'),closeRecord:{exit:2}},
  PAPER_F:position('PAPER_F','RESERVED'),
  PAPER_G:position('PAPER_G','CLOSED','PAPER_RADAR',{netUsd:-3})};
 const out=readClosedPaperHistory(book);
 assert.deepEqual(new Set(out.map(x=>x.id)),new Set(['PAPER_A','PAPER_G']));
 assert.equal(out.find(x=>x.id==='PAPER_A').netUsd,7);
 assert.equal(out.find(x=>x.id==='PAPER_G').netUsd,-3);
 assert.equal(readClosedPaperHistory(book,'PAPER_CLOUD').length,1);
 assert.deepEqual(readClosedPaperHistory(null),[]);
 assert.equal(trainer.resolveCloudHistoryTrainingInputs(out[0]).timeframe,'5m');
});
test('ledger: histórico legado importado continua disponível, sem inventar PnL',()=>{
 const legacy={...position('TG_TESTUSDT_100'),legacy:true};
 legacy.closeRecord={...legacy.closeRecord.history,netUsd:null};
 const [record]=readClosedPaperHistory({TG_TESTUSDT_100:legacy});
 assert.equal(record.ledgerLegacy,true);
 assert.equal(record.netUsd,null);
});
test('tracker fica fora do treino até quando curado ou espelhado',()=>{
 const row={id:'TOP3_TESTUSDT_100',symbol:'TESTUSDT',tf:'5m',candle_time:100,entry_price:1,mfe_pct:4,mae_pct:.5,net_pct:2,y_win:1,label:'WIN',vec16:Array(16).fill(.2)};
 const approval={id:row.id,symbol:row.symbol,tf:'5m',timeSec:100,entryPrice:1,mfePct:4,maePct:.5,netPct:2,status:'GOLD',vec16:row.vec16};
 assert.equal(trainer.isTrackerObservationId(row.id),true);
 assert.equal(trainer.isCleanContrastiveSample(row,trainer.parseCurationConfig({approvedById:{[row.id]:approval}})),false);
 assert.equal(trainer.isCleanContrastiveSample({...row,id:'MINED_TESTUSDT_100'},trainer.parseCurationConfig({})),true);
 assert.equal(trainer.requiresLedgerProvenance('PAPER_ABC'),true);
});
test('dossiê mantém Tracker separado e expõe revisão do worker e estatística do ledger',()=>{
 const src=fs.readFileSync(require.resolve('../js/ui/master-audit-hub.js'),'utf8');
 const ctx={};
 vm.runInNewContext(src.replace('root.EncryptosMasterAuditHub = {','root.helpers={buildDossierJson,readOriginalPaperContext,STATE}; root.EncryptosMasterAuditHub = {'),ctx);
 ctx.helpers.STATE.auditData={tf:'15m',enginesSync:{workerVersion:'5.5.3',workerCommit:'revision'},
  wins:[],losses:[],tracker:[{symbol:'TESTUSDT',tf:'15m',outcome:'LOSS',source:'Top 3 Cloud'}],
  paperStats:{available:true,closed:1,wins:0,losses:0,scratch:1,winRatePct:null},paperScratchReview:[{symbol:'TESTUSDT',netUsd:0,mfePct:9,partialStage:1}],vetoedSync:[],missedRallies:[]};
 const d=JSON.parse(ctx.helpers.buildDossierJson());
 assert.equal(d.counts.losses,0);assert.equal(d.counts.tracker,1);assert.equal(d.paperScratchReview[0].mfePct,9);assert.equal(d.paperStats.scratch,1);
 assert.equal(d.tracker[0].ledgerConfirmed,false);
 assert.equal(d.enginesSync.workerVersion,'5.5.3');assert.equal(d.paperStats.winRatePct,null);
 for(const setup of ['E1','E2','E3']){
   const h={source:'PAPER_CLOUD',symbol:'TESTUSDT',tf:'5m',strategyKey:setup};
   const r={kind:'PAPER_LEGACY_V14_INTRABAR',symbol:h.symbol,tf:h.tf,setup,eventId:'event',decidedMs:123456};
   const c={version:1,symbol:h.symbol,asOfMs:r.decidedMs,route:'BREAK_ONLY'};
   const f={symbol:h.symbol,tf:h.tf,setup,eventId:r.eventId,asOfMs:r.decidedMs,context:c};
   const snap={legacyPaperReceipt:r,mlEntryV3:f};
   assert.equal(ctx.helpers.readOriginalPaperContext(h,snap).origin,'ML_ENTRY_CONTEXT_RECEIPT');
   assert.equal(ctx.helpers.readOriginalPaperContext(h,{...snap,mlEntryV3:{...f,eventId:'other'}}),null);
   assert.equal(ctx.helpers.readOriginalPaperContext({...h,ledgerLegacy:true},snap),null);
   assert.equal(ctx.helpers.readOriginalPaperContext(h,{...snap,mlEntryV3:{...f,context:{...c,asOfMs:123457}}}),null);
   const direct={...c,tf:h.tf,setup,eventId:r.eventId,mode:'OBSERVATION_ONLY'};
   assert.equal(ctx.helpers.readOriginalPaperContext(h,{...snap,paperEntryContext:direct}),direct);
 }
 assert.match(src,/paper_execution_ledger\/positions/);
});
test('worker only hands the original Paper LONG route to execution',()=>{
 const src=fs.readFileSync(require.resolve('../cloud-worker/telegram-top3-notifier.js'),'utf8');
 const live=src.slice(src.indexOf('async function runCloudAlertCycle'),src.indexOf('async function main'));
 assert.match(live,/selectOriginalPaperOpportunities\(paperRows, stdCoins, cfg, tgState.watching\)/);
 assert.match(live,/const audit = auditOriginalPaperCandidate\(/);
 assert.match(live,/sig.side !== 'LONG'/);
 assert.match(live,/validateLegacyPaper\(/);
 assert.match(live,/maxConsecutiveLosses: 0/);
 assert.match(live,/maxDailyDdPct: 0/);
 assert.doesNotMatch(live,/auditCandidateFull\(|selectBidirectionalShortlistWithDiagnostics\(|pickAutoLoopCandidates\(|getAdaptiveProfilesCached\(|getLiveBrain16dCached\(/);
});
test('only native original-panel candidates can enter; no substitute on empty or SHORT-only funnels',()=>{
 const {selectOriginalPaperOpportunities:select}=require('../cloud-worker/telegram-top3-notifier.js');
 const market={EDENUSDT:{__panelRank:3,'trades_second:1m':20},MMTUSDT:{__panelRank:3,'trades_second:1m':20}};
 assert.deepEqual(select([{symbol:'EDENUSDT'}],market,{},{}),[{symbol:'EDENUSDT',side:'LONG',sources:['SUPER_PANEL']}]);
 assert.deepEqual(select([],market,{},{}),[]);
 assert.deepEqual(select([{symbol:'EDENUSDT'}],market,{sideMode:'SHORT_ONLY'},{}),[]);
 assert.deepEqual(select([{symbol:'EDENUSDT'}],market,{},{EDENUSDT:{}}),[]);
});

test('v1.4 recebe as features da estratégia original e não sofre outro veto macro MTF por cima da gaveta',()=>{
 const src=fs.readFileSync(require.resolve('../cloud-worker/telegram-top3-notifier.js'),'utf8');
 assert.match(src,/const panelMaster = !useLegacyPanel/);
 assert.match(src,/config: useLegacyPanel \? \{leverage:10,stopMode:'STRUCTURAL',beTriggerPct:cfg\.beTriggerRoePct,totalCostPct:ROUNDTRIP_COST\}/);
 assert.match(src,/else if \(!useLegacyPanel && macroVeto\)/);
 assert.match(src,/const subBotId = \(useLegacyPanel && extras.legacyPanelRow.subBotId\)/);
 assert.match(src,/if \(cfg.onlyBinanceAlpha && !alphaInfo.isAlpha\)/);
 assert.match(src,/else if \(!reentryAllowed\)/);
 assert.match(src,/if \(!paperLedgerReady\)/);
});

test('Paper intake attributes empty queue to the native floor, funnel rank, watch, or stale input',()=>{
 const {describePaperIntake,selectOriginalPaperOpportunities}=require('../cloud-worker/telegram-top3-notifier');
 const now=1800000000000,symbols=['LOWUSDT','MISSINGUSDT','OUTUSDT','FLOORUSDT','T10USDT','WATCHUSDT','LIVEUSDT'];
 const coins=Object.fromEntries(symbols.map((sym,i)=>[sym,{__panelRank:i+1,'trades_minute:1m':753}]));
 coins.LOWUSDT['trades_minute:1m']=752;
 delete coins.MISSINGUSDT['trades_minute:1m'];
 coins.OUTUSDT.__panelRank=36;
 const rows=(...syms)=>syms.map(symbol=>({symbol}));
 const funnel={allQualified:rows('T10USDT','WATCHUSDT','LIVEUSDT'),top10:rows('T10USDT','WATCHUSDT','LIVEUSDT'),top5Seed:rows('WATCHUSDT','LIVEUSDT')};
 const watching={WATCHUSDT:{}},cfg={};
 const opportunities=selectOriginalPaperOpportunities(funnel.top5Seed,coins,cfg,watching);
 const result=describePaperIntake({symbols,coins,funnel,opportunities,watching,cfg,snapshotAt:now-1,now});
 assert.deepEqual(Object.values(result.bySymbol).map(x=>x.reason),[
   'atividade_abaixo_753_trades_min','atividade_1m_sem_valor_positivo','fora_top35_eassets',
   'nao_qualificou_no_funil_original','top10_fora_top5','ativo_ja_em_monitoramento','encaminhada_motor_paper'
 ]);
 assert.equal(result.bySymbol.FLOORUSDT.minimumTradesMin,753);
 assert.equal(describePaperIntake({symbols,coins,funnel,opportunities:[],snapshotAt:now-120000,now}).counts.snapshot_eassets_indisponivel_ou_atrasado,symbols.length);
});
