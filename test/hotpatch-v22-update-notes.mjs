import fs from 'node:fs';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const src = fs.readFileSync(new URL('../tools/hotpatch-v22-update-notes.js', import.meta.url), 'utf8');
const page = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
assert.ok(page.includes('window.__cdBusUpdateNotesNoLimitV22 = true'), '源码缺少 v22 更新日志标记');
assert.ok(!/out\.length < 5/.test(src), 'v22 热更不应再限制 5 条');

const notes = Array.from({ length: 9 }, (_, i) => '- 第' + (i + 1) + '条更新内容').join('\n');
const dom = new JSDOM(
  '<!doctype html><html><body><div id="updModal" class="hidden">' +
  '<div id="updModalVer">版本 v3.1.0（当前 3.0.0）</div>' +
  '<div id="updModalState">有新版本 3.1.0（Gitee），可以下载安装</div>' +
  '<div id="updModalNotes" class="updnotes">' +
  '<div class="un-title">本版更新</div><ul><li>第1条更新内容</li><li>第2条更新内容</li>' +
  '<li>第3条更新内容</li><li>第4条更新内容</li><li>第5条更新内容</li></ul></div>' +
  '</div></body></html>',
  { url: 'https://app.local/', runScripts: 'outside-only', pretendToBeVisual: true }
);
const w = dom.window;
let polls = 0;
w.AndroidBus = {
  updatePoll() {
    polls += 1;
    return JSON.stringify({
      state: 'checked',
      data: { hasUpdate: true, latest: 'v3.1.0', notes },
    });
  },
};
w.eval(src);
w.document.getElementById('updModal').classList.remove('hidden');
await new Promise((resolve) => setTimeout(resolve, 20));
const items = [...w.document.querySelectorAll('#updModalNotes li')].map((li) => li.textContent);
assert.equal(items.length, 9, '更新日志应显示全部 9 条');
assert.equal(items[8], '第9条更新内容');
assert.ok(polls >= 1, '应通过原生 updatePoll 读取完整说明');
dom.window.close();

const dom2 = new JSDOM(
  '<!doctype html><html><body><div id="updModal" class="hidden"><div id="updModalVer">版本 3.1.0</div>' +
  '<div id="updModalState"></div><div id="updModalNotes"></div></div></body></html>',
  { url: 'https://app.local/', runScripts: 'outside-only' }
);
const w2 = dom2.window;
w2.__cdBusUpdateNotesNoLimitV22 = true;
w2.eval(src);
assert.equal(w2.__cdBusUpdateNotesNoLimitHotfixV22, undefined, '带 v22 标记的新页面不应再挂热更逻辑');
dom2.window.close();
console.log('PASS v22 热更准备：更新弹窗从 updatePoll 取完整日志，不再限制 5 条');
