export const pairs=['SKYAIUSDT','USELESSUSDT']
export const pageFor=s=>'https://www.coinglass.com/large-orderbook-statistics/'+s.slice(0,-4)
function number(text,usd){
 const m=text.trim().match(/^\$?\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s*([KMB]?)$/i)
 if(!m||(!usd&&m[2]))return null
 const n=Number(m[1].replaceAll(',',''))*({'':1,K:1e3,M:1e6,B:1e9}[m[2].toUpperCase()])
 return Number.isFinite(n)&&n>0?n:null
}
export function snapshot(s,rows,now=Date.now()){
 const common={symbol:s,source:'CoinGlass',market:'Binance USD-M PERP',collectedAt:now}
 const missing=layer=>({...common,layer,status:'unavailable'})
 return {orders:rows.length?{...common,layer:'orders',status:'ok',sourceUrl:pageFor(s),rows}:missing('orders'),book:missing('book'),map:missing('map')}
}
export function fromDetails(s,input){
 if(!pairs.includes(s))throw Error('par inesperado')
 const base=s.slice(0,-4),orders=[],seen=new Set()
 for(const item of input.orders){
  const v=item.text.split('\n').map(x=>x.trim()),i=v.indexOf('Binance Perp')
  if(i<0||v[i+1]!==item.side+' order'||!['Bid','Ask'].includes(item.side)||v[i+2]!==item.price||v[i+3]!==base+' / USDT'||v[i+4]!=='Open')continue
  const val=k=>v.includes(k)?v[v.indexOf(k)+1]:null
  const usd=number(val('Remaining')||'',true),price=number(item.price,false)
  const key=item.side+' '+price
  if(!price||!usd||seen.has(key)||!Number.isSafeInteger(item.at))continue
  seen.add(key)
  orders.push({price,usd,side:item.side.toUpperCase(),observedAt:item.at,firstSeenText:val('First seen'),lastUpdateText:val('Last update')})
 }
 const batch=snapshot(s,orders,orders.length?Math.min(...orders.map(o=>o.observedAt)):Date.now())
 const rows=[]
 for(const [side,p,d,tier,x] of input.levels||[]){
  const price=number(p||'',false)
  if(!['Long','Short'].includes(side)||!price||!/^\d+(\.\d+)?$/.test(x||'')||!tier)continue
  rows.push({price,side,tier,intensity:Number(x)})
 }
 if(input.levelsAt)batch.levels={source:'CoinGlass',symbol:s,market:'Binance USD-M PERP',sourceUrl:'https://www.coinglass.com/liquidation-levels/'+base,layer:'levels',range:'±2%',collectedAt:input.levelsAt,status:rows.length?'ok':input.empty?'empty':'unavailable',rows}
 return batch
}
