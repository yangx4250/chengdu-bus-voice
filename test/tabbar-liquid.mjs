import fs from 'node:fs';import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
const html=fs.readFileSync(new URL('../app/assets/index.html',import.meta.url),'utf8');
const motion=fs.readFileSync(new URL('../app/assets/tabbar-motion.js',import.meta.url),'utf8');

/* ① CSS：液滴质感要素齐备 */
/* 静止和原来一样（贴内沿、不鼓出），只有拖动时才鼓起 */
assert.ok(/#tabpill \{/i.test(html),'要有气泡样式');
const pillBlock=/#tabPill \{([^}]*)\}/.exec(html)[1];
assert.ok(/top:\s*5px/.test(pillBlock)&&/height:\s*calc\(100% - 10px\)/.test(pillBlock),
  '静止时贴长条内沿、不鼓出（和原来一样）');
assert.ok(!/width:\s*\d+px/.test(pillBlock),'静止宽度跟随 tab，不固定成窄药丸');
const dragBlock=/#tabbar\.pill-dragging #tabPill \{([^}]*)\}/.exec(html)[1];
assert.ok(/top:\s*-7px/.test(dragBlock)&&/height:\s*calc\(100% \+ 14px\)/.test(dragBlock),
  '拖动时才上下鼓起');
assert.ok(/#tabbar \{[\s\S]{0,1200}overflow:\s*visible/.test(html),'长条底栏不能裁掉鼓出的液滴');
assert.ok(/@media \(prefers-reduced-motion: reduce\)[\s\S]{0,600}pill-dragging #tabPill \{ top: 5px/.test(html),
  '减弱动画时拖动不鼓起');
assert.ok(/#tabPill::before/.test(html),'气泡要有湿润高光');
assert.ok(/will-change:\s*transform, left, width/.test(html),'气泡要声明 will-change');
assert.ok(/cubic-bezier\(\.34, 1\.4, \.5, 1\)/.test(html),'滑动要用弹性曲线');
assert.ok(/\.tabripple/.test(html) && /@keyframes tabRipple/.test(html),'点击要有涟漪');
assert.ok(/scale\(1\.04, \.88\)/.test(html),'按下要压扁成液滴');
assert.ok(/#tabbar\.pill-settle #tabPill \{ animation: tabPillSettle \.52s/.test(html),'落位要有回弹动画');
assert.ok(/@media \(prefers-reduced-motion: reduce\)[\s\S]{0,400}\.tabripple \{ animation: none/.test(html),
  'reduced-motion 要关掉涟漪');

/* ② 分工契约：motion 脚本只做形变，不能拦事件、不能写 translateX */
/* 排除注释后检测：注释里写了「绝不能 stopImmediatePropagation」，不能误伤 */
const motionCode=motion.split('\n').filter(l=>!/^\s*(\/\*|\*|\/\/)/.test(l)).join('\n');
assert.ok(!/stopImmediatePropagation\s*\(/.test(motionCode),'motion 不能拦掉 bindTabbar 的切页事件');
assert.ok(!/translateX\s*\(/.test(motionCode),'motion 不能写 translateX（会和 left 叠加出界）');
assert.ok(/pill\.style\.transform\s*=\s*\n?\s*"scale\(/.test(motion),'motion 只做 scale/skew 形变');
assert.ok(/bindTabbar\(\)/.test(html) && /Math\.max\(4, Math\.min\(drag\.width - drag\.pw - 4/.test(html),
  '生产 bindTabbar 要有位移限位（负责不出界）');
assert.ok(/__cdBusTabbarSwipePatch = true/.test(html),'新包要标记已接管，避免热更新补丁重装');

/* ③ 行为：搭真 DOM 跑 motion 脚本，验证形变反馈 */
const dom=new JSDOM(html,{url:'https://local/',runScripts:'outside-only',pretendToBeVisual:true});
const w=dom.window,doc=w.document;
const bar=doc.getElementById('tabbar'),pill=doc.getElementById('tabPill');
const bus=doc.getElementById('tabBus'),metro=doc.getElementById('tabMetro');
bar.getBoundingClientRect=()=>({left:0,top:0,width:282,height:64,right:282,bottom:64});
for(const [el,g] of [[bus,{left:6,width:120}],[metro,{left:130,width:150}]]){
  Object.defineProperty(el,'offsetLeft',{get:()=>g.left,configurable:true});
  Object.defineProperty(el,'offsetWidth',{get:()=>g.width,configurable:true});
  el.getBoundingClientRect=()=>({left:g.left,top:6,width:g.width,height:52,right:g.left+g.width,bottom:58});
}
pill.getBoundingClientRect=()=>({left:6,top:6,width:120,height:52,right:126,bottom:58});
w.eval(motion);
assert.equal(bar.getAttribute('data-motion-bound'),'1','脚本要绑定到底栏');

function touch(el,type,x,y){
  const e=new w.Event(type,{bubbles:true,cancelable:true});
  e.touches=type==='touchend'?[]:[{clientX:x,clientY:y}];
  el.dispatchEvent(e);
}
/* 按下 → 压扁 */
touch(bus,'touchstart',40,30);
assert.ok(bar.classList.contains('pill-pressed'),'按下要有按压态');
/* 横拖 → 速度形变（scale + skew），但不含 translateX */
touch(bus,'touchmove',60,30);
touch(bus,'touchmove',150,31);
assert.ok(bar.classList.contains('pill-dragging'),'横拖要进拖动态');
assert.ok(!bar.classList.contains('pill-pressed'),'拖动时退出按压态');
const tr=pill.style.transform;
assert.ok(!/translateX/.test(tr),'motion 不该写位移：'+tr);
const sx=Number((/scale\(([\d.]+)\s*,/.exec(tr)||[])[1]);
const sy=Number((/scale\([\d.]+\s*,\s*([\d.]+)\)/.exec(tr)||[])[1]);
assert.ok(sx>1.000,'拖动横向拉长：'+tr);
assert.ok(sy<1.000,'拖动纵向压扁：'+tr);
assert.ok(/skewX\(/.test(tr),'拖动带剪切：'+tr);
/* 松手 → 清形变 + 回弹（切页不归它） */
touch(bus,'touchend');
assert.equal(pill.style.transform,'','松手要清掉形变');
assert.ok(bar.classList.contains('pill-settle'),'松手要有回弹动画');

/* ④ 点击涟漪 */
const pev=new w.Event('pointerdown',{bubbles:true,cancelable:true});
Object.assign(pev,{pointerType:'mouse',clientX:70,clientY:30});
metro.dispatchEvent(pev);
const rp=doc.querySelector('.tabripple');
assert.ok(rp,'点击落点要生成涟漪节点');
assert.ok(Number(parseFloat(rp.style.width))>0,'涟漪要有尺寸');
doc.dispatchEvent(new w.Event('pointerup',{bubbles:true,cancelable:true}));

/* ⑤ 纵向手势让给页面滚动 */
bar.classList.remove('pill-settle');
touch(bus,'touchstart',40,30);
touch(bus,'touchmove',40,80);
assert.ok(!bar.classList.contains('pill-dragging'),'纵向手势不进拖动态');

console.log('PASS 底栏液滴：形变反馈/剪切/涟漪/回弹/纵向让位，且不拦切页不写位移');
