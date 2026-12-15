import fs from 'node:fs';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
const begin = html.indexOf('  (function bindTabbar() {');
const end = html.indexOf('\n  })();', begin);
assert.ok(begin >= 0 && end > begin);
const bind = html.slice(begin, end + '\n  })();'.length);
const currentBegin = html.indexOf('  function currentTabBtn() {');
const currentEnd = html.indexOf('\n  }', currentBegin);
const current = html.slice(currentBegin, currentEnd + 4);
const dom = new JSDOM('<div id="tabbar"><div id="tabPill"></div><button id="tabBus"></button><button id="tabMetro"></button></div>', { runScripts: 'outside-only' });
const w = dom.window;
const $ = id => w.document.getElementById(id);
const calls = { pick: 0, detail: 0, refresh: 0, home: 0 };
const rect = (left, width) => ({ left, right: left + width, width });
$('tabbar').getBoundingClientRect = () => rect(0, 400);
$('tabBus').getBoundingClientRect = () => rect(0, 200);
$('tabMetro').getBoundingClientRect = () => rect(200, 200);
$('tabPill').getBoundingClientRect = () => rect(parseFloat($('tabPill').style.left) || 0, 200);
Object.assign(w, {
  $, view: { name: 'home' },
  openMetroPick() { calls.pick++; w.view.name = 'metroPick'; },
  openMetro() { calls.detail++; w.view.name = 'metro'; },
  renderMetroPickList() { calls.refresh++; },
  showView(name) { if (name === 'home') calls.home++; w.view.name = name; },
  catchUpHome() {}, bindTabbarScrollHide() {}, updateTabbar() {}, refreshYibinSites() {},
  moveTabPill(btn) { $('tabPill').style.left = btn === $('tabMetro') ? '200px' : '0px'; },
});
function touch(type, x) {
  const e = new w.Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(e, 'touches', { value: type === 'touchend' ? [] : [{ clientX: x, clientY: 0 }] });
  $('tabbar').dispatchEvent(e);
}
function swipe(from, to) { touch('touchstart', from); touch('touchmove', to); touch('touchend', to); }
const settle = () => new Promise(resolve => setTimeout(resolve, 500));
try {
  w.TAB_DROP_W=66;
  w.eval(current + '\n' + bind);
  swipe(100, 300);
  assert.equal(w.view.name, 'metroPick'); assert.equal(calls.detail, 0); assert.equal(calls.pick, 1);
  // 模拟 touchend 后浏览器合成 click；同一手势不得再导航到详情。
  $('tabMetro').click(); assert.equal(calls.pick, 1); assert.equal(calls.detail, 0);
  console.log('✓ 公交滑到轨道先到选择页，合成点击不重复跳页');
  await settle();
  assert.equal(w.currentTabBtn(), $('tabMetro'));
  console.log('✓ 选择页气泡选中轨道公交');
  swipe(300, 100); assert.equal(w.view.name, 'home');
  await settle(); $('tabMetro').click(); assert.equal(w.view.name, 'metroPick');
  console.log('✓ 反向滑动回公交，点击轨道同样进入选择页');
  const previousPick = calls.pick;
  await settle(); $('tabMetro').click(); assert.equal(calls.pick, previousPick); assert.equal(calls.refresh, 1);
  console.log('✓ 选择页再次点击只刷新列表');
  w.view.name = 'metro'; $('tabMetro').click(); assert.equal(w.view.name, 'metroPick');
  console.log('✓ 地铁详情返回轨道入口仍进入选择页');
  w.view.name = 'home'; $('tabPill').style.left = '0px';
  swipe(100, 140); assert.equal(w.view.name, 'home'); assert.equal(calls.detail, 0);
  console.log('✓ 短距离拖动留在公交页');
  console.log('底栏滑动回归通过：6 项，执行生产绑定函数，无网络请求');
} finally { w.close(); }
