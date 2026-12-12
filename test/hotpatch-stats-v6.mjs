import fs from 'node:fs';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
const patch=fs.readFileSync(new URL('../tools/hotpatch-stats-v6.js',import.meta.url),'utf8');
const template=fs.readFileSync(new URL('../tools/stats-snippet-v3.html',import.meta.url),'utf8');
const namespace=/var NS = "([^"]+)"/.exec(template)[1];
const settle=async()=>{for(let i=0;i<10;i++)await new Promise(r=>setImmediate(r));};
function setup({fingerprint='a'.repeat(32),status=404,stored={}}={}){
 const dom=new JSDOM('<html><body></body></html>',{url:'https://fixture.local/',runScripts:'outside-only'});
 const w=dom.window,calls=[];w.Response=Response;
 for(const [key,value] of Object.entries(stored))w.localStorage.setItem(key,value);
 w.AndroidBus=fingerprint===null?{updateVersion:()=>'{}'}:{deviceFingerprint:()=>fingerprint};
 const imageSrc=Object.getOwnPropertyDescriptor(w.HTMLImageElement.prototype,'src');
 Object.defineProperty(w.HTMLImageElement.prototype,'src',{configurable:true,get:imageSrc.get,set(url){calls.push({image:String(url)});}});
 w.fetch=async(input)=>{const url=String(input);calls.push({url});const isGet=new URL(url).pathname.startsWith('/get/');return new Response(JSON.stringify({value:1}),{status:isGet?status:200});};
 w.eval(patch);
 return {w,calls,apply:()=>w.eval(patch),hits:()=>calls.filter(x=>x.url?.includes('/hit/'+namespace+'/uniq?')),close:()=>w.close()};
}
let n=0;async function check(name,fn){await fn();console.log('✓ '+name);n++;}
await check('新基线只登记一次，重复注入和回前台不重复计设备',async()=>{const t=setup();try{await settle();assert.equal(t.hits().length,1);t.apply();t.w.document.dispatchEvent(new t.w.Event('visibilitychange'));await settle();assert.equal(t.hits().length,1);assert.equal(t.w.__HOT_STATS_NS__,namespace);}finally{t.close();}});
await check('旧fetch统计和公网统计请求被拦截，业务请求正常',async()=>{const t=setup();try{await settle();const before=t.calls.length;for(const u of ['https://abacus.jasoncameron.dev/hit/cdbus-64d47b122b/uniq','https://abacus.jasoncameron.dev/get/cdbus-64d47b122b/u-old','https://bus-stats.bus-admin.workers.dev/api/ingest'])assert.equal((await t.w.fetch(u)).status,503);assert.equal(t.calls.length,before);await t.w.fetch('https://example.test/bus/lines');assert.equal(t.calls.at(-1).url,'https://example.test/bus/lines');}finally{t.close();}});
await check('旧Image打点和setAttribute被拦截，普通图像不受影响',async()=>{const t=setup();try{await settle();const before=t.calls.length;const img=new t.w.Image();img.src='https://abacus.jasoncameron.dev/hit/cdbus-1cb40c28e1/uniq';img.setAttribute('src','https://abacus.jasoncameron.dev/hit/cdbus-f47b5fed5d/open');assert.equal(t.calls.length,before);img.src='https://example.test/icon.png';assert.equal(t.calls.at(-1).image,'https://example.test/icon.png');}finally{t.close();}});
await check('查询503和网络异常不计新安装',async()=>{const t=setup({status:503});try{await settle();t.w.document.dispatchEvent(new t.w.Event('visibilitychange'));await settle();assert.equal(t.hits().length,0);}finally{t.close();}});
await check('旧宿主无原生指纹时生成持久化安装标识',async()=>{const t=setup({fingerprint:null});try{await settle();const fp=t.w.localStorage.getItem('cdbus.fileStats.installId');assert.match(fp,/^[a-f0-9]{32}$/);assert.equal(t.hits().length,1);const stored={};for(let i=0;i<t.w.localStorage.length;i++){const k=t.w.localStorage.key(i);stored[k]=t.w.localStorage.getItem(k);}const t2=setup({fingerprint:null,status:503,stored});try{await settle();assert.equal(t2.w.localStorage.getItem('cdbus.fileStats.installId'),fp);assert.equal(t2.hits().length,0);}finally{t2.close();}}finally{t.close();}});
await check('浏览器预览缺桥时不上报、不修改fetch',async()=>{const d=new JSDOM('',{runScripts:'outside-only'});try{let calls=0;d.window.fetch=async()=>{calls++};const original=d.window.fetch;d.window.eval(patch);await settle();assert.equal(d.window.fetch,original);assert.equal(calls,0);}finally{d.window.close();}});
await check('下载计数不被误拦截，旧XHR统计被屏蔽',async()=>{const t=setup();try{await settle();const url='https://abacus.jasoncameron.dev/hit/'+namespace+'-download/gitee-start-total';await t.w.fetch(url);assert.equal(t.calls.at(-1).url,url);const x=new t.w.XMLHttpRequest();x.open('GET','https://abacus.jasoncameron.dev/hit/cdbus-f47b5fed5d/uniq');assert.doesNotThrow(()=>x.send());}finally{t.close();}});
await check('当前修复整包复用内置计数器，不增加第二套打开打点',async()=>{
 const d=new JSDOM('<script>'+template.match(/<script>([\s\S]*?)<\/script>/)[1]+'</script>',{url:'https://fixture.local/',runScripts:'outside-only'});try{const w=d.window,calls=[];w.Response=Response;w.AndroidBus={deviceFingerprint:()=> 'a'.repeat(32)};w.__cdBusStatsStarted=true;w.fetch=async url=>{calls.push(String(url));return new Response('{"value":1}',{status:200})};w.eval(patch);await settle();assert.equal(calls.length,0);await w.fetch('https://abacus.jasoncameron.dev/hit/'+namespace+'/open');assert.equal(calls.length,1);assert.equal(w.__cdBusStatsHotfixCounterStarted,undefined);}finally{d.window.close()}
});
console.log('统计热更新回归通过：'+n+'项，全部本地模拟，无线上计数写入');
