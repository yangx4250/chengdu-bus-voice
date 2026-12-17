import fs from 'node:fs';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const patch = fs.readFileSync(new URL('../tools/hotpatch-v16-busmark-nearest.js', import.meta.url), 'utf8');
const page = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
for (const needle of ['busmark.between', 'makeBusMark', '__cdBusV16Fixes', 'score < bestScore']) {
  assert.ok(page.includes(needle), '新版源码缺少修复标记/逻辑：' + needle);
}
const dom = new JSDOM('<!doctype html><html><body>' +
  '<div id="lchips" class="chips vertical">' +
  '<div class="chip" data-order="29"><span class="cbody"><span class="cwhen"></span></span>' +
  '<i class="busmark" data-buses="B,A"><em class="onebus">🚌</em><em class="onebus">🚌</em></i></div>' +
  '<div class="chip on" data-order="31"><span class="cbody"><span class="cwhen"></span></span></div>' +
  '</div>' +
  '<div id="dbuses">' +
  '<div class="chip vchip" data-bus-id="B"><span class="v1">B<i class="vbadge">最近</i></span><span class="v2"></span></div>' +
  '<div class="chip vchip on" data-bus-id="A"><span class="v1">A</span><span class="v2"></span></div>' +
  '</div></body></html>', { url: 'https://app.local/', runScripts: 'outside-only', pretendToBeVisual: true });
const w = dom.window;
const buses = [
  { busId: 'B', plate: 'B', order: 29, times: [{ order: 29, etaSeconds: 120, distanceMeters: -1 }] },
  { busId: 'A', plate: 'A', order: 29, times: [{ order: 29, etaSeconds: 0, distanceMeters: 0 }] },
];
w.cdBusLineView = () => ({ stations: [{ order: 29 }, { order: 31 }], buses });
w.cdBusChipPlacement = (bus) => bus.busId === 'A'
  ? { atOrder: 29, between: null }
  : { atOrder: null, between: { from: 28, to: 29 } };
w.eval(patch);
await new Promise(r => setTimeout(r, 80));
const chip29 = w.document.querySelector('#lchips .chip[data-order="29"]');
const marks = Array.from(chip29.querySelectorAll('.busmark'));
assert.equal(marks.length, 2, '同一站到站车和区间车应拆成两枚车标');
assert.ok(marks.some(m => !m.classList.contains('between') && m.getAttribute('data-buses') === 'A'),
  '已到站的车(A)应使用本站定位的 .busmark');
assert.ok(marks.some(m => m.classList.contains('between') && m.getAttribute('data-buses') === 'B'),
  '区间驶来的车(B)应使用 .busmark.between');
const chipA = w.document.querySelector('#dbuses .vchip[data-bus-id="A"]');
const chipB = w.document.querySelector('#dbuses .vchip[data-bus-id="B"]');
assert.ok(chipA.querySelector('.vbadge'), '最近徽标应在已到站的 A 车上');
assert.equal(chipB.querySelector('.vbadge'), null, 'B 是区间车，不应再标最近');

/* 切到另一辆车：顺便验证徽标/车标不会把页面弄断 */
chipB.classList.add('on'); chipA.classList.remove('on');
await new Promise(r => setTimeout(r, 80));
assert.ok(chipA.querySelector('.vbadge'), '查看其他车辆时，真正的最近车(A)徽标不应乱跳');
assert.equal(chipB.querySelector('.vbadge'), null, '未到站车不应占用最近徽标');
dom.window.close();
console.log('PASS v16 补充热更：到站/区间车标拆分，最近徽标按到站紧迫度选中');
