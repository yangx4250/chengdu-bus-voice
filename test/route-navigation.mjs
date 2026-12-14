import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';
const html=fs.readFileSync(new URL('../app/assets/index.html',import.meta.url),'utf8');
function fn(name){const m=new RegExp('^  (?:async )?function '+name+'\\(','m').exec(html);assert.ok(m,name);return html.slice(m.index,html.indexOf('\n  }',m.index)+4)}
const data=JSON.parse(html.match(/id="metroData">([\s\S]*?)<\/script>/)[1]);let calls=[],picked=[],status=[];
const c={loadMetroData:()=>data,cityName:()=> '成都',getDetail:async id=>{calls.push(id);return{stations:[{name:'永泉村村委会',lat:30.8,lng:103.8}]}},setStatus:t=>status.push(t),openNavPickFor:p=>picked.push(p)};vm.createContext(c);vm.runInContext(['navCoordValid','routeStopKey','resolveStopCoord','walkNavTarget','openWalkNavigation'].map(fn).join('\n'),c);
for(const name of ['望丛祠','西北桥','高升桥']){const p=await c.resolveStopCoord('',name,'metro',name==='望丛祠'?'地铁6号线':'');assert.ok(p&&p.lat&&p.lng,name);assert.equal(p.coordType,'wgs84')}
let p=await c.resolveStopCoord('line-P36','永泉村村委会站','bus','P36路');assert.ok(p);assert.equal(calls.length,1);
const walk={mode:'walk'},bus={mode:'bus',from:'永泉村村委会站',lineId:'P36',name:'P36路'};let t=c.walkNavTarget({segments:[walk,bus]},walk,{name:'终点'},{});assert.equal(t.needLookup,true);await c.openWalkNavigation(t);assert.equal(picked.at(-1).lat,30.8);
const metro={mode:'metro',name:'地铁6号线',from:'望丛祠'};t=c.walkNavTarget({segments:[walk,metro]},walk,{},{});await c.openWalkNavigation(t);assert.equal(picked.at(-1).coordType,'wgs84');
c.getDetail=async()=>{throw Error('网络失败')};await c.openWalkNavigation({needLookup:true,lineId:'missing',name:'未知站',mode:'bus'});assert.equal(picked.at(-1).searchOnly,true);assert.equal(picked.at(-1).query,'成都 未知站 公交站');
const direct={mode:'bus',from:'上车站',fromLat:30.65,fromLng:104.05,fromCoordType:'gcj02'};t=c.walkNavTarget({segments:[walk,direct]},walk,{},{});assert.equal(t.needLookup,undefined);assert.equal(t.coordType,'gcj02');
t=c.walkNavTarget({segments:[walk]},walk,{name:'成都武侯祠博物馆',lat:30.64,lng:104.04},{});assert.equal(t.coordType,'gcj02');
assert.equal(c.navCoordValid({lat:null,lng:104}),false);assert.equal(c.navCoordValid({lat:0,lng:0}),false);assert.equal(c.navCoordValid({lat:104,lng:30}),false);
// 真实导航桥：没有坐标时选择地图搜索；GCJ传新桥时带类型。
let payload;Object.assign(c,{navPickTarget:{searchOnly:true,name:'未知站',query:'成都 未知站 公交站'},state:{fix:{lat:30.6,lng:104}},bridge:{navigateTarget:s=>{payload=JSON.parse(s);return'{"ok":true,"mode":"search","label":"高德地图"}'}}});vm.runInContext(fn('navToStation'),c);c.navToStation('amap');assert.equal(payload.searchOnly,true);assert.equal(payload.query,'成都 未知站 公交站');assert.match(status.at(-1),/核对站点/);
c.navPickTarget={name:'武侯祠',lat:30.64,lng:104.04,coordType:'gcj02'};c.navToStation('baidu');assert.equal(payload.coordType,'gcj02');assert.equal(payload.appId,'baidu');
console.log('PASS 规划导航：P36站表、真实地铁换乘站、接口GCJ坐标、终点、缺坐标地图搜索、坏坐标过滤与地图桥参数');
