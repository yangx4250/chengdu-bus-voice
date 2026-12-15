import fs from 'node:fs';import assert from 'node:assert/strict';import {JSDOM} from 'jsdom';
const motion=fs.readFileSync(new URL('../app/assets/tabbar-motion.js',import.meta.url),'utf8');
const patch=fs.readFileSync(new URL('../tools/hotpatch-tabbar-swipe.js',import.meta.url),'utf8');
const dom=new JSDOM('<div id="tabbar"><div id="tabPill"></div><button id="tabBus" class="tabbtn on"></button><button id="tabMetro" class="tabbtn"></button></div>',{runScripts:'outside-only'});
const w=dom.window,doc=w.document,$=id=>doc.getElementById(id);
const bar=$('tabbar'),pill=$('tabPill'),bus=$('tabBus'),metro=$('tabMetro');
const geo={tabBus:{left:6,width:120},tabMetro:{left:130,width:150}};
bar.getBoundingClientRect=()=>({left:0,width:282,top:0,height:64});
for(const [el,g] of [[bus,geo.tabBus],[metro,geo.tabMetro]]){
  Object.defineProperty(el,'offsetLeft',{get:()=>g.left});
  Object.defineProperty(el,'offsetWidth',{get:()=>g.width});
  el.getBoundingClientRect=()=>({left:g.left,width:g.width,top:6,height:52});
}
pill.getBoundingClientRect=()=>({left:parseFloat(pill.style.left)||6,width:parseFloat(pill.style.width)||120,top:6,height:52});
let selected=0;bus.onclick=()=>{};metro.onclick=()=>{selected++;};
/* 顺序模拟真机：底栏脚本先随 index.html 加载，热更新补丁后注入 */
w.eval(motion);w.eval(patch);
function ev(el,type,x,y=0){const e=new w.Event(type,{bubbles:true,cancelable:true});
  Object.defineProperty(e,'touches',{value:type==='touchend'?[]:[{clientX:x,clientY:y}]});el.dispatchEvent(e);}

/* 狠拽出界：气泡的实际视觉位置 = left + transformX，不能超出底栏 */
ev(bus,'touchstart',40,0);
ev(bus,'touchmove',40+900,1);
const left=parseFloat(pill.style.left)||0;
const tx=Number((/translateX\((-?[\d.]+)px\)/.exec(pill.style.transform)||[])[1])||0;
const visualCenter=left+tx+120/2;
console.log('left=',left,'translateX=',tx,'视觉中心=',visualCenter);
assert.ok(tx!==0,'液滴脚本要接管位移');
assert.ok(visualCenter<=282+22.5,'气泡视觉中心不能冲出底栏右端：'+visualCenter);
/* 补丁不该同时改 left（仍停在初始 tab 的 left） */
assert.equal(left,geo.tabBus.left,'热更新补丁不能再改 left（会与 transform 叠加）');
ev(bus,'touchend');
assert.equal(selected,1,'松手要切到另一个 tab，且只切一次');
console.log('PASS 热更新补丁后注入也不与液滴位移叠加，气泡不出界、切换只发生一次');
