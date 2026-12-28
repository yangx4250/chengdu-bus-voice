import fs from 'node:fs';import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
const html=fs.readFileSync(new URL('../app/assets/index.html',import.meta.url),'utf8');
const motion=fs.readFileSync(new URL('../app/assets/tabbar-motion.js',import.meta.url),'utf8');

/* 抽出 index.html 里真正的 bindTabbar 绑定块，配合液滴脚本在真 DOM 上跑。
   这是关键回归：液滴脚本绝不能把生产切页拦掉（否则只能点击，滑不动）。 */
const s=html.indexOf('(function bindTabbar()');
const e=html.indexOf('})();',s)+5;
assert.ok(s>0&&e>s,'要找到 bindTabbar');
let bind=html.slice(s,e);
/* 桩掉外部依赖，让绑定块能独立执行 */
const dom=new JSDOM('<div id="tabbar"><div id="tabPill"></div><button id="tabBus" class="tabbtn on"></button><button id="tabMetro" class="tabbtn"></button><button id="tabRoute" class="tabbtn"></button><button id="settingsBtn" class="tabbtn"></button></div>',{runScripts:'outside-only',pretendToBeVisual:true});
const w=dom.window,doc=w.document,$=id=>doc.getElementById(id);
const bar=$('tabbar'),pill=$('tabPill'),bus=$('tabBus'),metro=$('tabMetro');
w.$=$;  /* 生产代码里的 $ 是全局函数 */
const geo={tabBus:{left:6,width:120},tabMetro:{left:130,width:150}};
const br=()=>({left:0,width:282,top:0,height:64});
bar.getBoundingClientRect=br;
for(const [el,g] of [[bus,geo.tabBus],[metro,geo.tabMetro]]){
  Object.defineProperty(el,'offsetLeft',{get:()=>g.left});
  Object.defineProperty(el,'offsetWidth',{get:()=>g.width});
  el.getBoundingClientRect=()=>({left:g.left,width:g.width,top:6,height:52});
}
pill.getBoundingClientRect=()=>({left:parseFloat(pill.style.left)||6,width:parseFloat(pill.style.width)||120,top:6,height:52});

/* 生产绑定用的外部函数桩 */
let navigations=[];
w.view={name:'home'};
w.openMetroPick=()=>{navigations.push('metro');w.view.name='metroPick';};
w.renderMetroPickList=()=>{};
w.refreshYibinSites=()=>{};
w.catchUpHome=()=>{navigations.push('home');};
w.showView=n=>{navigations.push(n);};
w.currentTabBtn=()=>w.view.name==='home'?bus:metro;
w.updateTabbar=()=>{};
w.bindTabbarScrollHide=()=>{};
w.syncTabbarReserve=()=>{};
w.detectKeyboard=()=>{};
w.TAB_DROP_W=66;
w.moveTabPill=(btn)=>{const g=btn===bus?geo.tabBus:geo.tabMetro;pill.style.width=g.width+'px';pill.style.left=g.left+'px';};
w.requestAnimationFrame=cb=>cb();
w.setTimeout=setTimeout;
w.Date=Date;

/* 先跑液滴脚本，再跑生产绑定（真机顺序：脚本随页面加载，绑定在初始化时执行） */
w.eval(motion);
w.eval(bind);

function ev(el,type,x,y=0){const e=new w.Event(type,{bubbles:true,cancelable:true});
  Object.defineProperty(e,'touches',{value:type==='touchend'||type==='touchcancel'?[]:[{clientX:x,clientY:y}]});el.dispatchEvent(e);}

/* 关键：从公交往右滑到轨道 → 必须真的切页（不能只剩点击） */
ev(bus,'touchstart',40,0);
ev(bus,'touchmove',100,1);
ev(bus,'touchmove',220,2);   // 越过中线
ev(bus,'touchend',220);
assert.ok(navigations.includes('metro'),'向右滑必须切到轨道页（当前只能点击是回归）');
const expLeft=geo.tabMetro.left;
assert.equal(pill.style.left,expLeft+'px','气泡吸附到轨道 tab 正中');
console.log('✓ 向右滑切到轨道页，气泡吸附');

/* 反向：轨道滑回公交 */
navigations=[];
w.view.name='metroPick';
ev(metro,'touchstart',200,0);
ev(metro,'touchmove',140,1);
ev(metro,'touchmove',30,2);
ev(metro,'touchend',30);
assert.ok(navigations.includes('home')||navigations.includes('metroPick'),'向左滑必须触发返回公交');
console.log('✓ 向左滑切回公交页');

/* 出界：狠拽时气泡 left 被生产绑定限位，不能冲出底栏 */
ev(bus,'touchstart',40,0);
ev(bus,'touchmove',40+900,1);
const left=parseFloat(pill.style.left)||0;
const width=parseFloat(pill.style.width)||120;
console.log('右拽极限 left=',left,'width=',width,'右端=',left+width);
assert.ok(left+width<=282,'气泡右端不能出底栏：'+(left+width));
ev(bus,'touchend');
console.log('✓ 狠拽出界被生产限位挡住');

/* 液滴形变仍生效（两者不打架） */
bar.classList.remove('pill-settle');
ev(bus,'touchstart',40,0);
ev(bus,'touchmove',120,1);
assert.ok(/scale\(/.test(pill.style.transform),'生产切页在时液滴形变仍生效');
ev(bus,'touchend');
console.log('✓ 液滴形变与生产切页共存');

console.log('PASS 底栏滑动切页与液滴形变共存：滑得到另一边、不出界、形变还在');
