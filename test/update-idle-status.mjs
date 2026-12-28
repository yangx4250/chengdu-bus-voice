import fs from 'node:fs';import assert from 'node:assert/strict';import { JSDOM } from 'jsdom';
const html=fs.readFileSync(new URL('../app/assets/index.html',import.meta.url),'utf8');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const dom=new JSDOM(html,{url:'https://app.local/',runScripts:'dangerously',pretendToBeVisual:true,beforeParse(w){
  w.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}});
  w.speechSynthesis=undefined;
  let seq=0;const tasks={};let polls=0;
  w.AndroidBus={backend:()=>'',updateVersion:()=>JSON.stringify({name:'3.1.3',code:304}),
    start:m=>{const id='t'+(++seq);tasks[id]={state:'ok',data:[]};return id;},
    poll:id=>JSON.stringify(tasks[id]||{state:'running'}),
    location:()=>'30.65,104.06',navApps:()=>JSON.stringify({apps:[],fallback:true}),
    speechNotificationAudio:()=>true,watchNativeSpeech:()=>true,status:()=>'{}',setUiMode:()=>{},
    watchStatus:()=>JSON.stringify({running:false}),
    city:()=>JSON.stringify({cityId:'007',city:'成都',covered:true}),
    updateCheck:()=>{},updatePoll:()=>{polls++;return JSON.stringify(polls===1?{state:'checking',data:{}}:{state:'idle',data:{}});}};
  for(const k of ['cdbus.eula.seen','cdbus.guide.seen.v3','cdbus.fontPicked'])w.localStorage.setItem(k,'1');
}});
try{
  await new Promise(r=>dom.window.addEventListener('load',r,{once:true}));
  await wait(1700);
  const d=dom.window.document;
  assert.equal(d.getElementById('updState').textContent,'已是最新版本','静默检查 idle 后状态不能停在“正在检查…”');
  assert.notEqual(d.getElementById('updState').textContent,'正在检查…');
  console.log('PASS 静默检查无更新后状态更新为已是最新版本，不再卡正在检查');
}finally{dom.window.close();}
