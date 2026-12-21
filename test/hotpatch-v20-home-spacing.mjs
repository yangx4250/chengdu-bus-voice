import fs from 'node:fs';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const src = fs.readFileSync(new URL('../tools/hotpatch-v20-home-spacing.js', import.meta.url), 'utf8');
const v19 = fs.readFileSync(new URL('../tools/hotpatch-v19-home-fade.js', import.meta.url), 'utf8');
const page = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
assert.ok(/#homeTop::after \{ height: 12px; \}/.test(page), '源码缺少 12px 吸顶渐变高度');
assert.ok(/#homeBody \{ padding-top: 12px; \}/.test(page), '源码缺少 12px 首页内容区留白');
assert.ok(/#dirs:empty, #chips:empty \{ display: none; \}/.test(page), '源码缺少隐藏空 chips');
assert.ok(page.includes('window.__cdBusHomeSpacingV20 = true'), '源码缺少 v20 标记');

const dom = new JSDOM('<!doctype html><html><head></head><body><div id="homeBody"></div><div id="dirs"></div><div id="chips"></div></body></html>', {
  url: 'https://app.local/', runScripts: 'outside-only', pretendToBeVisual: true,
});
const w = dom.window;
w.eval(v19);
w.eval(src);
const styles = [...w.document.querySelectorAll('style')];
assert.ok(styles.some((s) => s.id === 'cdbus-v19-home-fade'), 'v19 样式应已注入');
const v20 = w.document.getElementById('cdbus-v20-home-spacing');
assert.ok(v20, 'v20 应注入样式');
assert.ok(v20.textContent.includes('#homeBody{padding-top:12px !important;}'));
assert.ok(v20.textContent.includes('#homeTop::after{height:12px !important;}'));
assert.ok(v20.textContent.includes('#dirs:empty,#chips:empty{display:none !important;}'));
assert.ok(styles.indexOf(v20) > styles.findIndex((s) => s.id === 'cdbus-v19-home-fade'), 'v20 样式应在 v19 之后以覆盖 24px');
dom.window.close();

const dom2 = new JSDOM('<!doctype html><html><head></head><body></body></html>', { url: 'https://app.local/', runScripts: 'outside-only' });
const w2 = dom2.window;
w2.__cdBusHomeSpacingV20 = true;
w2.eval(src);
assert.equal(w2.document.getElementById('cdbus-v20-home-spacing'), null, '新页面带标记时不应注入');
dom2.window.close();
console.log('PASS v20 热更：首页留白缩到 12px，隐藏空 chips，保留渐变');
