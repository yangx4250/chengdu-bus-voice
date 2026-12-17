import fs from 'node:fs';
import assert from 'node:assert/strict';

const java = fs.readFileSync(new URL('../app/src/com/chengdu/bus/ChelaileClient.java', import.meta.url), 'utf8');
const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');

/* K17 这类有「不停靠」站的线路：站点 order 用连续 specialOrder，
   车来了 buses[].order 和 targetOrder 却跳过不停靠站，必须做映射。 */
assert.ok(/rawToRealOrders/.test(java) && /realToRawOrders/.test(java), '缺少 raw↔连续站序映射缓存');
assert.ok(/private int rawTargetOrder\(/.test(java), '缺少 targetOrder 原始站序转换');
assert.ok(/private int realBusOrder\(/.test(java), '缺少车辆 order 转连续站序');
assert.ok(/extra\.put\("targetOrder", String\.valueOf\(targetOrder\)\)/.test(java), 'arrivals 仍在用页面站序当 targetOrder');
assert.ok(/extra\.put\("specialTargetOrder", String\.valueOf\(displayOrder\)\)/.test(java), 'specialTargetOrder 应传连续站序');
assert.ok(/item\.put\("stationsAway", Math\.max\(0, displayOrder - busOrder\)\)/.test(java), 'stationsAway 没按连续站序算');
assert.ok(/int busOrder = realBusOrder\(lineId, bus\.optInt\("order", 0\)\)/.test(java), 'bus.order 没转成连续站序');
assert.ok(/\.put\("rawOrder", station\.optInt\("rawOrder"/.test(java), 'matrix 返回的站点对象缺 rawOrder');
assert.ok(/stationsOut\.put\(new JSONObject\(\)[\s\S]{0,500}put\("rawOrder"/.test(java), 'matrix 站点输出缺 rawOrder');
/* 页面构造给 arrivals/stationStatus 的站点也要带上 rawOrder，避免每次都让原生重查线路详情 */
assert.ok(html.includes('order: st.order, rawOrder: st.rawOrder, stationId: st.stationId'), 'stationStatus 请求缺 rawOrder');
assert.ok(html.includes('order: t.order, rawOrder: t.rawOrder, name: t.stationName'), 'watchTick 请求缺 rawOrder');
console.log('PASS 特殊站线路站序转换：原始站序查接口、连续站序展示，K17 等不再错位/终点站空白');
