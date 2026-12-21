import fs from 'node:fs';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const src = fs.readFileSync(new URL('../tools/hotpatch-v20-font-flat.js', import.meta.url), 'utf8');
const page = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
assert.ok(page.includes('window.__cdBusFontFlatV20 = true'), '源码缺少 v20 字体标记');
const dom = new JSDOM('<!doctype html><html><head></head><body><div class="homehead"><div class="topline"><h1>公交来了</h1></div></div></body></html>', {
  url: 'https://app.local/', runScripts: 'outside-only', pretendToBeVisual: true,
});
const w = dom.window;
w.eval(src);
const style = w.document.getElementById('cdbus-v20-font-flat');
assert.ok(style, 'v20 字体补丁应注入样式');
assert.ok(/text-shadow:none !important/.test(style.textContent), '应取消整页文字浮雕');
assert.ok(/button,input,select,textarea\{font-family:inherit/.test(style.textContent), '表单控件应继承系统字体');
assert.ok(/\.homehead \.topline h1\{[^}]*font-family:inherit/.test(style.textContent), '标题应使用继承字体');
assert.ok(/-webkit-text-fill-color:currentColor !important/.test(style.textContent) && /filter:none !important/.test(style.textContent), '标题应去掉气泡渐变/投影');
dom.window.close();

const dom2 = new JSDOM('<!doctype html><html><head></head><body></body></html>', { url: 'https://app.local/', runScripts: 'outside-only' });
const w2 = dom2.window;
w2.__cdBusFontFlatV20 = true;
w2.eval(src);
assert.equal(w2.document.getElementById('cdbus-v20-font-flat'), null, '新页面带标记时不应再注入');
dom2.window.close();
console.log('PASS v20 热更：取消文字浮雕，字体继承手机系统字体');
