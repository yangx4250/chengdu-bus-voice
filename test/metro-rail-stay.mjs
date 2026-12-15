import fs from 'node:fs';import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
const html=fs.readFileSync(new URL('../app/assets/index.html',import.meta.url),'utf8');

/* 车次数据可在运行中替换：模拟「刚进终点站」→「接口已报出反方向下一站」 */
let trains=[];
const dist={data:[{lineNo:'02',startStation:'0201',endStation:'0202',distance:1200}]};
const dom=new JSDOM(html,{url:'file:///app/index.html',runScripts:'dangerously',pretendToBeVisual:true,
  beforeParse(w){
    w.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}});
    w.speechSynthesis=undefined;let seq=0;const tasks={};
    function route(m){
      if(m==='metroTrains')return {trains:trains};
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

/* 2号线 index0 = 犀浦，index1 = 天河路 */
trains=[{trainNo:'02013',stationName:'犀浦',nextStationName:''}];
w.cdBusSelectMetroLine('2');
await new Promise(r=>setTimeout(r,900));

const list=doc.getElementById('mlist');
const rows=[...list.querySelectorAll('.mtrow2')];
const LEFT_DOT=60, RIGHT_DOT=270;
const lay=()=>{
  rows.forEach((row,i)=>{
    row.getBoundingClientRect=()=>({top:i*60,height:52,left:0,width:360});
    row.querySelectorAll('.mtdot').forEach((d,j)=>{
      /* j=0 是 .mtrail.left 的圆点，j=1 是 .mtrail.right */
      d.getBoundingClientRect=()=>({left:j?RIGHT_DOT:LEFT_DOT,top:i*60+26,width:20,height:20});
    });
  });
  const t=list.querySelector('.mtrack')||list;
  t.getBoundingClientRect=()=>({top:0,left:0,width:360,height:rows.length*60});
  const l=t.querySelector('.mtrain-layer');
  if(l)l.getBoundingClientRect=()=>({top:0,left:0,width:360,height:rows.length*60});
};
lay();
const render=async()=>{
  doc.getElementById('mrefresh').onclick({});
  await new Promise(r=>setTimeout(r,400));
  lay();
  const m=list.querySelector('.mttrain2');
  return m?parseFloat(m.style.left):null;
};

/* ① 刚进终点站（没有下一站）：记下它停在哪条轨 */
const x1=await render();
assert.ok(x1!==null,'终点站的车要有车标');
const LEFT=LEFT_DOT+10-24, RIGHT=RIGHT_DOT+10+24;   /* 两条轨外侧的 x */
assert.ok(Math.abs(x1-LEFT)<2||Math.abs(x1-RIGHT)<2,`车标应贴在某一侧轨外，实际 x=${x1}`);
const side1=x1<180?'左':'右';

/* ② 接口马上报出反方向下一站（车其实还没离站）→ 必须还在原来那条轨 */
trains=[{trainNo:'02013',stationName:'犀浦',nextStationName:'天河路'}];
const x2=await render();
const side2=x2<180?'左':'右';
assert.equal(side2,side1,`车还没离站就不能跳到对面轨：进站时在${side1}轨，现在跑到了${side2}轨（x1=${x1} x2=${x2}）`);
assert.equal(x2,x1,'停站期间车标位置不应变化');

console.log('PASS 地铁车标：停站期间沿用进站那条轨，不会提前跑到对面');
w.close();process.exit(0);
