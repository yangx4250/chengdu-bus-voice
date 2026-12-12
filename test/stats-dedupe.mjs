import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const template=fs.readFileSync(new URL('../tools/stats-snippet-v3.html',import.meta.url),'utf8');
const script=/<script>([\s\S]*?)<\/script>/.exec(template)[1];
const app=fs.readFileSync(new URL('../app/assets/index.html',import.meta.url),'utf8');
assert.ok(app.includes(template.trim()),'App和统计模板必须同步');
const fp='a'.repeat(32);
const settle=async()=>{for(let i=0;i<8;i++)await new Promise(r=>setImmediate(r));};
function setup({status=404,fingerprint=fp,disabled=false,stored=new Map(),fetcher}={}){
 const calls=[],handlers={},timers=new Map();let seq=0;
 const ctx={console,Date,Promise,isFinite,setTimeout(fn){timers.set(++seq,fn);return seq;},clearTimeout(id){timers.delete(id);},localStorage:{getItem:k=>stored.get(k)||null,setItem:(k,v)=>stored.set(k,v)},document:{hidden:false,addEventListener:(e,f)=>handlers[e]=f},window:{__CDBUS_DISABLE_STATS__:disabled,AndroidBus:fingerprint===null?null:{deviceFingerprint:()=>fingerprint}},fetch:async url=>{const u=new URL(url),parts=u.pathname.split('/'),action=parts[1],key=parts[3];calls.push({action,key});if(fetcher)return fetcher(action,key);return {status:action==='get'?status:200,ok:action==='get'?status===200:true,json:async()=>({value:1})};}};
 vm.runInNewContext(script,ctx);return {ctx,calls,stored,timers,reload(){vm.runInNewContext(script,ctx);},resume(){handlers.visibilitychange?.();},uniq:()=>calls.filter(c=>c.action==='hit'&&c.key==='uniq').length};
}
let n=0;async function check(name,fn){await fn();console.log('✓ '+name);n++;}
await check('普通浏览器/无有效设备指纹/显式禁用时不发任何统计',async()=>{for(const fingerprint of [null,'','fixture-device']){const t=setup({fingerprint});await settle();assert.equal(t.calls.length,0);}const t=setup({disabled:true});await settle();assert.equal(t.calls.length,0);});
await check('查询503/403/网络失败不会把同设备当新安装',async()=>{for(const status of [503,403]){const t=setup({status});await settle();t.resume();await settle();assert.equal(t.uniq(),0);assert.equal(t.calls.filter(c=>c.action==='hit'&&c.key.startsWith('u-')).length,0);}const t=setup({fetcher:async()=>{throw Error('offline')}});await settle();assert.equal(t.uniq(),0);});
await check('明确404且设备标记成功才增加一次累计，回前台不重复',async()=>{const t=setup();await settle();assert.equal(t.uniq(),1);const mark=t.calls.findIndex(c=>c.action==='hit'&&c.key==='u-'+fp),total=t.calls.findIndex(c=>c.action==='hit'&&c.key==='uniq');assert.ok(mark>=0&&total>mark);t.resume();t.resume();await settle();assert.equal(t.uniq(),1);});
await check('并发回前台和重复注入不重复计数',async()=>{const t=setup();t.resume();t.resume();t.reload();await settle();assert.equal(t.uniq(),1);});
await check('本地成功标记跨重启保留，网络失效时不重复',async()=>{const first=setup();await settle();const second=setup({status:503,stored:first.stored});await settle();assert.equal(second.uniq(),0);assert.equal(second.calls.filter(c=>c.action==='get'&&c.key==='u-'+fp).length,0);});
await check('已存在设备标记不增加累计且保存确认缓存',async()=>{const t=setup({status:200});await settle();assert.equal(t.uniq(),0);assert.ok(t.stored.size>0);});
await check('设备标记写失败时不增加累计，不自动重放写请求',async()=>{const t=setup({fetcher:async(action)=>({status:action==='get'?404:503,ok:false,json:async()=>({})})});await settle();t.resume();await settle();assert.equal(t.uniq(),0);assert.equal(t.calls.filter(c=>c.action==='hit'&&c.key==='u-'+fp).length,1);});
await check('超时状态未知不增加累计；迟到查询不会再次处理',async()=>{let release;const t=setup({fetcher:(action)=>action==='get'?new Promise(r=>release=r):Promise.resolve({status:200,ok:true,json:async()=>({value:1})})});for(const fn of [...t.timers.values()])fn();await settle();release({status:404,ok:false});await settle();assert.equal(t.uniq(),0);});
await check('总数写入响应丢失不会在重启时重复写总数',async()=>{const t=setup({fetcher:async(action,key)=>{if(action==='get')return{status:404,ok:false};if(key==='uniq')throw Error('response lost');return{status:200,ok:true,json:async()=>({value:1})};}});await settle();assert.equal(t.uniq(),1);const second=setup({stored:t.stored});await settle();assert.equal(second.uniq(),0);});
await check('畸形200响应不当作设备登记成功',async()=>{const t=setup({fetcher:async()=>({status:200,ok:true,json:async()=>({error:'bad response'})})});await settle();assert.equal(t.uniq(),0);});
console.log('统计去重回归通过：'+n+'项，全部使用模拟请求，无线上计数写入');
