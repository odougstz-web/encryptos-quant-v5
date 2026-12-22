'use strict';
// Offline import of an authorized historical export into an encrypted patch.
// No network requests, no automatic website collection.
const fs=require('node:fs');
const {keyFrom}=require('../cloud-worker/timeline-native-archive');
const {packHistory}=require('../cloud-worker/timeline-history-queue');
const [input,output,existing]=process.argv.slice(2);
if(!input||!output)throw Error('node tools/timeline-history-pack.cjs normalized-export.json encrypted-patch.json [existing-encrypted-historical.json]');
const key=keyFrom(process.env.TIMELINE_ARCHIVE_KEY||process.env.FIREBASE_SECRET);
if(!key)throw Error('private archive key required in environment');
const doc=JSON.parse(fs.readFileSync(input,'utf8')), prior=existing?JSON.parse(fs.readFileSync(existing,'utf8')):{};
if(doc.schema!=='encryptos.timeline.authorized-import.v1'||!Array.isArray(doc.rows))throw Error('unsupported export schema');
const groups=new Map();
for(const {symbol,tf,...r} of doc.rows){
 const id=symbol+'/'+tf;
 if(!groups.has(id))groups.set(id,[]);
 groups.get(id).push(r);
}
const patch={};
for(const [id,rows] of groups){
 const [symbol,tf]=id.split('/');
 if(id!==symbol+'/'+tf)throw Error('invalid key');
 patch['historical/'+id]=packHistory(key,symbol,tf,rows,prior?.[symbol]?.[tf]);
}
fs.writeFileSync(output,JSON.stringify(patch),{mode:0o600,flag:'wx'});
console.log('Encrypted historical patch prepared for '+groups.size+' symbol/frame groups. No database write performed.');
