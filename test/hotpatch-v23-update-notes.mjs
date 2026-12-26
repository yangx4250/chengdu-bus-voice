import fs from 'node:fs';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const src = fs.readFileSync(new URL('../tools/hotpatch-v23-update-notes.js', import.meta.url), 'utf8');
const page = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
assert.ok(page.includes('window.__cdBusUpdateNotesScrollV23 = true'), '源码缺少 v23 更新日志滚动标记');
assert.ok(/function updFitNoteScroll\(/.test(page), '源码缺少超过 5 条时的滚动高度计算');
assert.ok(!/out\.length < 5/.test(src), 'v23 热更不应再限制 5 条');

const notes = Array.from({ length: 9 }, (_, i) => '- 第' + (i + 1) + '条更新内容').join('\n');
const dom = new JSDOM(
  '<!doctype html><html><body><div id="updModal" class="hidden">' +
  '<div id="updModalVer">版本 v3.1.1（当前 3.0.0）</div>' +
  '<div id="updModalState"></div>' +
  '<div id="updModalNotes" class="updnotes">' +
  '<div class="un-title">本版更新</div><ul><li>第1条更新内容</li><li>第2条更新内容</li>' +
  '<li>第3条更新内容</li><li>第4条更新内容</li><li>第5条更新内容</li></ul></div>' +
  '</div></body></html>',
  { url: 'https://app.local/', runScripts: 'outside-only', pretendToBeVisual: true }
);
const w = dom.window;
w.HTMLElement.prototype.getBoundingClientRect = function () {
  if (this.id === 'updModalNotes') {
    return { top: 0, bottom: 1000, height: 1000, width: 300, left: 0, right: 300 };
  }
  if (this.tagName === 'LI' && this.parentNode) {
    const index = [...this.parentNode.children].indexOf(this);
    return { top: index * 40, bottom: index * 40 + 40, height: 40, width: 200, left: 0, right: 200 };
  }
  return { top: 0, bottom: 0, height: 0, width: 0, left: 0, right: 0 };
};
let polls = 0;
w.AndroidBus = {
  updatePoll() {
    polls += 1;
    return JSON.stringify({
      state: 'checked',
      data: { hasUpdate: true, latest: 'v3.1.1', notes },
    });
  },
};
w.eval(src);
w.document.getElementById('updModal').classList.remove('hidden');
await new Promise((resolve) => setTimeout(resolve, 20));
const box = w.document.getElementById('updModalNotes');
const items = [...box.querySelectorAll('li')].map((li) => li.textContent);
assert.equal(items.length, 9, '更新日志应显示全部 9 条');
assert.equal(items[8], '第9条更新内容');
assert.ok(polls >= 1, '空状态弹窗也应通过 updatePoll 读取完整说明');
assert.match(box.style.maxHeight, /^\d+px$/, '超过 5 条时应限制可视高度以支持滚动');
assert.ok(parseInt(box.style.maxHeight, 10) < 1000, '可视高度应低于全部 9 条的高度');
dom.window.close();

const dom2 = new JSDOM(
  '<!doctype html><html><body><div id="updModal" class="hidden"><div id="updModalVer">版本 3.1.1</div>' +
  '<div id="updModalState"></div><div id="updModalNotes"></div></div></body></html>',
  { url: 'https://app.local/', runScripts: 'outside-only' }
);
const w2 = dom2.window;
w2.__cdBusUpdateNotesScrollV23 = true;
w2.eval(src);
assert.equal(w2.__cdBusUpdateNotesScrollHotfixV23, undefined, '带 v23 标记的新页面不应再挂热更逻辑');
dom2.window.close();
console.log('PASS v23 热更准备：超过 5 条完整显示并在日志框内滑动');
