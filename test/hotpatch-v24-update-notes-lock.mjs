import fs from 'node:fs';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const src = fs.readFileSync(new URL('../tools/hotpatch-v24-update-notes-lock.js', import.meta.url), 'utf8');
const page = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
assert.ok(page.includes('window.__cdBusUpdateNotesScrollLockV24 = true'), '源码缺少 v24 滚动锁标记');
assert.ok(page.includes('html.upd-modal-locked'), '源码缺少更新弹窗滚动锁样式');
assert.ok(/function updLockPageScroll\(/.test(page), '源码缺少更新弹窗滚动锁函数');

const dom = new JSDOM(
  '<!doctype html><html><body><div id="updModal" class="hidden"><div id="updModalNotes"></div></div></body></html>',
  { url: 'https://app.local/', runScripts: 'outside-only', pretendToBeVisual: true }
);
const w = dom.window;
let scrolled = null;
w.scrollTo = function (x, y) { scrolled = [x, y]; };
Object.defineProperty(w, 'scrollX', { value: 3, configurable: true });
Object.defineProperty(w, 'scrollY', { value: 120, configurable: true });
w.eval(src);
assert.equal(w.document.documentElement.classList.contains('upd-modal-locked'), false);
w.document.getElementById('updModal').classList.remove('hidden');
await new Promise((resolve) => setTimeout(resolve, 20));
assert.ok(w.document.documentElement.classList.contains('upd-modal-locked'), '弹窗打开时 html 应锁滚');
assert.ok(w.document.body.classList.contains('upd-modal-locked'), '弹窗打开时 body 应锁滚');
assert.equal(w.document.body.style.top, '-120px');
assert.ok(w.document.getElementById('cdbus-v24-upd-lock'), '热更应注入锁滚样式');
w.document.getElementById('updModal').classList.add('hidden');
await new Promise((resolve) => setTimeout(resolve, 20));
assert.equal(w.document.documentElement.classList.contains('upd-modal-locked'), false, '弹窗关闭后应解除 html 锁滚');
assert.equal(w.document.body.classList.contains('upd-modal-locked'), false, '弹窗关闭后应解除 body 锁滚');
assert.deepEqual(scrolled, [3, 120], '关闭后应恢复原滚动位置');
dom.window.close();

const dom2 = new JSDOM(
  '<!doctype html><html><body><div id="updModal" class="hidden"></div></body></html>',
  { url: 'https://app.local/', runScripts: 'outside-only' }
);
const w2 = dom2.window;
w2.__cdBusUpdateNotesScrollLockV24 = true;
w2.eval(src);
assert.equal(w2.__cdBusUpdateNotesScrollLockHotfixV24, undefined, '带 v24 标记的新页面不应再挂热更逻辑');
dom2.window.close();
console.log('PASS v24 热更准备：更新弹窗打开时锁住背景页面滚动，关闭后恢复');
