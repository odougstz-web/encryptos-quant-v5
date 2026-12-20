import {attach} from './overlay.mjs'
import {symbols} from './core.mjs'
import {openSession} from './browser-session.mjs'
import {createReader} from './reader.mjs'
import {base,key} from './config.mjs'

async function start(){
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
 const reader=createReader(base)
 let session,sym='',data=null,last=0,job=null
 function clear(msg){data=null;el('pre').textContent='';el('#message').textContent=msg}
 function draw(){
  const k=sel.value,a=data?.[k],msg=el('#message')
  el('pre').textContent=''
  if(!session?.current())return
  if(a?.symbol!==sym||a.source!=='CoinGlass'||a.layer!==k||a.market!=='Binance USD-M PERP'){msg.textContent='Indisponível';return}
  if(!Number.isSafeInteger(a.collectedAt)||Math.abs(Date.now()-a.collectedAt)>=900000){msg.textContent='Coleta atrasada';return}
  const when=new Date(a.collectedAt).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})
  if(a.status==='empty'){msg.textContent='Sem níveis em ±2% · '+when+' BRT';return}
  if(a.status!=='ok'||!Array.isArray(a.rows)){msg.textContent='Indisponível';return}
  msg.textContent='Coleta '+when+' BRT · '+(k==='orders'?'verde BID / vermelho ASK':'azul Long / roxo Short')+' · brilho relativo à maior amostra visível'
  el('pre').textContent=a.rows.map(r=>r.side+'  '+r.price+'  '+(k==='orders'?'US$ '+r.usd+' · '+(r.lastUpdateText||'sem hora na fonte'):'força '+r.intensity+' · '+r.tier)).join('\n')
 }
 async function refresh(){
  if(document.hidden||!session)return
  const selected=symbol(),who=session.current()
  if(job&&job.symbol===selected)return
  cancel()
  const changed=sym!==selected
  sym=selected;last=Date.now()
  el('b').textContent=symbols.includes(sym)?sym:'selecione SKYAI ou USELESS'
  form.hidden=!!who;el('#exit').hidden=!who
  if(!who||!symbols.includes(sym)){clear(!who?'Entre com o leitor privado':'Selecione SKYAI ou USELESS');return}
  if(changed)clear('Carregando')
  const current={symbol:sym,controller:new AbortController()}
  job=current
  try{
   const value=await reader.read(who,sym,{visible:()=>!document.hidden,signal:current.controller.signal})
   if(job===current&&session.current()===who&&sym===symbol()){data=value;draw()}
  }catch{
   if(job===current&&!current.controller.signal.aborted){
    draw()
    el('#message').textContent+=' · Falha de conexão; nova tentativa automática'
   }
  }finally{if(job===current)job=null}
 }
 function cancel(){job?.controller.abort();job=null}
 form.hidden=true;el('#exit').hidden=true
 clear('Conectando ao leitor privado')
 sel.onchange=draw
 try{session=await openSession(base,key)}catch{clear('Não foi possível iniciar o login. Recarregue a página.');return}
 form.onsubmit=async e=>{
  e.preventDefault()
  try{await session.login(form.elements[0].value,form.elements[1].value)}
  catch{clear('Login indisponível')}finally{form.reset()}
 }
 el('#exit').onclick=async()=>{try{await session.logout()}catch{el('#message').textContent='Falha ao sair. Tente novamente.'}}
 session.watch(()=>{
  cancel();reader.reset();clear('Entre com o leitor privado')
  form.hidden=!!session.current();el('#exit').hidden=!session.current()
  refresh()
 })
 document.addEventListener('visibilitychange',()=>{if(document.hidden)cancel();else refresh()})
 setInterval(()=>{
  if(document.hidden)return
  if(sym!==symbol()||(session.current()&&Date.now()-last>=60000))refresh()
 },500)
 attach(()=>session.current()&&data&&sym===symbol()?{data,layer:sel.value}:null)
}
if(base&&key)start()
