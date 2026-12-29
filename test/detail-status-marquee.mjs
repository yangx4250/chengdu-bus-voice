import fs from 'node:fs';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
const html=fs.readFileSync(new URL('../app/assets/index.html',import.meta.url),'utf8');

assert.ok(/\.dstatusrow #lvbuses \{[^}]*overflow-x: auto; overflow-y: hidden;/.test(html),'运营状态行要允许横向滚动');
assert.ok(/\.dstatusrow #lvbuses \{[\s\S]{0,300}scrollbar-width: none;/.test(html),'状态行滚动条要隐藏');
assert.ok(/\.dstatusrow #lvbuses \.lvb-empty \{ min-width: 0; overflow: visible; text-overflow: clip; \}/.test(html),'预计发车时间不能被省略号截断');
assert.ok(/function startLvbMarquee\(\)/.test(html),'要有状态行自动滚动函数');
assert.ok(/max = \(box\.scrollWidth \|\| 0\) - \(box\.clientWidth \|\| 0\)/.test(html),'只在内容超出可用宽度时滚动');
assert.ok(/function renderLineBuses\(\) \{\s*renderLineBusesCore\(\);\s*startLvbMarquee\(\);\s*\}/.test(html),'每次重画状态行后都要重新启动滚动');
assert.ok(/prefers-reduced-motion: reduce/.test(html) && /lvbMarqueeRaf/.test(html),'减少动态效果系统设置下不自动滚，且能取消旧动画');

const start=html.indexOf('  var lvbMarqueeRaf = 0;');
const end=html.indexOf('  function renderLineBusesCore()',start);
assert.ok(start>=0 && end>start);
const dom=new JSDOM('<div id="lvbuses"></div>',{runScripts:'outside-only'});
try {
  const w=dom.window;
  w.$=id=>w.document.getElementById(id);
  let rafCb=null;
  w.requestAnimationFrame=cb=>{ rafCb=cb; return 1; };
  w.cancelAnimationFrame=()=>{ rafCb=null; };
  w.matchMedia=()=>({matches:false});
  w.eval(html.slice(start,end));
  const box=w.document.getElementById('lvbuses');
  // jsdom 连接状态默认为 false，临时模拟挂在文档上
  Object.defineProperty(box,'isConnected',{get:()=>true});
  let scrollW=320;
  Object.defineProperty(box,'scrollWidth',{get:()=>scrollW});
  Object.defineProperty(box,'clientWidth',{get:()=>100});
  w.startLvbMarquee();
  assert.ok(typeof rafCb==='function','滚动函数要启动 requestAnimationFrame');
  // 跳过开头 700ms 停顿，再推进时间
  rafCb(0);
  assert.equal(box.scrollLeft,0,'暂停期间不移动');
  for (let t=50; t<=1000; t+=50) rafCb(t);
  assert.ok(box.scrollLeft>0,'超过可用宽度后应开始自动滚动');
  assert.ok(box.scrollLeft<=220,'滚动位置不能超过内容末端');
  assert.ok(box.classList.contains('lvb-scrollable'),'滚动时标记可滚动状态');
  // 内容能放下时不应滚动
  scrollW=90;
  box.scrollLeft=10;
  rafCb(1050);
  assert.equal(box.scrollLeft,0,'内容放得下时不滚动');
  console.log('PASS 运营状态行：预计发车时间超出宽度自动滚动，不换行不被时刻表遮挡');
} finally { dom.window.close(); }
