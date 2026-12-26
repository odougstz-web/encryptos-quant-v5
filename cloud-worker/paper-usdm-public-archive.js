'use strict';
// Published, end-of-day market archives, independent of the live REST API.
// Never uses an alternate host for an unsuccessful real-time API call.
const {createHash}=require('node:crypto');
const {inflateRawSync}=require('node:zlib');
const H=3600000,D=24*H;
const HOST='https://data.binance.vision/data/futures/um/daily/klines/';
const MAX=128*1024;
const DAY_COUNT=13;
function parseZip(bytes,filename){
  // The official archive is a small ZIP with one CSV. Use central directory
  // sizes, including when the local header uses a data descriptor.
  const b=Buffer.from(bytes);
  if(b.length>MAX||b.length<22)throw Error('ARCHIVE_SIZE');
  let e=-1;
  for(let i=b.length-22;i>=Math.max(0,b.length-65557);i--){
    if(b.readUInt32LE(i)===0x06054b50&&i+22+b.readUInt16LE(i+20)===b.length){e=i;break;}
  }
  if(e<0||b.readUInt16LE(e+4)!==0||b.readUInt16LE(e+6)!==0||
    b.readUInt16LE(e+8)!==1||b.readUInt16LE(e+10)!==1)throw Error('ARCHIVE_DIRECTORY');
  const c=b.readUInt32LE(e+16);
  if(c>e-46||b.readUInt32LE(c)!==0x02014b50)throw Error('ARCHIVE_DIRECTORY');
  const flags=b.readUInt16LE(c+8),method=b.readUInt16LE(c+10),len=b.readUInt32LE(c+20),raw=b.readUInt32LE(c+24);
  const nameLen=b.readUInt16LE(c+28),off=b.readUInt32LE(c+42);
  if((flags&1)||![0,8].includes(method)||len>MAX||raw>MAX||c+46+nameLen>e||
    b.toString('utf8',c+46,c+46+nameLen)!==filename||off+30>c||b.readUInt32LE(off)!==0x04034b50||
    b.readUInt16LE(off+8)!==method)throw Error('ARCHIVE_MEMBER');
  const start=off+30+b.readUInt16LE(off+26)+b.readUInt16LE(off+28);
  if(start+len>c)throw Error('ARCHIVE_MEMBER');
  const out=method===0?b.subarray(start,start+len):inflateRawSync(b.subarray(start,start+len),{maxOutputLength:MAX});
  if(out.length!==raw)throw Error('ARCHIVE_LENGTH');
  return out.toString('utf8');
}
function parseDay(csv,start){
  const rows=[], seen=new Set();
  for(const line of csv.trim().split(/\r?\n/)){
    if(line.startsWith('open_time,'))continue;
    const p=line.split(',');if(p.length!==12||p.some(x=>x.trim()===''))throw Error('ARCHIVE_ROW');
    const a=p.map(Number),[t,o,h,l,c,v,end,q,n,b,bq]=a;
    if(!a.every(Number.isFinite)||!Number.isSafeInteger(t)||t%H||t<start||t>=start+D||
      end!==t+H-1||seen.has(t)||!(l>0&&l<=Math.min(o,c)&&Math.max(o,c)<=h)||
      !Number.isSafeInteger(n)||n<0||v<0||q<0||b<0||b>v||bq<0||bq>q)throw Error('ARCHIVE_ROW');
    seen.add(t);rows.push(a);
  }
  return rows.sort((a,b)=>a[0]-b[0]);
}
function aggregate(rows,width){
  const map=new Map(rows.map(a=>[a[0],a])),out=[];
  for(const start of [...new Set(rows.map(a=>Math.floor(a[0]/width)*width))].sort((a,b)=>a-b)){
    const bars=Array.from({length:width/H},(_,i)=>map.get(start+i*H));
    if(bars.some(b=>!b))continue; // no fabricated candle across an archive gap
    const sum=i=>bars.reduce((n,b)=>n+b[i],0);
    out.push([start,bars[0][1],Math.max(...bars.map(b=>b[2])),Math.min(...bars.map(b=>b[3])),bars.at(-1)[4],
      sum(5),start+width-1,sum(7),sum(8),sum(9),sum(10),0]);
  }
  return out;
}
function createPublicArchiveReader({fetcher=fetch,now=Date.now}={}){
  let blockedUntil=0;
  const daily=new Map();
  async function day(symbol,start){
    const date=new Date(start).toISOString().slice(0,10),name=symbol+'-1h-'+date;
    const key=symbol+':'+date;
    if(daily.has(key))return daily.get(key);
    if(now()<blockedUntil)return [];
    const url=HOST+symbol+'/1h/'+name+'.zip';
    const opt={redirect:'error',signal:AbortSignal.timeout(9000)};
    const zip=await fetcher(url,opt);
    if([403,418,429,451].includes(zip.status)){blockedUntil=now()+3600000;return [];}
    if(!zip.ok)return [];
    const bytes=Buffer.from(await zip.arrayBuffer());
    if(bytes.length>MAX)throw Error('ARCHIVE_SIZE');
    const sum=await fetcher(url+'.CHECKSUM',{...opt,signal:AbortSignal.timeout(9000)});
    if([403,418,429,451].includes(sum.status)){blockedUntil=now()+3600000;return [];}
    if(!sum.ok)return [];
    const checksum=(await sum.text()).trim().split(/\s+/);
    if(checksum.length!==2||checksum[1]!==name+'.zip'||!/^[a-f0-9]{64}$/i.test(checksum[0])||
      createHash('sha256').update(bytes).digest('hex')!==checksum[0].toLowerCase())throw Error('ARCHIVE_CHECKSUM');
    const rows=parseDay(parseZip(bytes,name+'.csv'),start);
    // Only cache completely published days; an absent/partial file can retry.
    if(rows.length===24){daily.set(key,rows);while(daily.size>35*DAY_COUNT)daily.delete(daily.keys().next().value);}
    return rows;
  }
  return async function(symbol,at=now(),options){
    if(!/^[A-Z0-9]{1,25}USDT$/.test(symbol)||!Number.isSafeInteger(at))return {};
    const end=Math.floor(at/D)*D,rows=[];
    const days=Array.isArray(options?.days)?[...new Set(options.days)].filter(d=>Number.isSafeInteger(d)&&d%D===0&&d<end&&d>=end-49*D).sort((a,b)=>b-a).slice(0,DAY_COUNT):Array.from({length:DAY_COUNT},(_,i)=>end-(i+1)*D);
    // Four-day 1h, thirteen-day 4h/1d, newest first. Bounded one request chain per coin.
    for(let i=0;i<days.length&&now()>=blockedUntil;i+=3){
      const results=await Promise.all(days.slice(i,i+3).map(d=>day(symbol,d).catch(()=>[])));
      rows.push(...results.flat());
    }
    const sorted=rows.sort((a,b)=>a[0]-b[0]);
    return {'1h':sorted,'4h':aggregate(sorted,4*H),'1d':aggregate(sorted,D)};
  };
}
module.exports={createPublicArchiveReader,parseZip,parseDay,aggregate};
