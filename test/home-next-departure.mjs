import fs from 'node:fs';
import assert from 'node:assert/strict';

/* 首页「没有到站车辆时，显示预计下一辆发车时间」：
   车来了 encryptedHomePage 的 lines[].preStartTime（首站发车区间）
   / preArrivalTime（本站到站区间）就是预测发车时间。 */

const java = fs.readFileSync(new URL('../app/src/com/chengdu/bus/ChelaileClient.java', import.meta.url), 'utf8');
const lib = fs.readFileSync(new URL('../lib/chelaile.mjs', import.meta.url), 'utf8');
const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');

/* Java：nearbyFromHomePage 透传车来了的预测字段（以前写死空串） */
assert.ok(/entry\.optString\("preStartTime"/.test(java), 'ChelaileClient 没透传 preStartTime');
assert.ok(/entry\.optString\("preArrivalTime"/.test(java), 'ChelaileClient 没透传 preArrivalTime');
assert.ok(!/item\.put\("preStartTime", ""\);/.test(java), 'preStartTime 还被写死成空串');
assert.ok(!/item\.put\("preArrivalTime", ""\);/.test(java), 'preArrivalTime 还被写死成空串');

/* lib 同步 */
assert.ok(/preStartTime: entry\.preStartTime/.test(lib), 'lib nearby 没带 preStartTime');
assert.ok(/preArrivalTime: entry\.preArrivalTime/.test(lib), 'lib nearby 没带 preArrivalTime');

/* 前端：无到站车辆时用 preStartText 显示「预计 … 发车」，没有预测才退回「暂无到站时间」 */
assert.ok(/function preStartText\(pre\)/.test(html), '缺少 preStartText()');
const helper = (html.match(/function preStartText\(pre\) \{[\s\S]*?\n  \}/) || [''])[0];
assert.ok(/return "预计 " \+ t \+ " 发车";/.test(helper), 'preStartText 文案不对');
const cell = (html.match(/function appendGridCell\(box, group, opts\) \{[\s\S]{0,6000}/) || [''])[0];
assert.ok(/preStartText\(opts\.preStart\)/.test(cell), 'appendGridCell 没用 opts.preStart');
assert.ok(/ne\.textContent = "暂无到站时间"/.test(cell), '没有预测时仍应退回「暂无到站时间」');
assert.ok(/var preRawA = a\.preStartTime \|\| a\.preArrivalTime \|\| ""/.test(html) && /var preStart = prePendingA \? preRawA : ""/.test(html) && /preStart: preStart,/.test(html), 'appendArrivalCell 没把有效预测字段传下去');

/* 有些线路 nearby 只给 state=0、不带 preStartTime：补拉改用 stationStatus，
   同时拿车辆和车来了的下一班发车预测（preArrivalTime / departLeft / 间隔） */
assert.ok(/rpc\("stationStatus", \{ lineId: opts\.lineId/.test(html), '无车行补拉没有用 stationStatus');
assert.ok(/paintPreStartRow\(etaRow, pre\)/.test(html), '补拉到预测发车后没有画到到站行');
assert.ok(/res && \(res\.preStartTime \|\| res\.preArrivalTime\)/.test(html), '没读 stationStatus 的 preArrivalTime');
assert.ok(/departureText\(res\)/.test(html), '没用车来了的 departLeft/间隔兜底');

console.log('PASS 首页无车行：预计下一辆发车时间（preStartTime/preArrivalTime 透传 + stationStatus 补拉 + preStartText 渲染）');
