import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';
const html=fs.readFileSync(new URL('../app/assets/index.html',import.meta.url),'utf8');
const java=fs.readFileSync(new URL('../app/src/com/chengdu/bus/MyGolbsClient.java',import.meta.url),'utf8');
assert.ok(/for \(int i = 0; i < all\.length\(\); i\+\+\) \{\s*\n\s*JSONObject st = all\.optJSONObject\(i\);\s*\n\s*if \(st != null\) targets\.add\(st\)/.test(java),
  '矩阵必须查整条线路的全部站（不能只从选中站往后）');
assert.ok(html.includes('function busForStation'),'站名条要有「每站取最先到的车」');
assert.ok(html.includes('view.userPickedBus'),'手动选车要能被识别');

/* 真实抽取 busSliceAt + busForStation 跑一遍 */
const start=html.indexOf('  /** 某辆车在这一站的时间片。 */');
const end=html.indexOf('  function chipWhenText',start);
const src=html.slice(start,end);
/* 掌上公交真实形状：川H00103D 只覆盖 13~22，川H00189D 只覆盖 25~38 */
const buses=[
 {busId:'川H00103D',plate:'川H00103D',order:12,times:[13,14,15,16,17,18,19,20,21,22].map(o=>({order:o,etaSeconds:(o-12)*120,distanceMeters:-1}))},
 {busId:'川H00189D',plate:'川H00189D',order:24,times:[25,26,27,28,29,30].map(o=>({order:o,etaSeconds:(o-24)*150,distanceMeters:-1}))}
];
const c={view:{buses,index:1,userPickedBus:false},state:{lineView:{buses}},Number,Math,isFinite,Infinity};
vm.createContext(c);vm.runInContext(src,c);

/* 未手动选车：第 18 站要走 川H00103D（它的覆盖范围里），第 27 站走 川H00189D */
assert.equal(c.busForStation(18).plate,'川H00103D','第18站应由覆盖该站的川H00103D提供');
assert.equal(c.busForStation(27).plate,'川H00189D','第27站应由川H00189D提供');
/* 两辆都覆盖的地方（构造不了就跳过）—— 覆盖区不重叠时任一站在其覆盖内都要有车 */
for(const o of [13,18,22,25,27,30]){
  assert.ok(c.busForStation(o),`第${o}站必须有车，不能空白`);
}
/* 手动点车后：只跟那辆，别串到别的车 */
c.view.userPickedBus=true;c.view.index=0;
assert.equal(c.busForStation(27).plate,'川H00103D','手动选车后应只看选中的那辆');
console.log('PASS 站名条每站取最先到的车：覆盖不重叠的两辆车拼起来不空白，手动选车后只跟一辆');
