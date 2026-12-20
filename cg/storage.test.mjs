import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {symbols} from './core.mjs'
import {snapshot} from './visible.mjs'
test('RTDB simulado • proteção anônima, histórico, ETag e leitura de retorno',()=>{
 const dir=mkdtempSync(join(tmpdir(),'cg-'))
 try{
  const now=Date.now()
  const rows=[{price:100,usd:90000,side:'ASK',observedAt:now}]
  const batch=Object.fromEntries(symbols.map(s=>[s,snapshot(s,rows,now)]))
  writeFileSync(join(dir,'batch.json'),JSON.stringify(batch))
  const hook=join(dir,'mock.mjs')
  writeFileSync(hook,`
   import assert from 'node:assert/strict'
   import {readFileSync} from 'node:fs'
   const prior=JSON.parse(readFileSync('batch.json'))
   for(const v of Object.values(prior))v.orders.collectedAt-=600000
   let stored,verified=false
   globalThis.fetch=async(raw,opts={})=>{
    const u=new URL(raw)
    if(u.hostname==='identitytoolkit.googleapis.com')return Response.json({idToken:'test'})
    assert.equal(u.hostname,'test.firebaseio.com')
    if(!u.search)return new Response(null,{status:process.env.PUBLIC==='yes'?200:401})
    if(opts.method==='PUT'){
     assert.equal(opts.headers['if-match'],'tag')
     stored=JSON.parse(opts.body)
     assert.equal(stored.SKYAIUSDT.history.orders.length,1)
     return Response.json(stored)
    }
    if(stored){verified=true;return Response.json(stored)}
    return Response.json(prior,{headers:{etag:'tag'}})
   }
   process.on('exit',()=>{if(process.env.PUBLIC==='yes')assert.equal(stored,undefined);else assert.ok(verified)})
  `)
  for(const flag of ['no','yes']){
   const r=spawnSync(process.execPath,['--import',hook,fileURLToPath(new URL('./send.mjs',import.meta.url))],{cwd:dir,env:{DB_URL:'https://test.firebaseio.com',PUBLIC:flag}})
   assert.equal(r.status,flag==='yes'?1:0)
   assert.doesNotMatch(r.stderr.toString(),/AssertionError/)
  }
 }finally{rmSync(dir,{recursive:true,force:true})}
})
