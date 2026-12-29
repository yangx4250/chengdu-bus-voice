import fs from 'node:fs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const root = fileURLToPath(new URL('../', import.meta.url));
const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
/* 已发布的 3.1.0 页面：线上用户手机里还缓存着 v8 浅色热更时的页面 */
const oldHtml = execFileSync('git', ['show', 'v3.1.0:app/assets/index.html'],
  { cwd: root, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
const v8 = fs.readFileSync(new URL('../tools/hotpatch-light-v8.js', import.meta.url), 'utf8');
const v9 = fs.readFileSync(new URL('../tools/hotpatch-v9-selected.js', import.meta.url), 'utf8');

function inspect(source, mode, patches) {
  const dom = new JSDOM(source, { runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window, d = w.document;
  try {
    if (mode) d.documentElement.setAttribute('data-mode', mode);
    for (const p of patches) w.eval(p);
    const chips = [...d.querySelectorAll('#strategyRow .chip')];
    const on = chips.find(c => c.classList.contains('on'));
    const off = chips.find(c => !c.classList.contains('on'));
    assert.ok(on && off, '策略行要有选中与未选中芯片');
    const host = d.createElement('div');
    host.innerHTML =
      '<div class="chip dirchip on" id="tDirOn"></div>' +
      '<div class="chip dirchip" id="tDirOff"></div>' +
      '<div class="chip vchip on" id="tVOn"></div>' +
      '<div class="chip vchip" id="tVOff"></div>' +
      '<div class="navrow">' +
        '<button class="navbtn stationfav on" id="tFavOn"></button>' +
        '<button class="navbtn stationfav" id="tFavOff"></button>' +
        '<button class="navbtn stationwatch on" id="tWatchOn"></button>' +
        '<button class="navbtn alightbtn on" id="tAlightOn"></button>' +
      '</div>';
    d.body.appendChild(host);
    const pick = e => {
      const s = w.getComputedStyle(e);
      return { bg: s.backgroundImage, border: s.borderTopColor, color: s.color, shadow: s.boxShadow };
    };
    const pickId = id => pick(d.getElementById(id));
    return {
      strategyOn: pick(on), strategyOff: pick(off),
      dirOn: pickId('tDirOn'), dirOff: pickId('tDirOff'),
      vOn: pickId('tVOn'), vOff: pickId('tVOff'),
      favOn: pickId('tFavOn'), favOff: pickId('tFavOff'),
      watchOn: pickId('tWatchOn'), alightOn: pickId('tAlightOn'),
    };
  } finally { dom.window.close(); }
}

function assertBoxes(r, label) {
  assert.notEqual(r.strategyOn.bg, r.strategyOff.bg, label + '：策略芯片要恢复浅蓝底');
  assert.notEqual(r.strategyOn.color, r.strategyOff.color, label + '：策略选中文字要变蓝');
  assert.notEqual(r.dirOn.border, r.dirOff.border, label + '：方向芯片选中框要恢复');
  assert.notEqual(r.dirOn.shadow, r.dirOff.shadow, label + '：方向芯片选中内描边要恢复');
  assert.notEqual(r.vOn.border, r.vOff.border, label + '：车辆芯片选中框要恢复');
  assert.notEqual(r.vOn.shadow, r.vOff.shadow, label + '：车辆芯片选中内描边要恢复');
  assert.notEqual(r.favOn.border, r.favOff.border, label + '：收藏按钮选中框要恢复');
  assert.notEqual(r.favOn.color, r.favOff.color, label + '：收藏按钮选中文字要恢复');
  assert.notEqual(r.watchOn.border, r.favOff.border, label + '：上车提醒按钮选中框要恢复');
  assert.notEqual(r.alightOn.border, r.favOff.border, label + '：下车提醒按钮选中框要恢复');
}

/* 新包基础样式（不带任何热更）：所有选中项自带框 */
assertBoxes(inspect(html, null, []), '新包基础样式');

/* 新包基础样式即使被旧热更 v8 注入，也要把框保住（用户安装新包时手机里
   可能还缓存着 v8 热更） */
assertBoxes(inspect(html, null, [v8]), '新包基础样式 + 旧热更 v8');

/* 已发布旧页面 + 线上 v8：复现用户反馈——选中框被 !important 冲掉 */
const broken = inspect(oldHtml, null, [v8]);
assert.equal(broken.strategyOn.bg, broken.strategyOff.bg, '复现：v8 把策略选中态冲成白玻璃');
assert.equal(broken.dirOn.border, broken.dirOff.border, '复现：v8 把方向芯片选中框冲掉');
assert.equal(broken.vOn.border, broken.vOff.border, '复现：v8 把车辆芯片选中框冲掉');
assert.equal(broken.favOn.border, broken.favOff.border, '复现：v8 把收藏按钮选中框冲掉');

/* 旧页面 + v8 + v9 热更：全部选中框恢复 */
assertBoxes(inspect(oldHtml, null, [v8, v9]), '旧页面 + v9');

/* 深色模式不受 v8/v9 影响 */
const darkBase = inspect(oldHtml, 'dark', []);
const darkFixed = inspect(oldHtml, 'dark', [v8, v9]);
assert.notEqual(darkFixed.strategyOn.bg, darkFixed.strategyOff.bg, '深色策略选中态仍要有区别');
assert.deepEqual(darkFixed.strategyOn, darkBase.strategyOn, '深色策略选中态不应被热更改动');
assert.deepEqual(darkFixed.strategyOff, darkBase.strategyOff, '深色策略未选中态不应被热更改动');
assert.deepEqual(darkFixed.dirOn, darkBase.dirOn, '深色方向芯片选中态不应被热更改动');

console.log('PASS 选中态：新包、旧版热更 v9、以及新包遇旧热更缓存，都能看到所有选中框');
