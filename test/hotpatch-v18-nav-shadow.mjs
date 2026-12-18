import fs from 'node:fs';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const src = fs.readFileSync(new URL('../tools/hotpatch-v18-nav-shadow.js', import.meta.url), 'utf8');
const page = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
assert.ok(/#dnavpick \{ -webkit-backdrop-filter: none !important;/.test(page), '源码缺少导航弹层去阴影样式');
assert.ok(page.includes('window.__cdBusNavModalShadowV18 = true'), '源码缺少 v18 标记');
const dom = new JSDOM('<!doctype html><html><head></head><body><div id="dnavpick"></div></body></html>', {
  url: 'https://app.local/', runScripts: 'outside-only', pretendToBeVisual: true,
});
const w = dom.window;
w.eval(src);
const style = w.document.getElementById('cdbus-v18-nav-shadow');
assert.ok(style, 'v18 应注入样式');
assert.ok(style.textContent.includes('#dnavpick') && style.textContent.includes('backdrop-filter:none') && style.textContent.includes('box-shadow:none'));
dom.window.close();
const dom2 = new JSDOM('<!doctype html><html><head></head><body></body></html>', { url: 'https://app.local/', runScripts: 'outside-only' });
const w2 = dom2.window;
w2.__cdBusNavModalShadowV18 = true;
w2.eval(src);
assert.equal(w2.document.getElementById('cdbus-v18-nav-shadow'), null, '新页面带标记时不应注入');
dom2.window.close();
console.log('PASS v18 热更：去除导航选地图弹层四角灰影');
