// Presentation only. All data and callbacks are supplied by the existing UI.
(function () {
  'use strict';
  const byId = id => document.getElementById(id);
  const node = (tag, cls, text) => {
    const el = document.createElement(tag);
    el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  };
  const fmt = new Intl.NumberFormat('pt-BR',{maximumSignificantDigits:8});
  const num = x => (typeof x === 'number' || (typeof x === 'string' && x.trim())) && Number.isFinite(Number(x)) ? Number(x) : null;
  const pct = x => num(x) === null ? '—' : (x>0?'+':'') + fmt.format(x)+'%';
  const icons = {db:'M4 3h16v18H4zM8 8h8M8 12h8M8 16h4',
    desk:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
    index:'M21 12a9 9 0 1 1-9-9m5 9a5 5 0 1 1-5-5m0 5 9-9',
    paper:'M3 4h18v16H3zM3 9h18M3 14h18M9 9v11',
    chart:'M2 16l6-7 5 5 8-10m-6 0h6v6',
    time:'M5 2v20M2 7h6v9H2zM17 2v20M14 4h6v8h-6z',
    lab:'M12 2 2 12l10 10 10-10zM12 7l-5 5 5 5 5-5z',
    config:'M3 6h7m4 0h7M3 18h11m4 0h3M10 3h4v6h-4zM14 15h4v6h-4z'
  };
  function mount(){
    const page=document.body.dataset.cx;
    if(!page || page==='mobile' || window.top!==window.self)return;
    const nav=node('nav','cx-rail');
    nav.setAttribute('aria-label','Encryptos');
    nav.innerHTML='<a class="cx-logo" href="./desk.html"><b>E</b><span>ENCRYPTOS<small>QUANT / TERMINAL</small></span></a><small>Workspace</small>';
    const desk=page==='desk'?'':'./desk.html';
    for(const [id,label,url] of [
      ['desk','Cockpit','./desk.html'],['index','Radar de mercado','./index.html'],
      ['paper','Posições Paper',desk+'#dc-paper'],['chart','Gráfico & estrutura','./chart.html'],
      ['time','Timeline multi-TF',desk+'#cx-timeline'],['lab','Lab IA','./backtest.html'],
      ['db','Banco de sinais','./signals-db.html'],['config','Configurar',desk+'#configurar']]){
      if(id==='time')nav.append(node('small','','Research'));
      const link=node('a','cx-link');
      link.title=label;
      link.setAttribute('aria-label',label);
      link.href=url;
      link.dataset.area=id;
      if(id===page)link.setAttribute('aria-current','page');
      link.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="'+icons[id]+'"/></svg>';
      link.append(node('span','',label));
      nav.append(link);
    }
    nav.append(node('div','cx-paper','PAPER / SIMULADO'));
    document.body.prepend(nav);
    if(page==='desk'){
      const config=()=>byId('btnCfg').click();
      nav.querySelector('[data-area=config]').onclick=e=>{e.preventDefault();config()};
      const context=()=>{byId('cx-detail').open=true};
      nav.querySelector('[data-area=time]').onclick=context;
      if(location.hash==='#cx-timeline')context();
      if(location.hash==='#configurar')config();
      const chart=nav.querySelector('[data-area=chart]');
      if(!byId('fullChart').hidden)chart.href=byId('fullChart').href;
      const tools=document.querySelector('.cx-tools');
      tools.addEventListener('click',e=>{if(e.target.closest('a,#btnCfg'))tools.open=false});
      document.addEventListener('keydown',e=>{if(e.key==='Escape'&&tools.open){tools.open=false;tools.querySelector('summary').focus()}});
    }
  }
  document.addEventListener('DOMContentLoaded',mount,{once:true});

  window.CarbonX = {watch(select){
    const host=byId('cx-watch');
    const tabs=node('div','cx-tabs');
    const list=node('div','cx-list');
    const header=node('div','cx-row cx-cols');
    header.append(node('span','','Ativo / contexto'),node('span','','Preço / 24h'),node('span','','Score'));
    const foot=node('div','cx-foot');
    host.append(tabs,header,list,foot);
    let active='',data=[],symbol='',signature,lastTimeline;
    const names=['Todas','Ignição','Reload','Nova onda'];
    for(const [i,label] of names.entries()){
      const b=node('button','',label);
      b.type='button';
      b.dataset.key=i?'E'+i:'';
      b.onclick=()=>{active=b.dataset.key;paint()};
      tabs.append(b);
    }
    function paint(){
      for(const b of tabs.children)b.setAttribute('aria-pressed',String(active===b.dataset.key));
      const displayed=data.filter(r=>!active||r.key===active);
      const focus=document.activeElement?.dataset.asset;
      const nodes=displayed.map(r=>{
        const b=node('button','cx-row cx-asset');
        b.type='button';
        b.dataset.asset=r.symbol;
        b.setAttribute('aria-pressed',String(symbol===r.symbol));
        const identity=node('span','cx-id');
        const text=node('span','',r.symbol);
        const state=r.verdict==='VETOED'?'Veto':r.status;
        text.append(node('small','',[names[Number(r.key?.slice(1))],r.phase,num(r.trMin1)!==null?fmt.format(r.trMin1)+'/m':null,state].filter(Boolean).join(' · ')));
        identity.append(node('i','cx-token',r.symbol[0]),text);
        const price=node('span','',r.price>0?'$'+fmt.format(r.price):'—');
        price.append(node('small',r.change>0?'cx-up':r.change<0?'cx-down':'',pct(r.change)));
        const score=node('strong','',r.score??'—');
        score.append(node('small','',r.key||'—'));
        b.append(identity,price,score);
        b.title=r.vetoReason||r.reason||r.symbol;
        b.onclick=()=>{
          select(r);
          byId('cx-detail').open=true;
          if(matchMedia('(max-width:800px)').matches)byId('cx-detail').scrollIntoView({block:'start'});
        };
        return b;
      });
      list.replaceChildren(...nodes);
      if(!nodes.length)list.append(node('p','cx-empty',data.length?'Nenhum ativo neste filtro.':'Sem Top 5 recente. Abra o Radar para atualizar.'));
      nodes.find(b=>b.dataset.asset===focus)?.focus({preventScroll:true});
    }
    return ({rows,scanned,radar,coins,current,tf})=>{
      const ctx=radar?.sweepContext;
      const ranks=ctx&&Date.now()>=ctx.asOf&&Date.now()-ctx.asOf<=120000?ctx.bySymbol:{};
      const base=rows.length?rows:Object.entries(ranks||{}).filter(([,r])=>Number.isInteger(r.rank5)&&r.rank5>=1&&r.rank5<=5)
        .sort((a,b)=>a[1].rank5-b[1].rank5).map(([symbol])=>({symbol,tf:scanned.find(r=>r.symbol===symbol)?.tf||tf}));
      const next=base.map(r=>{
        const remote=scanned.find(c=>c.symbol===r.symbol&&c.tf===r.tf);
        const c=coins?.[r.symbol];
        return {...r,price:remote?.price??c?.price,change:c?.['price_change:1D'],
          score:r.score??remote?.score,key:r.engine?.match(/E[123]/)?.[0]||remote?.strategyKey,
          trMin1:remote?.trMin1??c?.['trades_minute:1m'],phase:remote?.phase,verdict:remote?.verdict,vetoReason:remote?.vetoReason};
      });
      const c=coins?.[current],remote=scanned.find(r=>r.symbol===current&&r.tf===tf);
      const panel=byId('cx-timeline');
      const ui=window.EncryptosDeskPositions;
      const timeline=ui.timelineView(ui.workerTimelineContext(radar,current),Date.now());
      const snapshot=JSON.stringify([current,timeline]);
      if(snapshot!==lastTimeline){
        const expanded=panel.querySelector('details[open]') ? new Set(['timeline|'+current]) : new Set();
        panel.innerHTML=ui.timelineHtml({id:current,timeline},expanded);
        lastTimeline=snapshot;
      }
      const range=num(c?.['range_level:15m']);
      byId('cx-range').textContent=range===null?'—':'R'+range;
      byId('cx-oi').textContent=pct(c?.['oi_trend:5m']);
      byId('cx-liq').textContent=remote?.liquidityWatch?.label||'—';
      const stamp=rows[0]?.ts||ctx?.asOf;
      const sig=JSON.stringify([next,current,stamp]);
      if(sig===signature)return;
      signature=sig;
      symbol=current;
      data=next;
      byId('cx-count').textContent=data.length?data.length+' ativos':'—';
      foot.textContent=data.length?(rows.length?'Radar local':'Worker')+' · '+new Date(stamp).toLocaleTimeString('pt-BR')+' · Score não confirma entrada':'Sem leitura recente';
      paint();
    };
  }};
})();
