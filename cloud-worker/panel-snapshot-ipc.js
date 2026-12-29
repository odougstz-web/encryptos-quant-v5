'use strict';
const fs=require('node:fs');
const path=require('node:path');
const DEFAULT_PATH='/tmp/eassets_standardized_latest.json';
const snapshotPath=()=>String(process.env.ENCRYPTOS_LOCAL_SNAPSHOT||DEFAULT_PATH).trim();
function fresh(snapshot,now,maxAgeMs){
  return snapshot?.schema==='encryptos.eassets.v2.matrix500'&&
    Number.isSafeInteger(snapshot.ts)&&snapshot.ts<=now&&now-snapshot.ts<=maxAgeMs&&
    Number.isSafeInteger(snapshot.coinCount)&&snapshot.coinCount>0&&
    snapshot.coins&&typeof snapshot.coins==='object'&&!Array.isArray(snapshot.coins)&&
    Object.keys(snapshot.coins).length>0;
}
function readSnapshot(file=snapshotPath(),now=Date.now(),maxAgeMs=28000){
  if(!file)return null;
  try{
    const snapshot=JSON.parse(fs.readFileSync(file,'utf8'));
    return fresh(snapshot,now,maxAgeMs)?snapshot:null;
  }catch(_){return null;}
}
function createSnapshotWriter(file=snapshotPath(),now=Date.now){
  let lastTs=0;
  return snapshot=>{
    if(!file||!fresh(snapshot,now(),28000)||snapshot.ts<=lastTs)return false;
    const tmp=path.join(path.dirname(file),'.'+path.basename(file)+'.'+process.pid+'.tmp');
    try{
      // One collector in the shared runner. Never expose partially written JSON,
      // update the timestamp, or retain separate market history.
      fs.writeFileSync(tmp,JSON.stringify(snapshot),{encoding:'utf8',mode:0o600});
      fs.renameSync(tmp,file);
      lastTs=snapshot.ts;
      return true;
    }catch(_){
      try{fs.unlinkSync(tmp);}catch(_){}
      return false;
    }
  };
}
// A future, malformed or expired remote timestamp cannot outrank a valid local
// receipt. Keep the original two-minute engine window and 28s local window.
function preferLocalSnapshot(current,local,now=Date.now()){
  return fresh(local,now,28000)&&(!fresh(current,now,120000)||local.ts>current.ts);
}
module.exports={snapshotPath,readSnapshot,createSnapshotWriter,preferLocalSnapshot};
