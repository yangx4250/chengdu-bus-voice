import fs from 'node:fs';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const patch = fs.readFileSync(new URL('../tools/hotpatch-v12-cancel-cmore.js', import.meta.url), 'utf8');
const dom = new JSDOM('<!doctype html><html><head></head><body>' +
  '<div id="lchips" class="chips vertical"><div class="chip" data-order="22"><span class="cbody"><span class="cwhen">' +
  '<i class="cseg">已到站</i><i class="cmore"><i class="cmrow">10分</i><i class="cmsep"> · </i><i class="cmrow">30分30秒</i></i>' +
  '</span></span></div></div></body></html>', { url: 'https://app.local/', runScripts: 'outside-only', pretendToBeVisual: true });
const w = dom.window;
w.eval(patch);
const style = w.document.getElementById('cdbus-bus-times-v12-css');
assert.ok(style, 'v12 应注入隐藏样式');
assert.ok(style.textContent.includes('.cmore') && style.textContent.includes('display:none !important'),
  '应隐藏所有后续车辆小字时间');
dom.window.close();

console.log('PASS v12 热更：取消站名条下面的后续车辆小字时间');
