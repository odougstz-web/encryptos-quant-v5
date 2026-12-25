'use strict';
// Read-only runtime diagnostic. Nothing here supplies market/strategy evidence.
const {monitorEventLoopDelay,performance,PerformanceObserver}=require('node:perf_hooks');
const inspector=require('node:inspector');
const ms=n=>Number.isFinite(n)&&n>=0?Math.round(n/1e6*100)/100:null;
const round=n=>Math.round(n*100)/100;
function safeFrame(node){
  const f=node?.callFrame||{};
  const url=String(f.url||'');
  // Only source basename and bounded function label; no paths, source code,
  // arguments, market data, secrets or raw CPU profile are published.
  const file=url.startsWith('node:')?'node:'+url.split('/').at(-1):
    /(?:^|\/)(?:cloud-worker|js)\//.test(url)?url.split('/').at(-1):'runtime-or-external';
  const fn=String(f.functionName||'(anonymous)').replace(/[^\w.$<>:() -]/g,'?').slice(0,80);
  return {file:file.slice(0,80),fn,line:Number.isInteger(f.lineNumber)&&f.lineNumber>=0?f.lineNumber+1:null};
}
function summarizeProfile(profile,at,cpu,wall){
  if(!Array.isArray(profile?.nodes)||!Array.isArray(profile?.samples))return null;
  const nodes=new Map(profile.nodes.map(n=>[n.id,n])), counts=new Map();
  let maxGap=0,totalDelta=0;
  for(let i=0;i<profile.samples.length;i++){
    const id=profile.samples[i],d=Number(profile.timeDeltas?.[i])||0;
    maxGap=Math.max(maxGap,d);totalDelta+=d;
    counts.set(id,(counts.get(id)||0)+1);
  }
  const top=[...counts.entries()].sort((a,b)=>b[1]-a[1]).slice(0,12).map(([id,count])=>({...safeFrame(nodes.get(id)),count}));
  return {observedAt:at,wallMs:round(wall),cpuMs:round((cpu.user+cpu.system)/1000),
    samples:profile.samples.length,sampledMs:round(totalDelta/1000),maxSampleGapMs:round(maxGap/1000),top};
}
function createPaperRuntimeHealth({now=Date.now,makeHistogram=()=>monitorEventLoopDelay({resolution:20}),profile=false}={}){
  const histogram=makeHistogram();
  let since=now(),cpuStart=process.cpuUsage(),eluStart=performance.eventLoopUtilization(),lastProfile=null,profileState=profile?'WAITING':'DISABLED';
  let phaseStart=null,phaseRows=[],gcMax=0,gcTotal=0,gcCount=0,session=null,profileTimer=null,repeatTimer=null;
  histogram.enable();
  const gc=new PerformanceObserver(list=>{
    for(const entry of list.getEntries()){gcMax=Math.max(gcMax,entry.duration);gcTotal+=entry.duration;gcCount++;}
  });
  try{gc.observe({entryTypes:['gc']});}catch{}
  function startCycle(){phaseRows=[];phaseStart={name:'LOAD_LEDGER',at:now(),cpu:process.cpuUsage()};}
  function phase(name){
    if(phaseStart){const delta=process.cpuUsage(phaseStart.cpu);phaseRows.push({name:phaseStart.name,wallMs:now()-phaseStart.at,cpuMs:round((delta.user+delta.system)/1000)});}
    phaseStart={name,at:now(),cpu:process.cpuUsage()};
  }
  function startProfile(){
    if(!profile||session)return;
    let candidate;
    try{
      candidate=new inspector.Session();candidate.connect();session=candidate;profileState='STARTING';
      const fail=()=>{try{candidate.disconnect();}catch{}if(session===candidate)session=null;profileState='UNAVAILABLE';};
      candidate.post('Profiler.enable',err=>{if(session!==candidate)return;if(err)return fail();
        candidate.post('Profiler.setSamplingInterval',{interval:10000},err2=>{if(session!==candidate)return;if(err2)return fail();
          candidate.post('Profiler.start',err3=>{if(session!==candidate)return;if(err3)return fail();
            const started=now(),cpu=process.cpuUsage();profileState='SAMPLING';
            profileTimer=setTimeout(()=>{
              if(session!==candidate)return;
              candidate.post('Profiler.stop',(error,res)=>{
                if(error)return fail();
                try{lastProfile=summarizeProfile(res?.profile,now(),process.cpuUsage(cpu),now()-started);profileState=lastProfile?'CAPTURED':'UNAVAILABLE';}
                catch{profileState='UNAVAILABLE';}
                finally{try{candidate.disconnect();}catch{}if(session===candidate)session=null;}
              });
            },75000);profileTimer.unref();
          });
        });
      });
    }catch{try{candidate?.disconnect();}catch{}session=null;profileState='UNAVAILABLE';}
  }
  if(profile){startProfile();repeatTimer=setInterval(startProfile,15*60000);repeatTimer.unref();}
  function snapshot(){
    const at=now(),count=Number(histogram.count)||0,cpu=process.cpuUsage(cpuStart),elu=performance.eventLoopUtilization(eluStart);
    phase('PUBLICATION_TAIL');
    const value={node:process.version,websocket:typeof WebSocket==='function'?'AVAILABLE':'UNAVAILABLE',
      observedAt:at,sampledSince:since,samples:count,
      eventLoopMaxMs:count?ms(histogram.max):null,eventLoopP99Ms:count?ms(histogram.percentile(99)):null,
      cpuMs:round((cpu.user+cpu.system)/1000),loopUtilization:round(elu.utilization*100)/100,
      gc:{count:gcCount,totalMs:round(gcTotal),maxMs:round(gcMax)},phases:phaseRows.slice(-10),
      profileState,profile:lastProfile};
    histogram.reset();since=at;cpuStart=process.cpuUsage();eluStart=performance.eventLoopUtilization();gcCount=0;gcMax=0;gcTotal=0;phaseStart=null;
    return value;
  }
  function close(){histogram.disable();gc.disconnect();clearInterval(repeatTimer);clearTimeout(profileTimer);try{session?.disconnect();}catch{}session=null;}
  return {snapshot,startCycle,phase,close};
}
module.exports={createPaperRuntimeHealth,summarizeProfile};
