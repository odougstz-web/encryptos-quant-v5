import {pairs,fromDetails} from './visible.mjs'
import {readFileSync,writeFileSync} from 'node:fs'
const batch={}
for(const s of pairs){
 batch[s]=fromDetails(s,JSON.parse(readFileSync(s.slice(0,-4)+'.json')))
 console.log(s,batch[s].orders.status,batch[s].levels?.status??"indisponível")
}
if(!pairs.every(s=>batch[s].orders.status==='ok'))process.exit(1)
writeFileSync('batch.json',JSON.stringify(batch))
