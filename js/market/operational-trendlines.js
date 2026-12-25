/* Shared operational Desk geometry. Pure, causal, unchanged Desk scoring.
 * Separate from legacy strategy/backtest geometry until forward validation. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.EncryptosOperationalLines=factory();})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';
const LIMIT={'5m':144,'15m':64,'1h':96,'4h':72};
const STEP={'1m':60,'3m':180,'5m':300,'15m':900,'30m':1800,'1h':3600,'4h':14400,'1d':86400};
function compute(rows,tf,asOfSec){
 tf=String(tf).toLowerCase();
 const step=STEP[tf];if(!step||!Number.isFinite(asOfSec)||!Array.isArray(rows))return null;
 const end=Math.floor(asOfSec/step)*step;
 const candles=rows.filter(b=>Number.isFinite(b?.time)&&b.time+step<=end).slice(-(LIMIT[tf]||159));
 if(candles.length<20||!candles.every((b,i)=>b.time===end-(candles.length-i)*step&&[b.open,b.high,b.low,b.close].every(x=>Number.isFinite(x)&&x>0)&&b.low<=Math.min(b.open,b.close)&&b.high>=Math.max(b.open,b.close)))return null;
 var ci=candles.length-1,atr=new Array(candles.length).fill(0),pr=Math.max(1e-9,candles[0].high-candles[0].low);atr[0]=pr;
 for(var i=1;i<candles.length;i++){var bar=candles[i],pc=candles[i-1].close;pr=(pr*13+Math.max(bar.high-bar.low,Math.abs(bar.high-pc),Math.abs(bar.low-pc)))/14;atr[i]=pr;}
    var hi=[],lo=[];
    for(var p=Math.max(1,ci-135);p<=ci-1;p++){
      if(candles[p].high>=candles[p-1].high&&candles[p].high>=candles[p+1].high&&!(candles[p].high===candles[p-1].high&&candles[p].high===candles[p+1].high))hi.push({idx:p,time:candles[p].time,price:candles[p].high});
      if(candles[p].low<=candles[p-1].low&&candles[p].low<=candles[p+1].low&&!(candles[p].low===candles[p-1].low&&candles[p].low===candles[p+1].low))lo.push({idx:p,time:candles[p].time,price:candles[p].low});
    }
    function fitLine(pivs,isLtb){
      if(pivs.length<2)return {primary:null,active:null,broken:null};
      var top=pivs.slice().sort(function(a,b){return isLtb?(b.price-a.price):(a.price-b.price);}).slice(0,14),mp=new Map();
      top.concat(pivs.slice(-16)).forEach(function(x){mp.set(x.idx,x);});
      var pool=Array.from(mp.values()).sort(function(a,b){return a.idx-b.idx;}),bA=null,sA=-1e9,bB=null,sB=-1e9;
      for(var a=0;a<pool.length-1;a++){
        for(var b=a+1;b<pool.length;b++){
          var p1=pool[a],p2=pool[b],sp=p2.idx-p1.idx;
          if(sp<3||(isLtb&&p2.price>=p1.price*0.9992)||(!isLtb&&p2.price<=p1.price*1.0008))continue;
          var slp=(p2.price-p1.price)/sp,rA=Math.max(atr[p2.idx]||0,p2.price*0.0025);
          if(Math.abs(slp)>rA*1.45)continue;
          var vio=false,tch=0,brk=false,bI=-1,bT=0,bC=0,bL=0;
          for(var k=p1.idx;k<=ci;k++){
            var br=candles[k],lp=p1.price+slp*(k-p1.idx); if(lp<=0){vio=true;break;}
            var aK=Math.max(atr[k]||rA,br.close*0.002),bTol=aK*0.16,tTol=Math.max(aK*0.28,lp*0.0018);
            if(k<=p2.idx){
              if((isLtb&&br.close>lp+bTol)||(!isLtb&&br.close<lp-bTol)){vio=true;break;}
              if((isLtb&&Math.abs(br.high-lp)<=tTol)||(!isLtb&&Math.abs(br.low-lp)<=tTol))tch++;
            }else if(!brk){
              if(isLtb){
                if(Math.abs(br.high-lp)<=tTol&&br.close<=lp*1.0004)tch++;
                if(br.close>lp*1.0003&&(br.close>br.open||br.close>lp+bTol)){brk=true;bI=k;bT=br.time;bC=br.close;bL=lp;}
              }else{
                if(Math.abs(br.low-lp)<=tTol&&br.close>=lp*0.9996)tch++;
                if(br.close<lp*0.9997&&(br.close<br.open||br.close<lp-bTol)){brk=true;bI=k;bT=br.time;bC=br.close;bL=lp;}
              }
            }
          }
          if(vio)continue; tch=Math.max(2,tch);
          var cL=p1.price+slp*(ci-p1.idx),cC=candles[ci].close; if(cL<=0)continue;
          var cd={id:'desk_'+(isLtb?'ltb':'lta')+'_'+tf+'_'+p1.time+'_'+p2.time,auto:true,idx1:p1.idx,idx2:p2.idx,drawnTime:p1.time,confirmedTime:p2.time,spanBars:sp,kind:isLtb?'LTB':'LTA',tf:tf,t1:p1.time,p1:p1.price,t2:p2.time,p2:p2.price,touches:tch,broken:brk,breakIdx:bI,breakTime:bT,breakClose:bC,breakLinePrice:bL,currentLinePrice:cL};
          if(brk){var sn=ci-bI;if(sn<=24&&(isLtb?cC>=bL*0.994:cC<=bL*1.006)){var sb=tch*22+Math.min(35,sp*0.9)-sn*1.8;if(sb>sB){sB=sb;bB=cd;}}}
          else{var da=Math.abs(cL-cC)/Math.max(rA,1e-9);if(da<=8.5){var sa=tch*24+Math.min(35,sp*0.85)-da*4.2;if(sa>sA){sA=sa;bA=cd;}}}
        }
      }
      return {primary:(bB&&(ci-bB.breakIdx<=16||!bA))?bB:(bA||bB),active:bA,broken:bB};
    }

 const ltb=fitLine(hi,true),lta=fitLine(lo,false);
 return {version:1,tf,closedAt:end,lastClose:candles[ci].close,samples:candles.length,
   ltb:ltb.primary,activeLtb:ltb.active,brokenLtb:ltb.broken,lta:lta.primary,activeLta:lta.active,brokenLta:lta.broken};
}
return {compute,STEP};
});
