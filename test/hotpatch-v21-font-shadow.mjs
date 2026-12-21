import fs from 'node:fs';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const src = fs.readFileSync(new URL('../tools/hotpatch-v21-font-shadow.js', import.meta.url), 'utf8');
const page = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
assert.ok(page.includes('window.__cdBusFontShadowNoneV21 = true'), '源码缺少 v21 字体阴影标记');
assert.ok(/html body, html body \* \{[^}]*filter: none !important/.test(page), '源码应关闭全部 filter 阴影');
const dom = new JSDOM('<!doctype html><html><head></head><body><span class="chip"><span class="v1">K3路</span></span></body></html>', {
  url: 'https://app.local/', runScripts: 'outside-only', pretendToBeVisual: true,
});
const w = dom.window;
w.eval(src);
const style = w.document.getElementById('cdbus-v21-font-shadow');
assert.ok(style, 'v21 字体阴影补丁应注入样式');
assert.ok(/text-shadow:none !important/.test(style.textContent));
assert.ok(/filter:none !important/.test(style.textContent));
dom.window.close();
const dom2 = new JSDOM('<!doctype html><html><head></head><body></body></html>', { url: 'https://app.local/', runScripts: 'outside-only' });
const w2 = dom2.window;
w2.__cdBusFontShadowNoneV21 = true;
w2.eval(src);
assert.equal(w2.document.getElementById('cdbus-v21-font-shadow'), null, '新页面带标记时不应再注入');
dom2.window.close();
console.log('PASS v21 热更准备：关闭 filter 阴影，彻底取消文字浮雕');
