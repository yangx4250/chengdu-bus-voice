import fs from 'node:fs';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
const code=fs.readFileSync(new URL('../app/assets/tabbar-motion.js',import.meta.url),'utf8');
const patch=fs.readFileSync(new URL('../tools/hotpatch-tabbar-swipe.js',import.meta.url),'utf8');
const dom=new JSDOM('<div id="tabbar"><div id="tabPill"></div><button id="tabBus" class="tabbtn on"></button><button id="tabMetro" class="tabbtn"></button></div>',{runScripts:'outside-only'});
const w=dom.window,$=id=>w.document.getElementById(id),bar=$('tabbar');
let selected=0; const rect=(left,width)=>({left,right:left+width,width});
bar.getBoundingClientRect=()=>rect(0,400);
$('tabBus').getBoundingClientRect=()=>rect(0,200);$('tabMetro').getBoundingClientRect=()=>rect(200,200);
$('tabPill').getBoundingClientRect=()=>rect(parseFloat($('tabPill').style.left)||0,200);
$('tabBus').onclick=()=>{};$('tabMetro').onclick=()=>selected++;
function event(type,x,y=0){const e=new w.Event(type,{bubbles:true,cancelable:true});Object.defineProperty(e,'touches',{value:type==='touchend'||type==='touchcancel'?[]:[{clientX:x,clientY:y}]});$('tabMetro').dispatchEvent(e);}
try{
 w.eval(code);w.eval(code);w.eval(patch);
 event('touchstart',100);assert.ok(bar.classList.contains('pill-pressed'));
 event('touchmove',300);assert.ok(bar.classList.contains('pill-dragging'));
 event('touchend',300);assert.ok(bar.classList.contains('pill-settle'));assert.equal(selected,1);
 assert.ok(!bar.classList.contains('pill-dragging'));console.log('✓ 热更新手势接管时仍有按压、拉伸和松手回弹');
 event('touchstart',100);event('touchmove',101,100);assert.ok(!bar.classList.contains('pill-dragging'));assert.ok(!bar.classList.contains('pill-pressed'));
 console.log('✓ 纵向滚动取消气泡变形');
 event('touchstart',100);event('touchmove',300);event('touchcancel',300);assert.ok(!bar.classList.contains('pill-dragging'));
 w.dispatchEvent(new w.Event('blur'));assert.ok(!bar.classList.contains('pill-settle'));console.log('✓ 取消手势与切后台清理动画');
 const html=fs.readFileSync(new URL('../app/assets/index.html',import.meta.url),'utf8');assert.ok(html.includes('--g-blur: blur(18px) saturate(145%)'));assert.ok(html.includes('prefers-reduced-motion'));
 assert.ok(!html.includes('moveTabPill(onMetroTab ? tm : tb, false)'));console.log('✓ 磨砂样式、减弱动画偏好和切页过渡修正已包含');
}finally{w.close();}
