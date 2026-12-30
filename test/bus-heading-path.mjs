import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
const start = html.indexOf('  function lineMapHeadingVector');
const end = html.indexOf('  /* 路况按站间路程切分', start);
assert.ok(start > 0 && end > start, '缺少车标方向函数');
const ctx = { Math, Number, isFinite };
vm.createContext(ctx);
vm.runInContext(html.slice(start, end), ctx);

/* C7 首站→第二站直线是东北斜线，但实际道路子丰路是正北：车标应按道路切线竖直 */
const seq = [
  { order: 1, lat: 30.57091688, lng: 114.00291294 },
  { order: 2, lat: 30.5755669, lng: 114.00711796 }
];
const northRoad = [
  { lat: 30.57091688, lng: 114.00291294 },
  { lat: 30.5760, lng: 114.00291294 },
  { lat: 30.5760, lng: 114.0071 }
];
const withRoad = ctx.lineMapBusHeading(30.5710, 114.00291294, seq, 2, northRoad);
assert.ok(Math.abs(withRoad.deg - 90) < 1, '沿道路向北时车标应竖直朝上，实际 ' + withRoad.deg);
assert.equal(withRoad.flip, false, '朝北不镜像');
const noRoad = ctx.lineMapBusHeading(30.5710, 114.00291294, seq, 2, []);
assert.ok(Math.abs(noRoad.deg - (-52.1)) < 1, '没有道路几何时退回站点直线方向，实际 ' + noRoad.deg);
const reversedRoad = northRoad.slice().reverse();
const rev = ctx.lineMapBusHeading(30.5710, 114.00291294, seq, 2, reversedRoad);
assert.ok(Math.abs(rev.deg - 90) < 1, '道路点序与站点方向相反时车标仍朝行进方向');
console.log('PASS 车标方向跟随道路局部切线，不再被首站斜直线带偏');
