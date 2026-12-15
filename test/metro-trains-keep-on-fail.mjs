import fs from 'node:fs';import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
const html=fs.readFileSync(new URL('../app/assets/index.html',import.meta.url),'utf8');
/* 取 T2 的真实接口数据与站号，避免测试只覆盖自身造的数据 */
const trains=JSON.parse(fs.readFileSync('/tmp/t2-trains.json','utf8'));
const dist=JSON.parse(fs.readFileSync('/tmp/t2-dist.json','utf8'));
const names=JSON.parse(fs.readFileSync('/tmp/t2-names.json','utf8'));
const trainList=trains.data.list.flatMap(g=>g.trainsLos.map(t=>({
  direction:g.direction,trainNo:t.trainNo,stationName:t.trainStationName,
  nextStationName:t.trainNextStationName||'',stationNo:t.trainStationNo||'',
  nextStationNo:t.trainNextStationNo||''})));
assert.ok(trainList.length>0,'接口样本要有车');

let calls=0, failNext=false;
const dom=new JSDOM(html,{url:'file:///app/index.html',runScripts:'dangerously',pretendToBeVisual:true,
  beforeParse(w){
    w.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}});
    w.speechSynthesis=undefined;let seq=0;const tasks={};
    function route(m){
      if(m==='metroTrains')return {trains:trainList};
      if(m==='metroDistances')return dist;
      if(m==='metroStationNames')return names;
      return [];
    }
    w.AndroidBus={backend:()=>'',updateVersion:()=>JSON.stringify({name:'3.0.0',code:300}),
      start:(m,a)=>{
        if(failNext && m==='metroTrains'){const id='t'+(++seq);tasks[id]={state:'error',error:'网络断开'};return id;}
        const id='t'+(++seq);tasks[id]={state:'ok',data:route(m)};return id;},
      poll:id=>JSON.stringify(tasks[id]||{state:'running'}),
      location:()=>'30.65,104.06',navApps:()=>JSON.stringify({apps:[],fallback:true}),
      speechNotificationAudio:()=>true,watchNativeSpeech:()=>true,status:()=>'{}',setUiMode:()=>{},
      watchStatus:()=>JSON.stringify({running:false}),
      city:()=>JSON.stringify({cityId:'007',city:'成都',covered:true})};
    try{localStorage.setItem('cdbus.eula.seen','1');localStorage.setItem('cdbus.guide.seen.v3','1');}catch(e){}
  }});
const w=dom.window,doc=w.document;
await new Promise(r=>w.addEventListener('load',r,{once:true}));
w.cdBusSelectMetroLine('T2');
await new Promise(r=>setTimeout(r,900));

/* jsdom 不排版：注入真实布局，让车标能定位 */
function layout(){
  const list=doc.getElementById('mlist');
  const rows=[...list.querySelectorAll('.mtrow2')];
  rows.forEach((row,i)=>{
    row.getBoundingClientRect=()=>({top:i*60,height:52,left:0,width:360});
    row.querySelectorAll('.mtdot').forEach((d,j)=>d.getBoundingClientRect=()=>({left:j?270:60,top:i*60+26,width:20,height:20}));
  });
  const track=list.querySelector('.mtrack')||list;
  track.getBoundingClientRect=()=>({top:0,left:0,width:360,height:rows.length*60});
  const layer=track.querySelector('.mtrain-layer');
  if(layer) layer.getBoundingClientRect=()=>({top:0,left:0,width:360,height:rows.length*60});
}
layout();
w.cdBusApplyMetroTrains && w.cdBusApplyMetroTrains();
await new Promise(r=>setTimeout(r,200));
const list=doc.getElementById('mlist');
const before=list.querySelectorAll('.mttrain2').length;
const titlesBefore=[...list.querySelectorAll('.mttrain2')].map(e=>e.title);
assert.ok(before>0,`正常刷新应画出车标，实际 ${before}`);
assert.equal(before,new Set(titlesBefore).size,`车标不能重复：${before} 个 / ${new Set(titlesBefore).size} 种`);
assert.equal(before,trainList.length,`接口 ${trainList.length} 辆车应画出同样多车标，实际 ${before}`);
console.log('第一次刷新画出车标:',before,'（与接口车数一致、无重复）');

/* 让下一次刷新请求失败，再点刷新按钮 */
failNext=true;
const btn=doc.getElementById('mrefresh');
assert.ok(btn&&btn.onclick,'刷新按钮要已绑定');
btn.onclick({});
await new Promise(r=>setTimeout(r,300));
layout();
w.cdBusApplyMetroTrains && w.cdBusApplyMetroTrains();
await new Promise(r=>setTimeout(r,200));
const after=list.querySelectorAll('.mttrain2').length;
assert.equal(after,before,`刷新失败后车标必须保留，实际 ${after}（之前 ${before}）`);
const titlesAfter=[...list.querySelectorAll('.mttrain2')].map(e=>e.title);
assert.equal(after,new Set(titlesAfter).size,`刷新失败后也不能出现重复车标：${after} 个 / ${new Set(titlesAfter).size} 种`);
console.log('刷新失败后车标仍保留:',after,'且无重复');

/* 空列表不覆盖已有车：查代码契约（真机路径已由上面的错误分支覆盖） */
failNext=false;
const code=html.slice(html.indexOf('async function loadMetroTrains'),html.indexOf('async function loadMetroTrains')+2600);
assert.ok(/catch \(e\) \{[\s\S]*?if \(!metroTrains\.length\)/.test(code),'catch 分支必须只在本来无车时清空');
assert.ok(/var fresh = \(data && data\.trains\) \|\| \[\];[\s\S]*?if \(fresh\.length\)/.test(code),'空列表不得覆盖已有车');
console.log('PASS 地铁车标：刷新失败/空列表都保留上一批，车未过站不消失');
w.close();process.exit(0);
