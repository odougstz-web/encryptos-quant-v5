import {symbols} from './core.mjs'
export function pack(a,s,ref,now=Date.now()){
 if(!symbols.includes(s)||a?.symbol!==s||a.source!=='CoinGlass'||a.market!=='Binance USD-M PERP'||a.layer!=='orders'||a.status!=='ok'||!Array.isArray(a.rows)||!Number.isSafeInteger(a.collectedAt)||now<a.collectedAt||now-a.collectedAt>=900000||!Number.isFinite(ref)||ref<=0)return null
 const bins=new Map()
 for(const {price,usd,side} of a.rows){
  if(!Number.isFinite(price)||!Number.isFinite(usd)||!['ASK','BID'].includes(side))return null
  if(usd<8000||price<ref*.55||price>ref*1.45||(side==='ASK'?price<=ref:price>=ref))continue
  const id=side+Math.round(price/(ref*.0028))
  const b=bins.get(id)||{side,usd:0,sum:0}
  b.usd+=usd;b.sum+=price*usd;bins.set(id,b)
 }
 const all=[]
 for(const b of bins.values()){
  const price=b.sum/b.usd,distPct=100*(price/ref-1)
  if(Math.abs(distPct)<.03)continue
  all.push({price,usd:b.usd,side:b.side,distPct:+distPct.toFixed(2),ex:'CG',mkt:'PERP'})
 }
 if(!all.length)return null
 const side=k=>all.filter(w=>w.side===k).sort((x,y)=>y.usd-x.usd)
 const asks=side('ASK'),bids=side('BID')
 const total=list=>list.length?list.reduce((n,w)=>n+w.usd,0):null
 const u=total(asks),d=total(bids)
 return {symbol:s,refPrice:ref,refSource:'Chart close',source:a.source,market:a.market,updatedAt:a.collectedAt,
 totalAboveUsd:u,totalBelowUsd:d,magnetBias:!u||!d?null:u>=1.18*d?'ACIMA':d>=1.18*u?'ABAIXO':'EQUILIBRADO',
 walls:[...asks.slice(0,22),...bids.slice(0,22)].sort((x,y)=>y.usd-x.usd)}
}
export function paint(g,width,height,pk,toY){
 if(!pk)return 0
 let n=0
 const used=[]
 for(const w of pk.walls){
  const y=toY(w.price)
  if(!Number.isFinite(y)||y<0||y>=height)continue
  g.fillStyle=w.side==='ASK'?'#ff526c':'#00ff88'
  g.globalAlpha=.72
  g.fillRect(0,y,Math.max(2,width*.68*w.usd/pk.walls[0].usd),2)
  g.globalAlpha=1;n++
  if(y>16&&!used.some(p=>Math.abs(y-p)<16)){
   g.fillText('CG '+w.side+' $'+w.usd.toLocaleString('en-US')+' · '+Number(w.price.toPrecision(7)),6,y-3)
   used.push(y)
  }
 }
 return n
}
// Faixas discretas. Uma observação não comprova continuidade entre coletas.
export function project(g,view,data,layer,now=Date.now()){
 const a=data?.[layer]
 if(!symbols.includes(view.symbol)||!['orders','levels'].includes(layer)||a?.symbol!==view.symbol||a.layer!==layer||a.source!=='CoinGlass'||a.market!=='Binance USD-M PERP'||a.status!=='ok'||!Number.isSafeInteger(a.collectedAt)||Math.abs(now-a.collectedAt)>=900000)return 0
 const cells=[]
 for(const snap of [...(data.history?.[layer]||[]),a]){
  if(snap.symbol!==view.symbol||snap.source!==a.source||snap.layer!==layer||snap.market!==a.market||snap.status!=='ok'||!Array.isArray(snap.rows))continue
  for(const r of snap.rows){
   const t=layer==='orders'?r.observedAt:snap.collectedAt
   const v=layer==='orders'?r.usd:r.intensity
   if(!Number.isSafeInteger(t)||t>now+60000||now-t>7200000||!Number.isFinite(v)||v<=0||!Number.isFinite(r.price)||r.price<=0)continue
   if(!(layer==='orders'?['BID','ASK']:['Long','Short']).includes(r.side))continue
   const x=view.x(t),y=view.toY(r.price)
   if(!Number.isFinite(x)||!Number.isFinite(y)||x<0||x>=view.width||y<0||y>=view.height)continue
   cells.push({x,y,v,side:r.side})
  }
 }
 const max=cells.reduce((m,c)=>Math.max(m,c.v),0)
 for(const c of cells){
  g.fillStyle={BID:'#00ff88',ASK:'#ff4466',Long:'#53cfff',Short:'#c595ff'}[c.side]
  g.globalAlpha=.2+.7*Math.sqrt(c.v/max)
  g.fillRect(c.x-view.span/2,c.y-2,view.span,4)
 }
 g.globalAlpha=1
 return cells.length
}
export function attach(get){
 const mount=document.getElementById('tv-chart-mount')
 if(!mount)return
 let canvas
 setInterval(()=>{
  try{
   const selection=get()
   if(canvas)canvas.hidden=true
   if(!selection||document.hidden)return
   const view=window.__cgView101?.()
   if(!view)return
   if(!canvas||canvas.parentElement!==mount){
    canvas?.remove()
    canvas=document.createElement('canvas')
    canvas.style.cssText='position:absolute;inset:0;z-index:7;pointer-events:none'
    mount.append(canvas)
   }
   canvas.width=view.width;canvas.height=view.height
   canvas.hidden=!project(canvas.getContext('2d'),view,selection.data,selection.layer)
  }catch{if(canvas)canvas.hidden=true}
 },300)
}
