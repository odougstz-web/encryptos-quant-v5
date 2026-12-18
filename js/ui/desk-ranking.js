(function(root){
  'use strict';
  const lenses = root.EncryptosForcaBtcLenses;
  const rows = value => Array.isArray(value) ? value.filter(x=>/^[A-Z0-9]+USDT$/.test(x?.symbol)) : [];
  function top(items){
    const seen=new Set(),result=[];
    for(const item of items){
      if(seen.has(item.symbol)) continue;
      seen.add(item.symbol);
      result.push(item);
      if(result.length===3) break;
    }
    return result;
  }
  function groups(batch, radar, now=Date.now()){
    const age=now-Number(radar?.ts);
    const fresh=age>=0 && age<=120000;
    const scanned=fresh?rows(radar.scannedQueue):[];
    const paper=fresh && radar.paperLedger?.ready && radar.paperLedger.migrationsReady
      ? rows(radar.paperLedger.summary?.open):[];
    const items=batch?lenses.extractUniverseItems(batch):[];
    const bySymbol=new Map(scanned.map(row=>[row.symbol,row]));
    const result=lenses.LENS_DEFS.map(def=>({
      id:def.id,label:def.label,icon:def.icon,
      rows:top(lenses.rankLens(items,def.id))
    }));
    result.unshift({id:'worker',label:'Analisadas',icon:'◎',rows:top([...scanned].sort((a,b)=>(b.score??-1)-(a.score??-1)))},
      {id:'paper',label:'Paper',icon:'●',rows:top(paper)});
    for(const group of result) group.rows=group.rows.map(item=>({
      ...item, decision:bySymbol.get(item.symbol), inPaper:paper.some(p=>p.symbol===item.symbol)
    }));
    return result;
  }
  function report(group,radar,local=[]){
    const symbols=new Set(group.rows.map(x=>x.symbol));
    return JSON.stringify({grupo:group.label,geradoEm:new Date().toISOString(),
      worker:radar?.version,ciclo:radar?.cycle,ts:radar?.ts,
      superPainelLocal:local.length ? local : undefined,
      ranking:group.rows.map(({symbol,expBtc5,inPaper,decision:d})=>({
        symbol,expBtc5,inPaper,tf:d?.tf,side:d?.side,score:d?.score,phase:d?.phase,
        strategy:d?.strategyKey,verdict:d?.verdict||'SEM_ANALISE_ATUAL',reason:d?.vetoReason,
        monitoringState:d?.monitoringState, liquidityWatch:d?.liquidityWatch,
        revisar:d?.verdict==='VETOED' && !d.vetoReason ? 'VETO_SEM_DETALHE' :
          d?.verdict==='VETOED' && d?.audit?.effectiveTriggerApproved ? 'GATILHO_COM_VETO_REVISAR_OUTROS_FILTROS' : undefined,
        agents:d?.agents12?.map(({id,name,vote,detail})=>({id,name,vote,detail})),
        entry:d?.plan?.entry,stop:d?.plan?.stop
      })),
      eventos:rows(radar?.recentDecisions).filter(e=>symbols.has(e.symbol)).map(
        ({symbol,ts,stage,verdict,reason,reasonCode,signalId,tf,side})=>({symbol,ts,stage,verdict,reason,reasonCode,signalId,tf,side}))
    },null,2);
  }
  root.DeskRanking={groups,report};
})(typeof window==='undefined'?globalThis:window);
