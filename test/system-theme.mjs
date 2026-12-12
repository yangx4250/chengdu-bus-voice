import fs from 'node:fs';
import assert from 'node:assert/strict';
import {JSDOM,VirtualConsole} from 'jsdom';
const html=fs.readFileSync(new URL('../app/assets/index.html',import.meta.url),'utf8');
let count=0;
for(const native of [false,true]) for(const initial of ['light','dark']) {
 let system=initial, listener;
 const calls=[],errors=[];
 const dom=new JSDOM(html,{runScripts:'dangerously',pretendToBeVisual:true,url:'https://local/',virtualConsole:new VirtualConsole(),beforeParse(w){
  w.scrollTo=()=>{};w.addEventListener('error',e=>errors.push(e.message));
  w.localStorage.setItem('cdbus.mode',initial==='dark'?'light':'dark');
  w.matchMedia=()=>({get matches(){return system==='dark'},addEventListener(event,fn){listener=fn;}});
  if(native)w.AndroidBus={getSystemUiMode:()=>system,setUiMode:m=>calls.push(m),backend:()=>'{}',setVolume(){},setView(){},note(){},alightStatus:()=>'{}'};
 }});
 try{
 const w=dom.window,doc=w.document,select=doc.getElementById('modeSelect');
 const actual=()=>doc.documentElement.getAttribute('data-mode')==='dark'?'dark':'light';
 const switchSystem=mode=>{system=mode;if(native)w.cdBusSystemThemeChanged(mode);else listener();};
 assert.equal(actual(),initial,'首次启动按系统配色，忽略旧版手动缓存');assert.equal(select.value,'system');
 switchSystem(initial==='dark'?'light':'dark');assert.equal(actual(),system);assert.equal(w.localStorage.getItem('cdbus.theme'),null,'系统变化不写手动偏好');
 select.value='dark';select.onchange();switchSystem('light');assert.equal(actual(),'dark');assert.equal(w.localStorage.getItem('cdbus.theme'),'dark');
 select.value='light';select.onchange();switchSystem('dark');assert.equal(actual(),'light');
 select.value='system';select.onchange();assert.equal(actual(),'dark');
 system='light';w.dispatchEvent(new w.Event('focus'));assert.equal(actual(),'light','恢复前台同步');
 if(native)assert.equal(calls.at(-1),'system');
 assert.equal(errors.length,0,errors.join('\n'));
 count++;console.log('✓ '+(native?'Android桥':'媒体查询')+' '+initial+'启动、运行切换、手动优先、恢复系统、前台同步通过');
 }finally{dom.window.close();}
}
console.log('系统主题回归通过：'+count+'组，无网络请求');
