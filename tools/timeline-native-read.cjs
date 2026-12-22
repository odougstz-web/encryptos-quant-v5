'use strict';
// Offline reader for an authorized export of the encrypted archive.
// No network, no secret or raw values in logs by default.
const fs=require('node:fs');
const {keyFrom,unseal,FRAMES}=require('../cloud-worker/timeline-native-archive');
function readArchive(doc,key,{symbol,asOf=Date.now()}={}){
  if(!/^[A-Z0-9]{1,25}USDT$/.test(symbol||'')||!Number.isSafeInteger(asOf))throw Error('symbol/as-of required');
  const state=unseal(key,'state',doc.state), frames={};
  for(const [tf,cursor] of Object.entries(state.frames||{})){
    if(!FRAMES[tf])continue;
    const rows=[];
    for(const bucket of cursor.buckets||[]){
      const slot=String(bucket%600),record=doc.frames?.[tf]?.[slot];
      if(!record)continue;
      const b=unseal(key,'frames/'+tf+'/'+slot,record);
      if(b.bucket!==bucket||b.tf!==tf||b.observedAt>asOf||b.sourceBatchMs>asOf||!b.rows[symbol])continue;
      rows.push({bucket,sourceBatchMs:b.sourceBatchMs,observedAt:b.observedAt,
        fields:Object.fromEntries(b.fields.map((k,i)=>[k,b.rows[symbol][i]]))});
    }
    frames[tf]=rows;
  }
  return {symbol,asOf,source:'NATIVE_PANEL_OBSERVATIONS_NOT_CANDLES',frames};
}
if(require.main===module){
  const [input,symbol,iso,output]=process.argv.slice(2),key=keyFrom(process.env.TIMELINE_ARCHIVE_KEY||process.env.FIREBASE_SECRET);
  if(!input||!output||!key)throw Error('node tools/timeline-native-read.cjs archive.json SYMBOL ISO_TIMESTAMP private-output.json (key in environment)');
  const report=readArchive(JSON.parse(fs.readFileSync(input,'utf8')),key,{symbol,asOf:Date.parse(iso)});
  fs.writeFileSync(output,JSON.stringify(report,null,2),{mode:0o600,flag:'wx'});
  console.log('Private archive export complete; '+Object.entries(report.frames).map(([tf,r])=>tf+':'+r.length).join(' '));
}
module.exports={readArchive};
