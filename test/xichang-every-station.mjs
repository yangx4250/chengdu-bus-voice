import fs from 'node:fs';import assert from 'node:assert/strict';
const java=fs.readFileSync(new URL('../app/src/com/chengdu/bus/XichangClient.java',import.meta.url),'utf8');
const lib=fs.readFileSync(new URL('../lib/xichang.mjs',import.meta.url),'utf8');

/* 矩阵要覆盖整条线路：缩窗会让站名条前半截没时间 */
const m=/public JSONObject stationMatrix[\s\S]*?\n    \}/.exec(java)[0];
assert.ok(/for \(int i = 0; i < all\.length\(\); i\+\+\)/.test(m),'西昌矩阵要遍历全部站');
assert.ok(!/optInt\("order", 0\) >= fromOrder\) targets\.add/.test(m),'不能再只取 fromOrder 之后');

/* 停站/低速要估算，不能整片空白 */
assert.ok(/slice\.put\("estimated", true\)/.test(m),'Java 停站要标 estimated');
assert.ok(/out\.estimated = true/.test(lib),'JS 停站也要标 estimated');

/* 车当前所在站必须给出「距离 0」，否则前端判不出「已到站」，那一站反而空白 */
assert.ok(/slice\.put\("distanceMeters", 0\)/.test(m),'Java：车所在站要给距离 0');
assert.ok(/if \(order == busOrder\)/.test(m),'Java：要单独处理车所在站');
assert.ok(/if \(targetOrder === busOrder\)/.test(lib),'JS：同样处理车所在站');
assert.ok(/out\.remainingMeters = 0/.test(lib),'JS：车所在站距离 0');

console.log('PASS 西昌站名条：矩阵覆盖全线、停站估算、车所在站标已到站');
