'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {main}=require('../cloud-worker/ml-trainer');
const {buildRows,modelFor}=require('../cloud-worker/ml-paper-cohort');
const {REFERENCE_COMMIT}=require('../cloud-worker/legacy-v14-runtime');
const start=1797744000000;
function pos(id,{at=start+1000,source='PAPER_CLOUD',net=-7,mfe=20,reason='STOP',feature=true,status='CLOSED'}={}){
 const eventId='event:'+id;
 return {id,symbol:'APRUSDT',status,source,
  snapshot:{mlEntryV3:feature?{schema:'PAPER_V14_USDM_VEC16_V1',symbol:'APRUSDT',tf:'5m',setup:'E2',asOfMs:at,eventId,vec16:Array(16).fill(.25)}:null,
   legacyPaperReceipt:{kind:'PAPER_LEGACY_V14_INTRABAR',referenceCommit:REFERENCE_COMMIT,symbol:'APRUSDT',
    side:'LONG',tf:'5m',setup:'E2',source:'DIRECT_USD_M_WEBSOCKET',decidedMs:at,eventId,closed:false}},
  closeRecord:{netUsd:net,history:{id,symbol:'APRUSDT',side:'LONG',strategyKey:'E2',tf:'5m',entry:1,netPct:net/2,
    mfePct:mfe,maePct:1,closedAt:at+60000,openedSec:Math.floor(at/1000),reason}}};
}
test('clean cohort accepts only post-cutover closed canonical Paper with contemporaneous evidence',()=>{
 const p={one:pos('one'),old:pos('old',{at:start-1000}),scratch:pos('scratch',{net:0}),
  noVec:pos('noVec',{feature:false}),manual:pos('manual',{reason:'FECHAMENTO MANUAL'}),
  sim:pos('sim',{source:'PAPER_RADAR'}),open:pos('open',{status:'OPEN'}),dup:pos('dup')};
 p.dup.snapshot.mlEntryV3.eventId=p.dup.snapshot.legacyPaperReceipt.eventId='event:one';
 const rows=buildRows(p,start);
 assert.equal(rows.length,1);
 assert.deepEqual([rows[0].y_win,rows[0].y_mega,rows[0].strategyKey],[0,1,'E2']);
});
test('refuses one-class or overlapping OOS, no embargo fallback',()=>{
 let fitted=false;
 const fit=()=>{fitted=true;return {pass:true};};
 const series=Array.from({length:80},(_,i)=>({entryMs:i*1000,closeMs:i*1000+5,y_win:i%2}));
 assert.equal(modelFor(series,'y_win',fit).status,'SHADOW_EVALUATED');
 assert.equal(fitted,true);fitted=false;
 assert.equal(modelFor(series.map(r=>({...r,closeMs:r.closeMs+90000})),'y_win',fit).status,'COLLECTING');
 assert.equal(modelFor(series.map((r,i)=>({...r,y_win:i>55?0:r.y_win})),'y_win',fit).status,'COLLECTING');
 assert.equal(fitted,false);
});
test('actual trainer starts a reversible empty cohort and leaves forensic + curated vaults alone',async()=>{
 const brain={version:'2.2.2'},compact={samples:[{id:'oldnoise'}]};
 const records={ml_paper_v3:null,'paper_execution_ledger/positions':{old:pos('old',{at:start-5000})},
  ml_curation_vault:{approvedById:{a:{id:'a',status:'GOLD',y_mega:1},b:{status:'TRAP_VETO'}}},
  forensic_ml_bank:{samples:[{type:'MEGA_40_50'},{type:'LOSS'}]},neural_pattern_vault:null,ml_brain_live:brain,ml_dataset_compact:compact};
 const db=async(path,method='GET',payload)=>{
  if(method==='GET'){assert.ok(Object.hasOwn(records,path),path);return records[path];}
  assert.equal(path,'');assert.equal(method,'PATCH');
  assert.ok(!Object.keys(payload).some(k=>k.includes('vault')||k.includes('ledger')));
  Object.assign(records,payload);
 };
 await main({db,clock:()=>start});
 assert.equal(records.ml_paper_v3.samples,0);
 assert.equal(records.ml_brain_live.isRealTrainedModel,false);
 assert.equal(records.ml_dataset_compact.count,0);
 assert.equal(records.ml_paper_v3.retainedReferences.savedMegaWins,1);
 assert.equal(records.ml_paper_v3.retainedReferences.forensicMegaRows,1);
 assert.deepEqual(records['ml_paper_v3_archive/'+start].compact,compact);
 records['paper_execution_ledger/positions'].next=pos('next');
 await main({db,clock:()=>start+120000});
 assert.equal(records.ml_paper_v3.cutoverMs,start);
 assert.equal(records.ml_paper_v3.samples,1);
 assert.equal(records.ml_paper_v3.status,'COLLECTING');
 assert.equal(Object.keys(records).filter(k=>k.startsWith('ml_paper_v3_archive/')).length,1);
});
