import fs from 'node:fs';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const patch = fs.readFileSync(new URL('../tools/hotpatch-v10-bus-times.js', import.meta.url), 'utf8');
const stations = [
  { order: 22, name: '龙溪村委会' },
  { order: 23, name: '招呼站' },
];
const buses = [
  { busId: 'P8266', plate: 'P8266', order: 22,
    times: [{ order: 22, etaSeconds: 30, distanceMeters: 130, passed: false }] },
  { busId: 'P8261', plate: 'P8261', order: 13,
    times: [{ order: 22, etaSeconds: 1200, distanceMeters: -1, passed: false }] },
  { busId: 'P8204', plate: 'P8204', order: 7,
    times: [{ order: 22, etaSeconds: 2400, distanceMeters: -1, passed: false }] },
  { busId: 'OLD', plate: 'OLD', order: 23,
    times: [{ order: 22, etaSeconds: null, distanceMeters: -1, passed: true }] },
];
function makeDom() {
  const dom = new JSDOM('<!doctype html><html><head></head><body><div id="lchips" class="chips vertical">' +
    '<div class="chip" data-order="22"><span class="cbody"><span class="cwhen"><i class="cseg">2分</i></span></span></div>' +
    '<div class="chip" data-order="23"><span class="cbody"><span class="cwhen"><i class="cseg">5分</i></span></span></div>' +
    '</div></body></html>', { url: 'https://app.local/', runScripts: 'outside-only', pretendToBeVisual: true });
  dom.window.cdBusLineView = () => ({ lineId: 'test', stations, buses });
  return dom;
}
const wait = ms => new Promise(r => setTimeout(r, ms));
let dom = makeDom();
let w = dom.window;
w.eval(patch);
await wait(20);
let more = w.document.querySelector('.chip[data-order="22"] .cwhen .cmore');
assert.ok(more, '旧页面应在站点 22 的 .cwhen 里补出 .cmore');
assert.equal(more.textContent, '20分 · 40分', '应显示后面两辆车的时间，已过站的不显示');
assert.ok(w.document.querySelector('#cdbus-bus-times-v10-css'), '应注入 .cmore 样式');
assert.equal(w.document.querySelector('.chip[data-order="23"] .cwhen .cmore'), null, '没有预测的站不应乱加');

/* 模拟页面刷新把 .cwhen 内容重画掉，补丁要能再补回来 */
const when = w.document.querySelector('.chip[data-order="22"] .cwhen');
when.innerHTML = '<i class="cseg">5分</i>';
await wait(20);
more = when.querySelector('.cmore');
assert.ok(more && more.textContent === '20分 · 40分', '页面重画后应重新补上后续车辆时间');
dom.window.close();

/* 新页面已经内置 chipWhenMore：补丁必须直接跳过，不碰 DOM */
dom = makeDom();
w = dom.window;
w.cdBusChipWhenMore = function () { return []; };
w.eval(patch);
await wait(20);
assert.equal(w.document.querySelector('.cmore'), null, '新页面不应被热更补丁重复改 DOM');
dom.window.close();

console.log('PASS v10 热更：旧 Android 页面站名条补出后续车辆时间，新页面自动跳过');
