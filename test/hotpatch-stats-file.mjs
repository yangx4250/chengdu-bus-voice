import fs from 'node:fs';import assert from 'node:assert/strict';import {JSDOM} from 'jsdom';
const patch=fs.readFileSync(new URL('../tools/hotpatch-v6.js',import.meta.url),'utf8');
const ns='cdbus-file-d6a83b68ea';
const settle=async()=>{for(let i=0;i<8;i++)await new Promise(r=>setImmediate(r))};
function setup({fingerprint=true,status=404,started=false}={}){
 const dom=new JSDOM('<html><body></body></html>',{url:'https://local/',runScripts:'outside-only'});const w=dom.window,calls=[];w.Response=Response;const networkImages=[];
 const descriptor=Object.getOwnPropertyDescriptor(w.HTMLImageElement.prototype,'src');Object.defineProperty(w.HTMLImageElement.prototype,'src',{configurable:true,get:descriptor.get,set(v){networkImages.push(v);descriptor.set.call(this,v)}});
 w.AndroidBus={updateVersion:()=>'{"code":276}'};if(fingerprint)w.AndroidBus.deviceFingerprint=()=> 'a'.repeat(32);
 w.__cdBusStatsStarted=started;w.fetch=async(u)=>{const url=String(u);calls.push(url);const isGet=url.includes('/get/');return {status:isGet?status:200,ok:isGet?status===200:true,json:async()=>({value:1})}};
 const evalPatch=()=>w.eval(patch);evalPatch();return {dom,w,calls,networkImages,evalPatch,uniq:()=>calls.filter(u=>u.includes('/hit/'+ns+'/uniq?')).length};
}
let n=0;async function check(name,fn){await fn();n++;console.log('✓ '+name)}
await check('有指纹宿主接入同一文件基线，重复注入和前台回调不重复加设备',async()=>{const t=setup();try{await settle();assert.equal(t.uniq(),1);t.evalPatch();t.w.document.dispatchEvent(new t.w.Event('visibilitychange'));await settle();assert.equal(t.uniq(),1);assert.equal(t.w.__HOT_STATS_NS__,ns);}finally{t.w.close()}});
await check('旧GET与图片统计请求被阻断，普通业务请求保留',async()=>{const t=setup({status:200});try{await settle();const before=t.calls.length;await t.w.fetch('https://abacus.jasoncameron.dev/get/cdbus-64d47b122b/u-fixture');assert.equal(t.calls.length,before);const image=new t.w.Image();image.src='https://abacus.jasoncameron.dev/hit/cdbus-1cb40c28e1/uniq';assert.equal(t.networkImages.length,0);await t.w.fetch('https://api.example.test/lines');assert.equal(t.calls.length,before+1);image.src='https://example.test/icon.png';assert.equal(t.networkImages.length,1);}finally{t.w.close()}});
await check('查询503不会将已有设备当新安装',async()=>{const t=setup({status:503});try{await settle();assert.equal(t.uniq(),0);t.w.document.dispatchEvent(new t.w.Event('visibilitychange'));await settle();assert.equal(t.uniq(),0);}finally{t.w.close()}});
await check('无指纹旧宿主使用可持久化安装标识',async()=>{const t=setup({fingerprint:false});try{await settle();assert.equal(t.uniq(),1);assert.match(t.w.localStorage.getItem('cdbus.fileStats.installId'),/^[a-f0-9]{32}$/);assert.ok(t.w.__cdBusStatsHotfixCounterStarted);}finally{t.w.close()}});
await check('已有统计由热补丁统一接管，重复注入不重复计数',async()=>{const t=setup({started:true});try{await settle();assert.equal(t.uniq(),1);t.evalPatch();await settle();assert.equal(t.uniq(),1);}finally{t.w.close()}});
console.log('文件统计热补丁回归通过：'+n+'项，无线上请求');
