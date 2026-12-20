import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createReader} from './reader.mjs'
const base='https://demo-cg.firebaseio.com', s='SKYAIUSDT'
function fixture(){
 let stamp=1,fail=false,expired=false,now=0
 const calls=[],auth=[]
 const u={getIdToken:async force=>{auth.push(force);return 't'+(force?2:now>=61?1:0)}}
 const read=createReader(base,async url=>{
  calls.push(url.pathname+'?token='+url.searchParams.get('auth'))
  if(fail){fail=false;throw Error('timeout')}
  if(expired){expired=false;return {ok:false,status:401}}
  const value=url.pathname.endsWith('/collectedAt.json')?stamp:{orders:{collectedAt:stamp},history:{orders:[]}}
  return {ok:true,json:async()=>value}
 })
 return {read,u,calls,auth,newStamp:()=>++stamp,timeout:()=>{fail=true},age:()=>{now=61},expired:()=>{expired=true}}
}
test('after an hour get a fresh SDK token; unchanged version requests only the stamp',async()=>{
 const f=fixture(); const a=await f.read.read(f.u,s)
 f.age(); assert.equal(await f.read.read(f.u,s),a)
 assert.equal(f.calls.length,3);assert.match(f.calls.at(-1),/collectedAt\.json\?token=t1$/)
 f.newStamp();assert.equal((await f.read.read(f.u,s)).orders.collectedAt,2)
 assert.equal(f.calls.length,5)
})
test('timeout does not invalidate current session or cached history',async()=>{
 const f=fixture();const a=await f.read.read(f.u,s)
 f.timeout();await assert.rejects(f.read.read(f.u,s),/timeout/)
 assert.equal(await f.read.read(f.u,s),a)
})
test('hidden tab does not request token or make GET',async()=>{
 const f=fixture();assert.equal(await f.read.read(f.u,s,{visible:()=>false}),null)
 assert.equal(f.auth.length,0);assert.equal(f.calls.length,0)
 assert.ok(await f.read.read(f.u,s))
})
test('401 refreshes token and retries once',async()=>{
 const f=fixture();f.expired();assert.ok(await f.read.read(f.u,s))
 assert.deepEqual(f.auth,[false,true,false])
})
test('logout drops cached payload; aborted reads make no GET',async()=>{
 const f=fixture();await f.read.read(f.u,s);f.read.reset()
 assert.equal(await f.read.read(f.u,s,{signal:AbortSignal.abort()}),null)
 assert.equal(f.calls.length,2);await f.read.read(f.u,s);assert.equal(f.calls.length,4)
})
