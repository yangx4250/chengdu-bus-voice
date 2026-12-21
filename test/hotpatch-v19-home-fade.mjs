import fs from 'node:fs';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const src = fs.readFileSync(new URL('../tools/hotpatch-v19-home-fade.js', import.meta.url), 'utf8');
const page = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
assert.ok(/#homeBody \{ padding-top: 24px; \}/.test(page), '源码缺少首页内容区顶部留白');
assert.ok(/#homeTop::after, #mtop::after/.test(page), '吸顶渐变必须保留，避免硬横线');
assert.ok(page.includes('window.__cdBusHomeTopFadeV19 = true'), '源码缺少 v19 标记');

const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', {
  url: 'https://app.local/', runScripts: 'outside-only', pretendToBeVisual: true,
});
const w = dom.window;
w.eval(src);
const style = w.document.getElementById('cdbus-v19-home-fade');
assert.ok(style, 'v19 应注入样式');
assert.ok(style.textContent.includes('#homeBody') && style.textContent.includes('padding-top') && !style.textContent.includes('display:none'));
dom.window.close();

const dom2 = new JSDOM('<!doctype html><html><head></head><body></body></html>', { url: 'https://app.local/', runScripts: 'outside-only' });
const w2 = dom2.window;
w2.__cdBusHomeTopFadeV19 = true;
w2.eval(src);
assert.equal(w2.document.getElementById('cdbus-v19-home-fade'), null, '新页面带标记时不应注入');
dom2.window.close();
console.log('PASS v19 热更：保留吸顶渐变，用 homeBody 顶部留白避免遮挡内容');
