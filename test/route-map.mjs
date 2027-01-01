import fs from 'node:fs';
import assert from 'node:assert/strict';
import { JSDOM, VirtualConsole } from 'jsdom';

const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');

/* 去哪儿页：旧规划界面全部隐藏，页面只显示地图容器 */
assert.ok(/<div id="route" class="hidden">\s*<div id="routeMap"><\/div>/.test(html), '去哪儿页顶层只应保留 #routeMap');
const routeBlock = html.slice(html.indexOf('<div id="route" class="hidden">'), html.indexOf('<div id="searchPage"'));
assert.ok(/id="routeLegacy" class="hidden" style="display:none"/.test(routeBlock), '旧去哪儿 DOM 必须隐藏保留，不可显示');
assert.ok(/#routeMap \{ position: absolute; inset: 0;/.test(html), '去哪儿地图应铺满页面');
assert.ok(/function routeMapOnShow\(\)/.test(html) && /name === "route" && typeof routeMapOnShow === "function"\) routeMapOnShow\(\)/.test(html),
  '切到去哪儿时应初始化地图');
assert.ok(/function routeMapBind\(\)[\s\S]{0,1200}touchstart/.test(html) && /function routeMapPan\(/.test(html) && /function routeMapZoomBy\(/.test(html),
  '去哪儿地图应支持拖动和缩放');

const vc = new VirtualConsole();
const errors = [];
vc.on('jsdomError', (e) => { if (!/scrollTo/.test(e.message)) errors.push(e.message); });
const dom = new JSDOM(html, {
  runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://local/', virtualConsole: vc,
  beforeParse(w) {
    w.AndroidBus = {
      start() { return 't0'; }, poll() { return '{"state":"error","error":"offline"}'; },
      status() { return '{}'; }, backend() { return 'none'; },
      setView() {}, note() {}, speak() {}, navApps() { return '{"apps":[]}'; },
    };
  },
});
try {
  await new Promise((r) => setTimeout(r, 300));
  const w = dom.window, d = w.document;
  d.getElementById('tabRoute').click();
  await new Promise((r) => setTimeout(r, 150));
  const route = d.getElementById('route');
  const map = d.getElementById('routeMap');
  assert.equal(route.classList.contains('hidden'), false, '点击底栏去哪儿应进入地图页');
  assert.ok(map.querySelectorAll('.rtm-tile').length > 0, '去哪儿页应渲染出地图瓦片');
  assert.equal(d.getElementById('routeLegacy').style.display, 'none', '旧规划界面不可显示');
  assert.equal(errors.length, 0, '去哪儿地图渲染不应抛错：' + errors.join('; '));
  console.log('PASS 去哪儿页清空旧界面并显示可拖动缩放地图');
} finally {
  dom.window.close();
}
