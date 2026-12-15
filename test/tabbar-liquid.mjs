import fs from 'node:fs';import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
const html=fs.readFileSync(new URL('../app/assets/index.html',import.meta.url),'utf8');
const motion=fs.readFileSync(new URL('../app/assets/tabbar-motion.js',import.meta.url),'utf8');

/* ① CSS：液滴质感要素齐备 */
assert.ok(/#tabPill::before/.test(html),'气泡要有湿润高光');
assert.ok(/will-change:\s*transform, left, width/.test(html),'气泡要声明 will-change');
assert.ok(/cubic-bezier\(\.34, 1\.4, \.5, 1\)/.test(html),'滑动要用弹性曲线');
assert.ok(/\.tabripple/.test(html) && /@keyframes tabRipple/.test(html),'点击要有涟漪');
assert.ok(/scale\(1\.04, \.88\)/.test(html),'按下要压扁成液滴');
assert.ok(/#tabbar\.pill-settle #tabPill \{ animation: tabPillSettle \.52s/.test(html),'落位要有回弹动画');
assert.ok(/@media \(prefers-reduced-motion: reduce\)[\s\S]{0,400}\.tabripple \{ animation: none/.test(html),
  'reduced-motion 要关掉涟漪');

/* ② 行为：搭一个真 DOM 跑 motion 脚本 */
const dom=new JSDOM(html,{url:'https://local/',runScripts:'outside-only',pretendToBeVisual:true});
const w=dom.window,doc=w.document;
/* WebView/jsdom 没有布局：手工给出每个 tab 的位置尺寸 */
const bar=doc.getElementById('tabbar'),pill=doc.getElementById('tabPill');
const bus=doc.getElementById('tabBus'),metro=doc.getElementById('tabMetro');
const geo={tabBus:{left:6,width:120},tabMetro:{left:130,width:150}};
function layout(){
  bar.getBoundingClientRect=()=>({left:0,top:0,width:282,height:64,right:282,bottom:64});
  for(const [el,g] of [[bus,geo.tabBus],[metro,geo.tabMetro]]){
    Object.defineProperty(el,'offsetLeft',{get:()=>g.left,configurable:true});
    Object.defineProperty(el,'offsetWidth',{get:()=>g.width,configurable:true});
    el.getBoundingClientRect=()=>({left:g.left,top:6,width:g.width,height:52,right:g.left+g.width,bottom:58});
  }
  let pl=6,pw=120;
  pill.getBoundingClientRect=()=>({left:pl,top:6,width:pw,height:52,right:pl+pw,bottom:58});
}
layout();
w.eval(motion);
assert.equal(bar.getAttribute('data-motion-bound'),'1','脚本要绑定到底栏');

const ev=(type,init)=>{const e=new w.Event(type,{bubbles:true,cancelable:true});Object.assign(e,init);return e;};
function touch(el,type,x,y){
  const t={clientX:x,clientY:y};
  /* 事件必须派发到真实元素上再冒泡到 document，否则 e.target 是 document，
     inside() 判断不成立 */
  el.dispatchEvent(ev(type,{touches:type==='touchend'?[]:[t]}));
}
/* 按下 → 压扁 */
touch(bus,'touchstart',40,30);
assert.ok(bar.classList.contains('pill-pressed'),'按下要有按压态');

/* 横拖 → 跟手 + 拉长 + 拖动态 */
touch(bus,'touchmove',60,30);
touch(bus,'touchmove',150,31);
assert.ok(bar.classList.contains('pill-dragging'),'横拖要进拖动态');
assert.ok(!bar.classList.contains('pill-pressed'),'拖动时要退出按压态');
const tr=pill.style.transform;
assert.ok(/translateX\(/.test(tr),'气泡要跟手平移：'+tr);
const sx=Number((/scale\(([\d.]+)\s*,/.exec(tr)||[])[1]);
const sy=Number((/scale\([\d.]+\s*,\s*([\d.]+)\)/.exec(tr)||[])[1]);
assert.ok(sx>1.000,'拖动要横向拉长：'+tr);
assert.ok(sy<1.000,'拖动要纵向压扁：'+tr);
assert.ok(/skewX\(/.test(tr),'拖动要有剪切倾斜：'+tr);

/* 松手越过中线 → 切到另一个 tab 并回弹 */
let metroClicked=0;
metro.addEventListener('click',()=>{metroClicked++;});
touch(bus,'touchend');
assert.equal(metroClicked,1,'拖到另一侧松手要替用户切 tab');
assert.equal(pill.style.transform,'','松手后要清掉形变');
assert.ok(bar.classList.contains('pill-settle'),'松手要有回弹动画');
assert.equal(pill.style.left,geo.tabMetro.left+'px','气泡要吸附到最近的 tab');
assert.equal(pill.style.width,geo.tabMetro.width+'px','气泡宽度要跟目标 tab 一致');

/* ②a 位移限位：拖到底栏外时气泡不能跟着跑出去（会被 overflow 裁掉） */
{
  const g2={tabBus:{left:6,width:120},tabMetro:{left:130,width:150}};
  Object.assign(geo,g2);
  layout();
  bar.classList.remove('pill-settle','pill-dragging','pill-pressed');
  touch(bus,'touchstart',40,30);
  touch(bus,'touchmove',40+900,31);      // 往右狠拽 900px
  const tr2=pill.style.transform;
  const dx2=Number((/translateX\((-?[\d.]+)px\)/.exec(tr2)||[])[1]);
  const center=geo.tabBus.left+geo.tabBus.width/2;
  const lastCenter=geo.tabMetro.left+geo.tabMetro.width/2;
  const moved=center+dx2;
  assert.ok(isFinite(dx2),'应有位移：'+tr2);
  assert.ok(moved<=lastCenter+22.5,'右拖不能越出最后一个 tab 中心+橡皮筋：'+moved+' > '+(lastCenter+22.5));
  touch(bus,'touchend');
  /* 往左狠拽也不能出界 */
  bar.classList.remove('pill-settle','pill-dragging');
  touch(metro,'touchstart',200,30);
  touch(metro,'touchmove',200-900,31);
  const tr3=pill.style.transform;
  const dx3=Number((/translateX\((-?[\d.]+)px\)/.exec(tr3)||[])[1]);
  const mc=geo.tabMetro.left+geo.tabMetro.width/2;
  const firstCenter=geo.tabBus.left+geo.tabBus.width/2;
  assert.ok(mc+dx3>=firstCenter-22.5,'左拖不能越出第一个 tab 中心-橡皮筋：'+(mc+dx3));
  touch(metro,'touchend');
  bar.classList.remove('pill-settle');
}

/* ②b 点击涟漪：非触摸的 pointerdown 要在落点生成一圈高光 */
const pev=new w.Event('pointerdown',{bubbles:true,cancelable:true});
Object.assign(pev,{pointerType:'mouse',clientX:70,clientY:30});
metro.dispatchEvent(pev);
const rp=doc.querySelector('.tabripple');
assert.ok(rp,'点击落点要生成涟漪节点');
assert.ok(Number(parseFloat(rp.style.width))>0,'涟漪要有尺寸');
doc.dispatchEvent(new w.Event('pointerup',{bubbles:true,cancelable:true}));

/* ③ 纵向手势不抢页面滚动 */
bar.classList.remove('pill-settle');
touch(bus,'touchstart',40,30);
touch(bus,'touchmove',40,80);
assert.ok(!bar.classList.contains('pill-dragging'),'纵向手势不该进拖动态');

console.log('PASS 底栏液滴：跟手位移/速度形变/剪切/吸附切换/涟漪/纵向让位/reduced-motion');
