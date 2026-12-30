import fs from 'node:fs';import assert from 'node:assert/strict';
const html=fs.readFileSync(new URL('../app/assets/index.html',import.meta.url),'utf8');
const java=fs.readFileSync(new URL('../app/src/com/chengdu/bus/MyGolbsClient.java',import.meta.url),'utf8');

/* 换向必须同步 state.station，否则两个方向的站序（两套编号）会把选中站串到隔壁 */
const sw=/async function switchDetailDirection[\s\S]*?\n  \}/.exec(html)[0];
assert.ok(/if \(st\) state\.station = st;/.test(sw),'换向必须把 state.station 换成新方向的那一站');
assert.ok(/view\.scrollOnLoad = false;/.test(sw),'换向后站名条要重新对齐选中站');

/* order 匹配必须校验站名，否则换方向撞到别的站 */
assert.ok(/Number\(allStations\[cs0\]\.order\) === Number\(state\.station\.order\) &&\s*\n?\s*String\(allStations\[cs0\]\.name/.test(html),
  'loadMatrix 的 order 匹配要校验站名');

/* 矩阵必须覆盖整条线路：选中站在第 29 站时，窗口一缩其余站就没时间 */
assert.ok(/for \(int i = 0; i < all\.length\(\); i\+\+\)/.test(java),'矩阵要遍历全部站（覆盖整条线路）');
assert.ok(!/order, 0\) >= fromOrder\) targets\.add/.test(java),'不能再只从选中站往后取');

/* 行为模拟：两个方向站序不同，按 order 撞车时不能误认 */
const dir0=[{order:9,name:'妇幼保健院（南）'},{order:29,name:'妇幼保健院'}];
const dir1=[{order:9,name:'泰华医院'},{order:29,name:'妇幼保健院'}];
function pick(dir,sel){
  let hit=dir.find(x=>x.order===sel.order&&x.name===sel.name);
  if(!hit) hit=dir.find(x=>x.name===sel.name)||dir.find(x=>x.order===sel.order);
  return hit;
}
assert.equal(pick(dir1,dir0[0]).name,'泰华医院','（南）那个站在反方向不存在，按 order 只能撞到泰华医院');
assert.equal(pick(dir1,{order:29,name:'妇幼保健院'}).name,'妇幼保健院','正方向同名站要命中自己');
/* 换向与自动刷新竞态：旧方向的自动刷新请求返回后不能覆盖新方向 */
assert.ok(/function optimisticDirectionSwitch\(lineId, routeDirId\) \{\s*\n    detailMatrixEpoch\+\+;/.test(html),
  '换向必须递增请求纪元，作废在途的旧刷新');
assert.ok(/if \(auto && view\._loadingDirection\) return;/.test(html),
  '换向/加载期间自动刷新应直接跳过');
assert.ok(/if \(reqEpoch !== detailMatrixEpoch\) return;/.test(html),
  'loadMatrix 返回后必须校验请求纪元，丢弃过期矩阵');
assert.ok(/loadMatrix\(prefetched\s*\? \{ data: prefetched, scrollStations: true, _epoch: switchEpoch \}\s*: \{ scrollStations: true, _epoch: switchEpoch \}\)/.test(sw),
  '换向触发的 loadMatrix 必须带 switchEpoch，并让站名条滚到保留的那一站');
assert.ok(/if \(view\._loadingDirection\) return;/.test(html),
  '详情页自动刷新定时器在换向期间应跳过');
console.log('PASS 换向站点同步：state.station 跟方向走、order 撞车有校验、矩阵覆盖全线路、换向不被自动刷新覆盖');
