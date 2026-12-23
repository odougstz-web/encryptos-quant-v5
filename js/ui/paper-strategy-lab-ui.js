/* Desk study editor: the general Save button never saves these fields. */
window.createPaperStrategyLabUI=function(client,readRadar,isDemo){
  'use strict';
  const Lab=window.EncryptosStrategyLab;
  const el=id=>document.getElementById(id), status=el('labSaveStatus'), save=el('btnLabSave'), restore=el('btnLabRestore');
  let known=null,etag=null,busy=false;
  const fields=['labMode','labRunner','labMin1h','labMin4h','labReclaim','labEntries','labReentries'];
  const setStatus=t=>{status.textContent=t;};
  function controls(){
    return Lab.settings({mode:el('labMode').value,runnerPct:Number(el('labRunner').value),min1h:Number(el('labMin1h').value),
      min4h:Number(el('labMin4h').value),reclaimCloses:Number(el('labReclaim').value),entryObserve:el('labEntries').checked,reentryObserve:el('labReentries').checked});
  }
  function fill(s){
    el('labMode').value=s.mode;el('labRunner').value=s.runnerPct;el('labMin1h').value=s.min1h;
    el('labMin4h').value=s.min4h;el('labReclaim').value=s.reclaimCloses;el('labEntries').checked=s.entryObserve;el('labReentries').checked=s.reentryObserve;
  }
  function buttons(){
    save.disabled=busy||!known||isDemo();
    restore.disabled=busy||!known?.history.length;
    el('btnLabReload').disabled=busy;
    el('btnLabOriginal').disabled=busy||!known;
  }
  function renderReceipt(){
    const target=el('labReceipt'),rows=el('labObservations'),data=readRadar()?.strategyLab;
    if(!known){target.textContent='Carregue a configuração remota.';rows.replaceChildren();return;}
    const fresh=data&&data.revision===known.revision&&Date.now()>=data.observedAt&&Date.now()-data.observedAt<=120000&&
      JSON.stringify(Lab.settings(data.settings))===JSON.stringify(known.settings);
    target.textContent='Revisão '+known.revision+' · '+(fresh?'Worker confirmou · '+(data.mode==='SHADOW'?'observação paralela':'original, sem estudo ativo'):'Aguardando recibo recente do worker');
    rows.replaceChildren();
    if(!fresh||data.mode!=='SHADOW')return;
    const make=(t)=>{const d=document.createElement('div');d.className='cfg-note';d.textContent=t;rows.appendChild(d);};
    make('Posições observadas '+(data.observed||0)+'/'+(data.eligible||0)+' · SEM ORDENS / SEM VETOS EXPERIMENTAIS');
    for(const p of (data.positions||[]).slice(0,35)){
      const names={AWAIT_PARTIALS:'aguardar parciais',TRACKING:'estrutura acompanhada',FAILED_RECLAIM:'retomada falhou',WATCH_RECLAIM:'monitorar retomada',DATA_PARTIAL:'dados parciais'};
      const split=p.split?' · tático '+p.split.tacticalPct.toFixed(1)+'% / runner '+p.split.runnerPct.toFixed(1)+'% (hipótese)':'';
      make(p.symbol+' · '+(names[p.status]||p.status)+' · atual '+p.actualTf+' / estudo '+p.candidateTf+split+
        (p.givebackSpotPct==null?'':' · devolução '+p.givebackSpotPct.toFixed(2)+' p.p. spot')+
        (p.missing?.length?' · faltam '+p.missing.join(', '):'')+(p.defended?' · fundo '+p.defended.price:''));
    }
    for(const e of (data.entries||[]).slice(0,25)){
      const labels={ENTRY_MICRO_UNCONFIRMED:'sem confirmação 1m',ENTRY_RETURNED:'rompimento devolvido',ENTRY_CONTEXT_MISSING:'contexto ausente',REENTRY_AFTER_STOP:'reentrada após stop',REENTRY_STRUCTURE_UNCONFIRMED:'nova estrutura não confirmada'};
      make(e.symbol+' · '+(e.at?new Date(e.at).toLocaleString('pt-BR')+' · ':'')+e.flags.map(f=>labels[f]||f).join(' / '));
    }
  }
  function showHistory(){
    const out=el('labHistory');out.replaceChildren();
    for(const h of known?.history||[]){
      const d=document.createElement('div');d.className='cfg-note';
      d.textContent=h.revision+' · '+h.settings.mode+' · '+(h.note||'sem anotação');
      out.appendChild(d);
    }
    if(!known?.history.length)out.textContent='Nenhuma revisão anterior.';
  }
  async function load(){
    if(busy)return;
    busy=true;known=null;etag=null;buttons();setStatus('Lendo revisão do Firebase…');renderReceipt();
    try {
      const r=await client.readLab();
      if(!r.ok){setStatus('Não foi possível ler a revisão com trava de concorrência. Nenhuma gravação.');return;}
      if(r.data!==null&&r.data?.schema!==1){setStatus('Versão de estudo desconhecida; não será sobrescrita.');return;}
      known=Lab.normalize(r.data);etag=r.etag;fill(known.settings);el('labNote').value='';
      setStatus('Configuração carregada. Alterações são rascunho até salvar o estudo.');showHistory();renderReceipt();
    }finally{busy=false;buttons();}
  }
  save.onclick=async function(){
    if(busy||!known||!etag||isDemo())return;
    for(const id of fields){const e=el(id);if(!e.checkValidity()||(e.type==='number'&&e.value.trim()==='')){e.reportValidity();return;}}
    const next=Lab.revise(known,controls(),el('labNote').value,Math.max(Date.now(),known.updatedAt+1));
    if(!next.changed){setStatus('Nenhum parâmetro alterado.');return;}
    busy=true;buttons();setStatus('Gravando somente o estudo…');
    try{
      const r=await client.replaceLab(next.config,etag);
      if(!r.ok){setStatus(r.status===412?'Outra revisão foi salva. Recarregue antes de editar.':'Gravação não confirmada. Recarregue antes de tentar novamente.');known=null;etag=null;return;}
      const read=await client.readLab();
      if(!read.ok||JSON.stringify(Lab.normalize(read.data))!==JSON.stringify(next.config)){
        setStatus('Gravação sem confirmação de conteúdo. Recarregue antes de alterar.');known=null;etag=null;return;
      }
      known=Lab.normalize(read.data);etag=read.etag;el('labNote').value='';
      setStatus('Revisão confirmada no Firebase. Aguardando leitura do worker.');showHistory();renderReceipt();
    } finally{busy=false;buttons();}
  };
  restore.onclick=function(){if(known?.history.length){fill(known.history[0].settings);el('labNote').value='Restaurar '+known.history[0].revision;setStatus('Revisão anterior no rascunho. Salve para criar uma nova revisão.');}};
  el('btnLabOriginal').onclick=function(){fill(Lab.DEFAULT);el('labNote').value='Retornar ao modo original';setStatus('Modo original no rascunho. Salve para confirmar.');};
  el('btnLabReload').onclick=load;
  buttons();
  return {load,renderReceipt};
};
