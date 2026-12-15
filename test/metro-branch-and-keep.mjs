import fs from 'node:fs';import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
const html=fs.readFileSync(new URL('../app/assets/index.html',import.meta.url),'utf8');

/* 契约检查：三处必须成立，否则车标会消失/重复 */
const code=html.slice(html.indexOf('async function loadMetroTrains'),html.indexOf('function bindMetroRefresh'));
assert.ok(/catch \(e\) \{[\s\S]{0,200}if \(!metroTrains\.length\)/.test(code),
  '刷新失败时不能清空已有车标（只在本来无车时清）');
assert.ok(/var fresh = \(data && data\.trains\) \|\| \[\];[\s\S]{0,200}if \(fresh\.length\)/.test(code),
  '接口返回空列表不能覆盖已有车标');
assert.ok(/function dropTrainMarkByNo/.test(html),'要有按车号回收旧车标');
assert.ok(/function branchDotOf/.test(html)&&/function drawBranchTrain/.test(html),
  '支线站的车标不能丢（广都/五根松这类不在主线站表）');

/* 行为：主线上 3 辆车 + 支线上 1 辆车，都要画出来且不重复 */
const main=[{trainNo:'A1',stationName:'四河',nextStationName:'华阳'},
            {trainNo:'A2',stationName:'天府广场',nextStationName:'锦江宾馆'},
            {trainNo:'A3',stationName:'科学城',nextStationName:''}];
const branch=[{trainNo:'B1',stationName:'五根松',nextStationName:'广都'}];
const all=[...main,...branch];
const dist={data:[{lineNo:'01',startStation:'0120',endStation:'0121',distance:1200}]};
const dom=new JSDOM(html,{url:'file:///app/index.html',runScripts:'dangerously',pretendToBeVisual:true,
  beforeParse(w){
    w.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}});
    w.speechSynthesis=undefined;let seq=0;const tasks={};
    function route(m){
      if(m==='metroTrains')return {trains:all};
      if(m==='metroDistances')return dist;
      if(m==='metroStationNames')return {};
      return [];
    }
    w.AndroidBus={backend:()=>'',updateVersion:()=>JSON.stringify({name:'3.0.0',code:300}),
      start:(m)=>{const id='t'+(++seq);tasks[id]={state:'ok',data:route(m)};return id;},
      poll:id=>JSON.stringify(tasks[id]||{state:'running'}),
      location:()=>'30.65,104.06',navApps:()=>JSON.stringify({apps:[],fallback:true}),
      speechNotificationAudio:()=>true,watchNativeSpeech:()=>true,status:()=>'{}',setUiMode:()=>{},
      watchStatus:()=>JSON.stringify({running:false}),
      city:()=>JSON.stringify({cityId:'007',city:'成都',covered:true})};
    try{localStorage.setItem('cdbus.eula.seen','1');localStorage.setItem('cdbus.guide.seen.v3','1');}catch(e){}
  }});
const w=dom.window,doc=w.document;
await new Promise(r=>w.addEventListener('load',r,{once:true}));
w.cdBusSelectMetroLine('1');
await new Promise(r=>setTimeout(r,900));
const list=doc.getElementById('mlist');
const lay=()=>{
  const rows=[...list.querySelectorAll('.mtrow2')];
  rows.forEach((row,i)=>{row.getBoundingClientRect=()=>({top:i*60,height:52,left:0,width:360});
    row.querySelectorAll('.mtdot').forEach((d,j)=>d.getBoundingClientRect=()=>({left:j?270:60,top:i*60+26,width:20,height:20}));});
  const t=list.querySelector('.mtrack')||list;
  t.getBoundingClientRect=()=>({top:0,left:0,width:360,height:rows.length*60});
  const l=t.querySelector('.mtrain-layer');
  if(l)l.getBoundingClientRect=()=>({top:0,left:0,width:360,height:rows.length*60});
  list.querySelectorAll('.mb-dot').forEach((d,i)=>d.getBoundingClientRect=()=>({left:20,top:600+i*40,width:10,height:10}));
};
lay();
const btn=doc.getElementById('mrefresh');
for(const n of [1,2,3]){btn.onclick({});await new Promise(r=>setTimeout(r,400));lay();}
const marks=[...list.querySelectorAll('.mttrain2')];
const nos=marks.map(e=>e.getAttribute('data-train'));
assert.equal(marks.length,all.length,`4 辆车（含 1 辆支线车）都要画出车标，实际 ${marks.length}`);
assert.equal(nos.length,new Set(nos).size,`车标不能重复：${nos.length} 个 / ${new Set(nos).size} 种`);
assert.ok(nos.includes('B1'),'支线站（五根松）的车必须有车标，不能被丢掉');
console.log('PASS 地铁车标：主线+支线车都在、多次刷新不重复、刷新失败不清空');
w.close();process.exit(0);
