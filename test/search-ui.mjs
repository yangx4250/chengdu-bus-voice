import fs from 'node:fs';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
const html=fs.readFileSync(new URL('../app/assets/index.html',import.meta.url),'utf8');
const suggest=html.slice(html.indexOf('  var sugSeq = 0;'),html.indexOf('  /* 只有实时车辆、没有线路接口的城市',html.indexOf('  var sugSeq = 0;')));
const bindings=html.slice(html.indexOf('  $("go").onclick ='),html.indexOf('  /* 设置入口已移到底栏',html.indexOf('  $("go").onclick =')));
const picker=html.slice(html.indexOf('  function renderLinePicker('),html.indexOf('  function dirLabel(',html.indexOf('  function renderLinePicker(')));
const settle=()=>new Promise(r=>setImmediate(r));
const line={name:'115',lineId:'115-0',direction:0,startSn:'百花中心站',endSn:'桂溪公交站'};
let n=0;
async function check(name,fn){await fn();console.log('✓ '+name);n++;}
function setup(){
 const dom=new JSDOM('<div id="searchCard"><input id="line"><button id="go"></button><div id="lineSuggest" class="suggest hidden"></div></div><div id="plist"></div><div id="ptitle"></div><div id="psub"></div>',{url:'https://local/',runScripts:'outside-only'});
 const w=dom.window;w.$=id=>w.document.getElementById(id);w.cityTransitOnly=()=>false;w.view={name:'search'};w.cacheGet=()=>null;w.cacheSet=()=>{};w.recordHistory=()=>{};w.queries=0;w.queryLine=()=>{w.queries++};w.run=fn=>fn();w.setStatus=()=>{};w.lineLabel=l=>l.name+'路';w.searching=false;w.showView=()=>{};w.escHtml=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));w.applyLine=()=>{};w.luName=n=>{const t=String(n==null?'':n).trim();return !t?'':(/[路线]$/.test(t)?t:t+'路')};
 w.rpc=async()=>[];w.searchLinesFuzzy=async()=>[];w.searchStationsFuzzy=async()=>[];
 w.eval(suggest+bindings+picker);return {dom,w,doc:w.document,close:()=>w.close()};
}
await check('候选移到body，回车提交阻止默认行为、失焦并收起',async()=>{
 const t=setup();try{const {w,doc}=t;const input=doc.getElementById('line');input.value='115';input.focus();w.renderSuggestRows([line],[]);assert.equal(doc.getElementById('lineSuggest').parentNode,doc.body);const ev=new w.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true});input.dispatchEvent(ev);assert.ok(ev.defaultPrevented);assert.notEqual(doc.activeElement,input);assert.equal(w.queries,1);assert.ok(doc.getElementById('lineSuggest').classList.contains('hidden'));}finally{t.close()}
});
await check('回车取消尚未执行的防抖候选请求',async()=>{
 const t=setup();try{const {w,doc}=t;let requests=0;w.rpc=async()=>{requests++;return[]};const input=doc.getElementById('line');input.value='115';input.oninput();input.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',cancelable:true}));await new Promise(r=>setTimeout(r,200));assert.equal(requests,0);}finally{t.close()}
});
await check('提交后快速候选响应迟到不会重新弹出',async()=>{
 const t=setup();try{const {w,doc}=t;const pending=[];w.rpc=()=>new Promise(r=>pending.push(r));doc.getElementById('line').value='115';const task=w.updateSuggest();assert.equal(pending.length,2);doc.getElementById('go').click();pending[0]([line]);pending[1]([]);await task;assert.ok(doc.getElementById('lineSuggest').classList.contains('hidden'));}finally{t.close()}
});
await check('提交后全量补全响应迟到不会重新弹出',async()=>{
 const t=setup();try{const {w,doc}=t;w.rpc=async method=>method==='lines'?[line]:[];let release;w.searchLinesFuzzy=()=>new Promise(r=>release=r);doc.getElementById('line').value='115';const task=w.updateSuggest();await settle();assert.ok(!doc.getElementById('lineSuggest').classList.contains('hidden'));doc.getElementById('go').click();release([line,{...line,name:'1115'}]);await task;assert.ok(doc.getElementById('lineSuggest').classList.contains('hidden'));}finally{t.close()}
});
await check('快速候选为空时仍可显示全量搜索结果',async()=>{
 const t=setup();try{const {w,doc}=t;w.searchLinesFuzzy=async()=>[line];doc.getElementById('line').value='115';await w.updateSuggest();assert.equal(doc.querySelectorAll('.sug').length,1);}finally{t.close()}
});
await check('点候选仍发起搜索；点外部收起；中文组字回车不提交',async()=>{
 const t=setup();try{const {w,doc}=t;w.renderSuggestRows([line],[]);doc.querySelector('.sug').click();assert.equal(w.queries,1);w.renderSuggestRows([line],[]);doc.body.dispatchEvent(new w.Event('pointerdown',{bubbles:true}));assert.ok(doc.getElementById('lineSuggest').classList.contains('hidden'));doc.getElementById('line').dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',isComposing:true,cancelable:true}));assert.equal(w.queries,1);}finally{t.close()}
});
await check('线路结果显示起终点、方向去重并保留详情点击',async()=>{
 const t=setup();try{const {w,doc}=t;let clicked;w.applyLine=l=>clicked=l.lineId;w.renderLinePicker([{...line,direction:1,startSn:'反向起点'},line],null,[]);assert.equal(doc.querySelectorAll('#plist .bus').length,1);assert.ok(doc.querySelector('#plist').textContent.includes('起始站百花中心站'));assert.ok(doc.querySelector('#plist').textContent.includes('终点站桂溪公交站'));doc.querySelector('#plist .bus').click();assert.equal(clicked,line.lineId);}finally{t.close()}
});
await check('缺失起终点清楚标注，HTML字符按文本显示',async()=>{
 const t=setup();try{const {w,doc}=t;w.renderLinePicker([{name:'<115>',startSn:'<img src=x>',endSn:''}],null,[]);assert.equal(doc.querySelectorAll('#plist img').length,0);assert.ok(doc.querySelector('#plist').textContent.includes('<img src=x>'));assert.ok(doc.querySelector('#plist').textContent.includes('暂无站点信息'));}finally{t.close()}
});
console.log('搜索界面回归通过：'+n+'项（无网络请求）');
