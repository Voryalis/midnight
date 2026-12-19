'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const script=['plan.js','site.js'].map(f=>fs.readFileSync(__dirname+'/../'+f,'utf8')).join('\n');
async function run(limit,mode){
  let times=[240,300];
  class Event{constructor(type,props){Object.assign(this,props,{type})}}
  const pair=[0,1].map(i=>({
    className:'irs-handle',matches:()=>false,closest:()=>null,isConnected:true,getClientRects:()=>[1],
    getBoundingClientRect:()=>({left:times[i]*2/3,width:20,height:20,top:0}),
    dispatchEvent(e){
      if(e.type!==mode+'move')return;
      const val=Math.round((e.clientX-10)/40)*60;
      times[i]=i?Math.min(limit,times[0]+240,Math.max(times[0]+60,val)):
        Math.max(240,times[1]-240,Math.min(times[1]-60,val));
    }
  }));
  const document={querySelectorAll:s=>s==='.irs-handle'?pair:[],body:{get innerText(){
    return 'Start time: ['+String(times[0]/60).padStart(2,'0')+':00] ENDTIME: ['+String(times[1]/60).padStart(2,'0')+':00]';
  }}};
  const go=vm.runInNewContext(script+'\nsetIntervalOnPage',{document,window:{},setTimeout:f=>f(),MouseEvent:Event,PointerEvent:Event,KeyboardEvent:Event,
    chrome:{runtime:{onMessage:{addListener(){}},sendMessage:async()=>null}},getComputedStyle:()=>({visibility:'visible',opacity:'1'})});
  const p={start:'18:00',end:'21:00'};
  if(limit===1080){
    await assert.rejects(go(p),/stopped 17:00–18:00.*End handle stopped short/);
  }else{
    assert.equal(await go(p),true);assert.deepEqual(times,[1080,1260]);
  }
  console.log('PASS',mode,limit/60,times);
}
(async()=>{for(const mode of ['mouse','pointer'])for(const limit of [1080,1320])await run(limit,mode)})().catch(e=>{console.error(e);process.exitCode=1});
