import fs from 'node:fs';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const src = fs.readFileSync(new URL('../tools/hotpatch-v25-update-modal-isolate-touch.js', import.meta.url), 'utf8');
const page = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
assert.ok(page.includes('window.__cdBusUpdateNotesIndependentScrollV25 = true'), '源码缺少 v25 独立滚动标记');
assert.ok(/function updateModalOpen\(/.test(page), '源码缺少弹窗打开时禁用首页下拉刷新的判断');

const dom = new JSDOM(
  '<!doctype html><html><body><div id="updModal"><div id="updModalNotes">note</div></div></body></html>',
  { url: 'https://app.local/', runScripts: 'outside-only' }
);
const w = dom.window;
let reachedDocument = 0;
w.document.addEventListener('touchstart', () => { reachedDocument += 1; });
w.document.addEventListener('touchmove', () => { reachedDocument += 1; });
w.eval(src);
const modal = w.document.getElementById('updModal');
modal.dispatchEvent(new w.Event('touchstart', { bubbles: true, cancelable: true }));
modal.dispatchEvent(new w.Event('touchmove', { bubbles: true, cancelable: true }));
assert.equal(reachedDocument, 0, '弹窗打开时触摸事件不应冒泡到首页文档手势');
dom.window.close();

const dom2 = new JSDOM(
  '<!doctype html><html><body><div id="updModal" class="hidden"></div></body></html>',
  { url: 'https://app.local/', runScripts: 'outside-only' }
);
const w2 = dom2.window;
w2.__cdBusUpdateNotesIndependentScrollV25 = true;
w2.eval(src);
assert.equal(w2.__cdBusUpdateNotesIndependentScrollHotfixV25, undefined, '带 v25 标记的新页面不应再挂热更逻辑');
dom2.window.close();
console.log('PASS v25 热更准备：更新弹窗手势与首页隔离');
