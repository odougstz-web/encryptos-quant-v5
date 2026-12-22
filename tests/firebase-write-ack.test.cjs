'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {ACK_ONLY,firebaseRequestUrl,firebaseSuccessBody}=require('../cloud-worker/firebase-write-ack');
const url='https://example.firebaseio.com/encryptos_v5/standardized_latest.json?auth=private%2Btoken';
test('only an explicitly opted-in write suppresses the Firebase echo, keeping auth and target',()=>{
 for(const method of ['PUT','PATCH']){
   const endpoint=firebaseRequestUrl(url,method,ACK_ONLY);
   assert.equal(endpoint.origin,'https://example.firebaseio.com');
   assert.equal(endpoint.pathname,'/encryptos_v5/standardized_latest.json');
   assert.equal(endpoint.searchParams.get('auth'),'private+token');
   assert.equal(endpoint.searchParams.get('print'),'silent');
 }
 for(const method of ['GET','PUT','PATCH','DELETE','POST'])assert.equal(firebaseRequestUrl(url,method),url);
 for(const method of ['GET','DELETE','POST'])assert.throws(()=>firebaseRequestUrl(url,method,ACK_ONLY),TypeError);
});
test('204 acknowledgment confirms a completed opted-in write without decoding empty JSON',async()=>{
 const response=new Response(null,{status:204});
 assert.equal(await firebaseSuccessBody(response,ACK_ONLY),true);
 await assert.rejects(()=>firebaseSuccessBody(response),SyntaxError);
});
test('normal reads and default writes still return the exact payload, and unexpected 200 is decoded',async()=>{
 const payload={coins:{BTCUSDT:{price:65000}},state:'unchanged'};
 for(const mode of [undefined,ACK_ONLY]){
   assert.deepEqual(await firebaseSuccessBody(new Response(JSON.stringify(payload),{status:200}),mode),payload);
 }
});

const fs=require('node:fs'),path=require('node:path');
function connectorFunctions(fetch){
 const src=name=>fs.readFileSync(path.join(__dirname,'../cloud-worker',name),'utf8');
 const clip=(name,start,end)=>{const s=src(name),i=s.indexOf(start),j=s.indexOf(end,i+start.length);assert.ok(i>=0&&j>i);return s.slice(i,j);};
 const code=[
  clip('collector.js','async function fbRequest(','/* ========================================================================='),
  clip('telegram-top3-notifier.js','async function fbReq(','// The collector records'),
  clip('liquidity-24x7.js','async function fetchJsonSafe(','function parseSymbolMeta'),
  clip('liquidity-24x7.js','function buildFbUrl(','function readLocalStandardizedIfFresh'),
  clip('paper-usdm-recorder.js','const request=async (','const key=ROOT')
 ].join('\n');
 return new Function('fetch','ACK_ONLY','firebaseRequestUrl','firebaseSuccessBody',
 'const FIREBASE_DB_URL="https://example.firebaseio.com",FIREBASE_SECRET="test+auth",db=new URL(FIREBASE_DB_URL),secret=FIREBASE_SECRET,log=()=>{};'+code+'\nreturn {fbReq,fbRequest,fbGet,fbPut,request};')(fetch,ACK_ONLY,firebaseRequestUrl,firebaseSuccessBody);
}
test('real worker transports acknowledge silent writes, preserving body and authentication',async()=>{
 const body={state:{coins:2,value:null},array:[1,2]};
 const normal={data:'unchanged'};
 const captured=[];
 const c=connectorFunctions(async (url,opts)=>{
   const endpoint=new URL(url);
   captured.push({endpoint,method:opts.method,body:opts.body});
   return endpoint.searchParams.get('print')==='silent'?new Response(null,{status:204}):new Response(JSON.stringify(normal),{status:200});
 });
 assert.equal(await c.fbRequest('standardized_latest','PUT',body,false,ACK_ONLY),true);
 assert.equal(await c.fbReq('telegram_cloud_state','PATCH',body,true,ACK_ONLY),true);
 assert.equal(await c.fbPut('encryptos_v5/liquidity_24x7',body),true);
 assert.equal(await c.request('paper_usdm_recorder_v1/a','PATCH',body,ACK_ONLY),true);
 assert.equal(captured.length,4);
 for(const x of captured){assert.equal(x.endpoint.searchParams.get('auth'),'test+auth');assert.equal(x.endpoint.searchParams.get('print'),'silent');assert.deepEqual(JSON.parse(x.body),body);}
 for(const response of [await c.fbRequest('standardized_latest'),await c.fbReq('telegram_cloud_state'),await c.fbGet('encryptos_v5/liquidity_24x7'),await c.request('paper_usdm_recorder_v1/a'),await c.fbReq('ordinary','PATCH',body)]) assert.deepEqual(response,normal);
 for(const x of captured.slice(4))assert.equal(x.endpoint.searchParams.has('print'),false);
});
test('real worker transports keep quota and write failure semantics; required callers reject',async()=>{
 const c=connectorFunctions(async()=>new Response('quota',{status:429}));
 assert.equal(await c.fbRequest('standardized_latest','PUT',{},false,ACK_ONLY),null);
 assert.equal(await c.fbReq('desk_live_radar','PUT',{},false,ACK_ONLY),null);
 assert.equal(await c.fbPut('encryptos_v5/liquidity_24x7',{}),null);
 await assert.rejects(c.fbRequest('archive','PATCH',{},true,ACK_ONLY),/429/);
 await assert.rejects(c.fbReq('telegram_cloud_state','PATCH',{},true,ACK_ONLY),/429/);
 await assert.rejects(c.request('paper_usdm_recorder_v1/a','PATCH',{},ACK_ONLY),/429/);
});
