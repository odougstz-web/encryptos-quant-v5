import {readFileSync} from 'node:fs'
import {pairs,snapshot} from './visible.mjs'
import {login,url} from './auth.mjs'
import {check} from './core.mjs'
async function send(){
 const raw=JSON.parse(readFileSync('batch.json')),payload={}
 for(const s of pairs){
  const a=raw[s].orders
  check(a.symbol===s&&Number.isSafeInteger(a.collectedAt)&&Math.abs(Date.now()-a.collectedAt)<300000&&Array.isArray(a.rows)&&a.rows.length>0&&a.rows.length<=500)
  payload[s]=snapshot(s,a.rows.map(({price,usd,side,observedAt,firstSeenText,lastUpdateText})=>{
   check([price,usd].every(n=>Number.isFinite(n)&&n>0)&&['ASK','BID'].includes(side))
   check(Number.isSafeInteger(observedAt)&&Math.abs(Date.now()-observedAt)<300000)
   const stamp=t=>/^\d{2}-\d{2} \d{2}:\d{2}$/.test(t)?t:null
   return {price,usd,side,observedAt,firstSeenText:stamp(firstSeenText),lastUpdateText:stamp(lastUpdateText)}
  }),a.collectedAt)
  const l=raw[s].levels
  if(l){
   check(l.symbol===s&&Number.isSafeInteger(l.collectedAt)&&Math.abs(Date.now()-l.collectedAt)<300000&&Array.isArray(l.rows)&&l.rows.length<=500)
   const rows=l.rows.map(({side,price,intensity,tier})=>{
    check(['Long','Short'].includes(side)&&Number.isFinite(price)&&price>0&&Number.isFinite(intensity)&&intensity>=0&&typeof tier==='string'&&tier.length<64)
    return {side,price,intensity,tier}
   })
   payload[s].levels={symbol:s,source:'CoinGlass',market:'Binance USD-M PERP',sourceUrl:'https://www.coinglass.com/liquidation-levels/'+s.slice(0,-4),layer:'levels',range:'±2%',collectedAt:l.collectedAt,status:rows.length?'ok':l.status==='empty'?'empty':'unavailable',rows}
  }
 }
 const e=process.env
 const target=url(e.DB_URL,'latest',await login(e.WEB_KEY,e.WRITER_EMAIL,e.WRITER_PASSWORD))
 const options={redirect:'error',signal:AbortSignal.timeout(30000)}
 check([401,403].includes((await fetch(target.origin+target.pathname,options)).status))
 const prior=await fetch(target,{...options,headers:{'X-Firebase-ETag':'true'}})
 check(prior.ok&&prior.headers.get('etag'))
 const old=await prior.json()
 for(const s of pairs){
  payload[s].history={}
  for(const k of ['orders','levels']){
   const prev=old?.[s]?.[k]
   if(prev&&payload[s][k])check(prev.collectedAt<payload[s][k].collectedAt)
   payload[s].history[k]=[...(old?.[s]?.history?.[k]||[]),prev].filter(a=>a?.symbol===s&&a.layer===k&&a.status==='ok'&&Date.now()-a.collectedAt<7200000).slice(-11)
  }
 }
 const body=JSON.stringify(payload)
 check(Buffer.byteLength(body)<2000000)
 check((await fetch(target,{...options,method:'PUT',headers:{'Content-Type':'application/json','if-match':prior.headers.get('etag')},body})).ok)
 const back=await (await fetch(target,options)).json()
 for(const s of pairs)check(back[s].orders.collectedAt===payload[s].orders.collectedAt&&back[s].orders.rows.length===payload[s].orders.rows.length)
 console.log('Leitura de retorno confirmada')
}
send().catch(()=>{console.error('Gravação ou confirmação falhou');process.exitCode=1})
