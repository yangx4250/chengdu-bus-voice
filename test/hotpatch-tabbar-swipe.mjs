import fs from 'node:fs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { JSDOM } from 'jsdom';
const old = execFileSync('git', ['show', 'v2.5.5:app/assets/index.html'], { encoding: 'utf8', maxBuffer: 4e6 });
const begin = old.indexOf('  (function bindTabbar() {');
const end = old.indexOf('\n  })();', begin);
assert.ok(begin >= 0 && end > begin);
const bind = old.slice(begin, end + '\n  })();'.length);
const currentBegin = old.indexOf('  function currentTabBtn() {');
const currentEnd = old.indexOf('\n  }', currentBegin);
const current = old.slice(currentBegin, currentEnd + 4);
const patch = fs.readFileSync(process.argv[2] || new URL('../tools/hotpatch-tabbar-swipe.js', import.meta.url), 'utf8');
function setup() {
  const dom = new JSDOM('<div id="tabbar"><div id="tabPill"></div><button id="tabBus" class="on"></button><button id="tabMetro"></button></div>', { runScripts: 'outside-only' });
  const w = dom.window, $ = id => w.document.getElementById(id);
  const calls = { pick: 0, detail: 0, refresh: 0, home: 0 };
  const rect = (left, width) => ({ left, right: left + width, width });
  $('tabbar').getBoundingClientRect = () => rect(0, 400);
  $('tabBus').getBoundingClientRect = () => rect(0, 200);
  $('tabMetro').getBoundingClientRect = () => rect(200, 200);
  $('tabPill').getBoundingClientRect = () => rect(parseFloat($('tabPill').style.left) || 0, 200);
  let time = 10000; w.Date.now = () => time;
  function mark(name) {
    w.view.name = name;
    $('tabMetro').classList.toggle('on', name === 'metroPick');
    $('tabBus').classList.toggle('on', name === 'home');
  }
  Object.assign(w, {
    $, view: { name: 'home' },
    openMetroPick() { calls.pick++; mark('metroPick'); },
    openMetro() { calls.detail++; mark('metro'); },
    renderMetroPickList() { calls.refresh++; },
    showView(name) { if (name === 'home') calls.home++; mark(name); },
    catchUpHome() {}, bindTabbarScrollHide() {}, updateTabbar() {},
    moveTabPill(btn) { $('tabPill').style.left = btn === $('tabMetro') ? '200px' : '0px'; },
  });
  w.eval(current + '\n' + bind);
  function touch(type, x, y = 0, count = 1) {
    const e = new w.Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'touches', { value: type === 'touchend' || type === 'touchcancel' ? [] : Array.from({ length: count }, () => ({ clientX: x, clientY: y })) });
    $('tabbar').dispatchEvent(e);
  }
  return { w, $, calls, touch, apply: () => w.eval(patch), advance: () => { time += 1000; },
    swipe(from, to) { touch('touchstart', from); touch('touchmove', to); touch('touchend', to); }, close: () => w.close() };
}
let n = 0;
function check(name, fn) { const t = setup(); try { fn(t); n++; console.log('✓ ' + name); } finally { t.close(); } }
check('原版可复现：公交横滑会直接进入地铁详情', t => {
  t.swipe(100, 300); assert.equal(t.w.view.name, 'metro'); assert.equal(t.calls.detail, 1);
});
check('热更新覆盖旧绑定：横滑先进入选择页，合成点击不重复切页', t => {
  t.apply(); t.swipe(100, 300); t.$('tabMetro').click();
  assert.equal(t.w.view.name, 'metroPick'); assert.equal(t.calls.pick, 1); assert.equal(t.calls.detail, 0);
});
check('选择页左滑回公交，之后点击轨道仍进入选择页', t => {
  t.apply(); t.swipe(100, 300); t.advance(); t.swipe(300, 100);
  assert.equal(t.w.view.name, 'home'); t.advance(); t.$('tabMetro').click();
  assert.equal(t.w.view.name, 'metroPick'); assert.equal(t.calls.detail, 0);
});
check('正常点按不被拦截，选择页可刷新', t => {
  t.apply(); t.touch('touchstart', 300); t.touch('touchend', 300); t.$('tabMetro').click();
  assert.equal(t.calls.pick, 1); t.$('tabMetro').click(); assert.equal(t.calls.refresh, 1);
});
check('短拖动、纵向滚动、取消手势不误切到详情', t => {
  t.apply(); t.swipe(100, 140); assert.equal(t.w.view.name, 'home');
  t.advance(); t.touch('touchstart', 100, 0); t.touch('touchmove', 120, 150); t.touch('touchend', 120, 150);
  assert.equal(t.w.view.name, 'home');
  t.advance(); t.touch('touchstart', 100); t.touch('touchmove', 300); t.touch('touchcancel', 300);
  assert.equal(t.w.view.name, 'home'); assert.equal(t.calls.detail, 0);
});
check('重复注入仍只有一套手势接管', t => {
  t.apply(); t.apply(); t.swipe(100, 300);
  assert.equal(t.calls.pick, 1); assert.equal(t.calls.detail, 0);
});
check('纵向手势和多指手势后仍能正常横滑', t => {
  t.apply(); t.touch('touchstart', 100); t.touch('touchmove', 300, 0, 2); t.touch('touchend', 300);
  assert.equal(t.w.view.name, 'home'); t.advance(); t.swipe(100, 300); assert.equal(t.w.view.name, 'metroPick');
});
console.log(`旧版底栏热更新回归通过：${n} 项（真实 v2.5.5 事件绑定，无网络请求）`);
