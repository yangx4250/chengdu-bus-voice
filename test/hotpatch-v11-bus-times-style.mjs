import fs from 'node:fs';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const v10 = fs.readFileSync(new URL('../tools/hotpatch-v10-bus-times.js', import.meta.url), 'utf8');
const v11 = fs.readFileSync(new URL('../tools/hotpatch-v11-bus-times-style.js', import.meta.url), 'utf8');
const stations = [{ order: 22, name: '龙溪村委会' }];
const buses = [
  { busId: 'P8266', plate: 'P8266', order: 22,
    times: [{ order: 22, etaSeconds: 30, distanceMeters: 130, passed: false }] },
  { busId: 'P8261', plate: 'P8261', order: 13,
    times: [{ order: 22, etaSeconds: 1200, distanceMeters: -1, passed: false }] },
  { busId: 'P8204', plate: 'P8204', order: 7,
    times: [{ order: 22, etaSeconds: 2400, distanceMeters: -1, passed: false }] },
];
const html = '<!doctype html><html><head></head><body><div id="lchips" class="chips vertical">' +
  '<div class="chip" data-order="22"><span class="cbody"><span class="cwhen"><i class="cseg">2分</i></span></span></div>' +
  '</div></body></html>';
const wait = ms => new Promise(r => setTimeout(r, ms));

const dom = new JSDOM(html, { url: 'https://app.local/', runScripts: 'outside-only', pretendToBeVisual: true });
const w = dom.window;
w.cdBusLineView = () => ({ lineId: 'test', stations, buses });
w.eval(v10);
await wait(20);
assert.equal(w.document.querySelector('.cmore').textContent, '20分 · 40分', 'v10 先按旧格式写入');

w.eval(v11);
await wait(20);
let cmore = w.document.querySelector('.cmore');
assert.ok(cmore, 'v11 不应删掉后续车辆时间');
assert.equal(cmore.textContent, '20分 · 40分', '保留相同 textContent，避免 v10 定时重写冲突');
const rows = Array.from(cmore.querySelectorAll('.cmrow')).map(x => x.textContent);
assert.deepEqual(rows, ['20分', '40分'], '后面每辆车的时间应各占一行');
assert.equal(cmore.querySelectorAll('.cmsep').length, 1, '行间隐藏分隔节点用于兼容 v10 的 textContent 比较');
assert.ok(w.document.querySelector('#cdbus-bus-times-v11-css').textContent.includes('color:var(--err)'),
  '后续车辆时间要和到站时间同色，不能再是灰色/黑色');
assert.ok(w.document.querySelector('#cdbus-bus-times-v11-css').textContent.includes('.cmrow'),
  '需要 .cmrow 样式');

/* 模拟 v10 刷新/重建后又把 .cmore 写回纯文本，v11 要再次升级 */
cmore.textContent = '20分 · 40分';
await wait(30);
cmore = w.document.querySelector('.cmore');
assert.equal(cmore.querySelectorAll('.cmrow').length, 2, 'v10 重写后 v11 应重新升级成多行');
dom.window.close();

/* 新 Android 页面已内置 .cmrow：v11 不应重复动 DOM */
const dom2 = new JSDOM(html, { url: 'https://app.local/', runScripts: 'outside-only', pretendToBeVisual: true });
const w2 = dom2.window;
w2.cdBusChipWhenMore = () => [];
w2.__cdBusChipWhenMoreRows = true;
w2.eval(v11);
await wait(20);
assert.equal(w2.document.querySelector('.cmore'), null, '新页面不应被 v11 再改');
dom2.window.close();

console.log('PASS v11 热更：后续车辆时间改为红色逐行显示，并兼容 v10/刷新重写');
