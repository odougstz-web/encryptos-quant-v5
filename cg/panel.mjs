import {attach} from './overlay.mjs'
import {symbols} from './core.mjs'
import {login,url} from './auth.mjs'
import {base,key} from './config.mjs'

function start(){
 const host=document.createElement('div')
 document.body.append(host)
 const root=host.attachShadow({mode:'closed'})
 root.innerHTML=`<style>
 details{position:fixed;bottom:58px;right:12px;z-index:9999;background:#10151e;color:#e2ebff;border:1px solid #344456;border-radius:12px;padding:12px;font:13px system-ui;max-height:64vh;overflow:auto;max-width:84vw}
 summary,button{cursor:pointer;color:#58e8be} input,button,select{background:#192536;color:white;padding:8px;border:1px solid #495468;border-radius:6px;max-width:95%}
 form{max-width:240px}pre{font:12px monospace;white-space:pre-wrap;max-width:370px}p{color:#adc0da;max-width:340px}
 </style><details><summary>CoinGlass · <b></b></summary><p>Binance USD-M perpétuo · amostras parciais</p>
 <form><input type=email required placeholder="Leitor Firebase" autocomplete=username><input type=password required placeholder="Senha do leitor" autocomplete=current-password><button>Entrar</button></form>
 <select><option value=orders>Ordens grandes · USD</option><option value=levels>Liquidações ±2% · força estimada</option></select>
 <button id=exit>Sair</button><p id=message></p><pre></pre></details>`
 const el=s=>root.querySelector(s),form=el('form'),sel=el('select')
 const symbol=()=>{const s=(document.getElementById('leg-sym')||document.getElementById('chSym'))?.textContent||''
 return s.trim().toUpperCase().split(/[ •-]/)[0].replace(/USDT$/,'')+'USDT'}
 let sym='',token='',data=null,version=0,last=0
 function clear(msg){data=null;el('pre').textContent='';el('#message').textContent=msg}
 function draw(){
  const k=sel.value,a=data?.[k],msg=el('#message')
  el('pre').textContent=''
  if(a?.symbol!==sym||a.source!=='CoinGlass'||a.layer!==k||a.market!=='Binance USD-M PERP'){msg.textContent='Indisponível';return}
  if(!Number.isSafeInteger(a.collectedAt)||Math.abs(Date.now()-a.collectedAt)>=900000){msg.textContent='Coleta atrasada';return}
  const when=new Date(a.collectedAt).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})
  if(a.status==='empty'){msg.textContent='Sem níveis em ±2% · '+when+' BRT';return}
  if(a.status!=='ok'||!Array.isArray(a.rows)){msg.textContent='Indisponível';return}
  msg.textContent='Coleta '+when+' BRT · '+(k==='orders'?'verde BID / vermelho ASK':'azul Long / roxo Short')+' · brilho relativo à maior amostra visível'
  el('pre').textContent=a.rows.map(r=>r.side+'  '+r.price+'  '+(k==='orders'?'US$ '+r.usd+' · '+(r.lastUpdateText||'sem hora na fonte'):'força '+r.intensity+' · '+r.tier)).join('\n')
 }
 async function refresh(){
  const v=++version
  sym=symbol();last=Date.now()
  el('b').textContent=symbols.includes(sym)?sym:'selecione SKYAI ou USELESS'
  form.hidden=!!token;el('#exit').hidden=!token
  clear('Entre com o leitor privado')
  if(!token||!symbols.includes(sym))return
  try{
   const r=await fetch(url(base,'latest/'+sym,token),{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)})
   if(!r.ok)throw Error()
   const value=await r.json()
   if(v===version&&sym===symbol()){data=value;draw()}
  }catch{if(v===version){token='';form.hidden=false;clear('Falha na leitura. Entre novamente.')}}
 }
 form.onsubmit=async e=>{
  e.preventDefault()
  try{token=await login(key,form.elements[0].value,form.elements[1].value);refresh()}
  catch{clear('Login indisponível')}finally{form.reset()}
 }
 el('#exit').onclick=()=>{token='';refresh()}
 sel.onchange=draw
 setInterval(()=>{if(sym!==symbol()||(token&&Date.now()-last>=60000))refresh()},500)
 attach(()=>token&&data&&sym===symbol()?{data,layer:sel.value}:null)
 refresh()
}
if(base&&key)start()
