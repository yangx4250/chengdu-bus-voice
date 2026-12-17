import fs from 'node:fs';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const patch = fs.readFileSync(new URL('../tools/hotpatch-v15-selected-bus-times.js', import.meta.url), 'utf8');
const page = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
assert.ok(page.includes('window.__cdBusSelectedBusTimesV15 = true'), '新页面必须带 v15 标记供热更跳过');

const stations = [{ order: 18, name: 'A' }, { order: 27, name: 'B' }];
const buses = [
  { busId: '川H00103D', plate: '川H00103D', order: 12,
    times: [{ order: 18, etaSeconds: 120, distanceMeters: -1, passed: false }] },
  { busId: '川H00189D', plate: '川H00189D', order: 24,
    times: [{ order: 27, etaSeconds: 150, distanceMeters: -1, passed: false }] },
];
const dom = new JSDOM('<!doctype html><html><body>' +
  '<div id="lchips" class="chips vertical">' +
  '<div class="chip" data-order="18"><span class="cbody"><span class="cwhen"><i class="cseg">other</i></span></span></div>' +
  '<div class="chip" data-order="27"><span class="cbody"><span class="cwhen"><i class="cseg">other</i></span></span></div>' +
  '</div>' +
  '<div id="dbuses"><div class="chip vchip on" data-bus-id="川H00103D"></div>' +
  '<div class="chip vchip" data-bus-id="川H00189D"></div></div>' +
  '</body></html>', { url: 'https://app.local/', runScripts: 'outside-only', pretendToBeVisual: true });
const w = dom.window;
w.cdBusLineView = () => ({ stations, buses });
w.cdBusChipWhenSegments = text => [text];
w.cdBusNearestBusForSelected = () => '川H00103D';
w.eval(patch);
await new Promise(r => setTimeout(r, 30));
let when18 = w.document.querySelector('.chip[data-order="18"] .cwhen');
let when27 = w.document.querySelector('.chip[data-order="27"] .cwhen');
assert.ok(/^2分 — /.test(when18.textContent), '选中川H00103D时 18 站显示它的时间：' + when18.textContent);
assert.equal(when27.textContent, '', '选中车没覆盖 27 站时必须留空，不混显示川H00189D');
/* 点另一辆车（切 on class + data-bus-id 现查） */
const chips = w.document.querySelectorAll('.vchip');
chips[0].classList.remove('on');
chips[1].classList.add('on');
await new Promise(r => setTimeout(r, 80));
when18 = w.document.querySelector('.chip[data-order="18"] .cwhen');
when27 = w.document.querySelector('.chip[data-order="27"] .cwhen');
assert.equal(when18.textContent, '', '切到川H00189D后 18 站必须留空');
assert.ok(/^2分30秒 — /.test(when27.textContent), '切到川H00189D后 27 站显示它的时间：' + when27.textContent);
dom.window.close();

/* 新页面已内置，补丁跳过 */
const dom2 = new JSDOM('<div id="dbuses"><div class="chip vchip on" data-bus-id="x"></div></div>' +
  '<div id="lchips"><div class="chip" data-order="18"><span class="cwhen">old</span></div></div>',
  { url: 'https://app.local/', runScripts: 'outside-only', pretendToBeVisual: true });
const w2 = dom2.window;
w2.__cdBusSelectedBusTimesV15 = true;
w2.cdBusLineView = () => ({ stations, buses });
w2.cdBusChipWhenSegments = text => [text];
w2.eval(patch);
await new Promise(r => setTimeout(r, 20));
assert.equal(w2.document.querySelector('.cwhen').textContent, 'old', '新页面不应被 v15 改写');
dom2.window.close();
console.log('PASS v15 热更：站名条只显示选中车辆时间，切换车辆后同步，新页面跳过');
