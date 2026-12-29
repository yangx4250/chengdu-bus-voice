import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';
const html=fs.readFileSync(new URL('../app/assets/index.html',import.meta.url),'utf8');
const java=fs.readFileSync(new URL('../app/src/com/chengdu/bus/MyGolbsClient.java',import.meta.url),'utf8');
assert.ok(/for \(int i = 0; i < all\.length\(\); i\+\+\) \{\s*\n\s*JSONObject st = all\.optJSONObject\(i\);\s*\n\s*if \(st != null\) targets\.add\(st\)/.test(java),
  '矩阵必须查整条线路的全部站（不能只从选中站往后）');
assert.ok(html.includes('function busForStation'),'站名条要有车辆选择逻辑');
assert.ok(html.includes('view.pickedBusId'),'手动选车要能被识别（pickedBusId）');
assert.ok(/var manualKeep = keep >= 0 && !!view\.pickedBusId &&[\s\S]{0,400}keepPassed = !manualKeep && isFinite\(fromOrd\)/.test(html),'用户手动选中的车即使已过本站，自动刷新也要保持选中，不能回到列表第一辆');
assert.ok(!html.includes('view.userPickedBus'),'旧的永不复位标记要删干净');

/* 真实抽取 busSliceAt + busForStation 跑一遍 */
const start=html.indexOf('  /**\n   * 这一站这辆车的「紧迫度」');
assert.ok(start>0,'sliceUrgency 必须存在');
const end=html.indexOf('  /* ------------------------------------------------------ 站名条节拍线对齐',start);
const src=html.slice(start,end);
/* 掌上公交真实形状：川H00103D 只覆盖 13~22，川H00189D 只覆盖 25~38 */
const buses=[
 {busId:'川H00103D',plate:'川H00103D',order:12,times:[13,14,15,16,17,18,19,20,21,22].map(o=>({order:o,etaSeconds:(o-12)*120,distanceMeters:-1}))},
 {busId:'川H00189D',plate:'川H00189D',order:24,times:[25,26,27,28,29,30].map(o=>({order:o,etaSeconds:(o-24)*150,distanceMeters:-1}))}
];
const c={
  view:{buses,index:1,selectedBusId:'川H00103D',pickedBusId:''},
  state:{lineView:{buses}},
  Number,Math,isFinite,Infinity,Date,
  busPassJudge:function(){return {isPassed:function(){return false;}};},
  hasEverArrived:function(){return false;},
  isReallyArrived:function(){return false;},
  fmtEta:function(s){return s>0 ? 'ETA' : '';},
  fmtDistance:function(m){return m+'米';},
  fmtClock:function(){return '';}
};
vm.createContext(c);vm.runInContext(src,c);

/* 进入详情页自动选中最近未过站车辆（selectedBusId）后，站名条只跟这辆：
   覆盖范围内的站有时间，覆盖范围外的站必须留空，不能拿别的车的预测补上 */
assert.equal(c.busForStation(18).plate,'川H00103D','选中川H00103D后第18站仍由它提供');
assert.equal(c.busForStation(27).plate,'川H00103D','第27站不在它覆盖范围，也不能换成川H00189D');
assert.equal(c.chipWhenText({order:27}),'','选中车没覆盖的站应留空，不显示其他车辆的时间');
assert.ok(c.chipWhenText({order:18}),'选中车覆盖的站应显示它的预测');
/* 选中车下线：才退回每站最先到，避免异常数据下整条空白 */
c.view.selectedBusId='已下线车牌';
assert.equal(c.busForStation(27).plate,'川H00189D','选中车没了才退回每站最先到的车');
/* 手动点车（pickedBusId）仍然只跟手动选中的那辆 */
c.view.selectedBusId='';c.view.pickedBusId='川H00103D';
assert.equal(c.busForStation(27).plate,'川H00103D','手动选车后只看选中的那辆');
console.log('PASS 站名条时间只跟选中车辆：自动选中最近未过站车辆，覆盖外留空不混显示其他车');
