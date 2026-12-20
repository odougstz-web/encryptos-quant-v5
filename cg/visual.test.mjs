import test from 'node:test'
import assert from 'node:assert/strict'
import {project} from './overlay.mjs'
import {fromDetails} from './visible.mjs'
import {symbols} from './core.mjs'
const now=Date.now()
for(const symbol of symbols){
 const item={price:'101',side:'Ask',at:now,text:['Binance Perp','Ask order','101',symbol.slice(0,-4)+' / USDT','Open','Remaining','$80K'].join('\n')}
 const data=fromDetails(symbol,{orders:[item],levelsAt:now,levels:[['Long','90','-1%','High leverage','7']]})
 const view={symbol,width:500,height:300,span:6,x:t=>100+(t-now)/10000,toY:p=>200-p}
 test(symbol+' • camadas, tempo, preço e histórico',()=>{
  const calls=[],g={fillRect(...a){calls.push(a)}}
  const history={orders:[{...data.orders,rows:[{...data.orders.rows[0],observedAt:now-600000}]}]}
  assert.equal(project(g,view,{...data,history},'orders',now),2)
  assert.deepEqual(calls,[[37,97,6,4],[97,97,6,4]])
  assert.equal(project(g,view,data,'levels',now),1)
  assert.equal(calls[2][1],108)
  assert.equal(data.levels.rows[0].intensity,7)
  assert.equal(data.orders.rows[0].usd,80000)
  assert.ok(!('usd' in data.levels.rows[0]))
 })
 test(symbol+' • contrato, tempo e zoom',()=>{
  for(const change of [{symbol:'BTCUSDT'},{x:()=>null},{toY:()=>-1}])assert.equal(project({},{...view,...change},data,'orders',now),0)
  assert.equal(project({},view,data,'orders',now+900000),0)
  for(const text of [item.text.replace('Perp','Spot'),item.text.replace('101','102')]){
   assert.equal(fromDetails(symbol,{orders:[{...item,text}]}).orders.status,'unavailable')
  }
 })
}
