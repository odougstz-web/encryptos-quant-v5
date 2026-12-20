import test from 'node:test'
import assert from 'node:assert/strict'
import {pack,paint} from './overlay.mjs'
import {snapshot} from './visible.mjs'
const s='SKYAIUSDT',now=Date.now()
const row=(price,side='ASK')=>({price,usd:10000,side})
const a=snapshot(s,[row(102),row(102.01),row(98,'BID')],now).orders
test('Agrupa sem alterar a origem',()=>{
 const old=JSON.stringify(a),p=pack(a,s,100,now)
 assert.equal(p.walls.length,2);assert.equal(p.totalAboveUsd,20000)
 assert.equal(p.updatedAt,now);assert.equal(JSON.stringify(a),old)
})
test('Bloqueia mistura e atraso',()=>{
 for(const b of [{symbol:'USELESSUSDT'},{source:'5-EX'},{market:'SPOT'},{collectedAt:now-900000}])assert.equal(pack({...a,...b},s,100,now),null)
})
test('Sem BID não cria valor nem viés',()=>{
 const p=pack({...a,rows:[row(101)]},s,100,now)
 assert.equal(p.totalBelowUsd,null);assert.equal(p.magnetBias,null)
})
test('Escala muda com zoom e oculta fora da tela',()=>{
 const ys=[],g={fillText(){},fillRect(x,y){ys.push(y)}}
 const p=pack(a,s,100,now)
 for(const zoom of [1,2])assert.equal(paint(g,400,300,p,x=>x*zoom),2)
 assert.equal(ys[2],ys[0]*2)
 assert.equal(paint(g,400,300,p,x=>null),0)
})
