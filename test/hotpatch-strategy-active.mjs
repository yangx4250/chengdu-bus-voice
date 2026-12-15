import fs from 'node:fs';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
const v8 = fs.readFileSync(new URL('../tools/hotpatch-light-v8.js', import.meta.url), 'utf8');
const v9 = fs.readFileSync(new URL('../tools/hotpatch-v9-selected.js', import.meta.url), 'utf8');

function computed(mode, patches) {
  const dom = new JSDOM(html, { runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window, d = w.document;
  try {
    if (mode) d.documentElement.setAttribute('data-mode', mode);
    for (const p of patches) w.eval(p);
    const chips = [...d.querySelectorAll('#strategyRow .chip')];
    const on = chips.find(c => c.classList.contains('on'));
    const off = chips.find(c => !c.classList.contains('on'));
    assert.ok(on && off, '策略行要有选中与未选中芯片');
    const pick = e => {
      const s = w.getComputedStyle(e);
      return { bg: s.backgroundImage, border: s.borderTopColor, color: s.color };
    };
    return { on: pick(on), off: pick(off) };
  } finally { dom.window.close(); }
}

/* 页面自带样式（不带热更）：浅色选中项要有明显区别 */
const base = computed(null, []);
assert.notEqual(base.on.bg, base.off.bg, '浅色未热更时选中态就要和未选中区分开');
assert.notEqual(base.on.color, base.off.color, '浅色选中文字要变蓝');

/* v8 是线上已经下发的浅色补丁：复现用户反馈——选中态被 !important 冲掉 */
const broken = computed(null, [v8]);
assert.equal(broken.on.bg, broken.off.bg, '复现：v8 浅色补丁会把选中态冲成白玻璃');
assert.equal(broken.on.border, broken.off.border);

/* v9 必须盖过 v8 的 !important，浅色选中项重新可见 */
const fixed = computed(null, [v8, v9]);
assert.notEqual(fixed.on.bg, fixed.off.bg, 'v9 后浅色选中项要恢复浅蓝底');
assert.notEqual(fixed.on.color, fixed.off.color, 'v9 后浅色选中文字要恢复蓝色');
assert.equal(fixed.off.bg, broken.off.bg, '未选中项保持原样');

/* 深色模式不受 v8/v9 影响 */
const darkBase = computed('dark', []);
const darkFixed = computed('dark', [v8, v9]);
assert.notEqual(darkFixed.on.bg, darkFixed.off.bg, '深色选中态仍要有区别');
assert.deepEqual(darkFixed.on, darkBase.on, '深色选中态不应被热更改动');
assert.deepEqual(darkFixed.off, darkBase.off, '深色未选中态不应被热更改动');

/* 其他选中控件（方向/车辆芯片、收藏、盯站、下车提醒）的框也要回来 */
function allBoxes(patches) {
  const dom = new JSDOM(html, { runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window, d = w.document;
  try {
    for (const p of patches) w.eval(p);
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
    const pick = id => {
      const s = w.getComputedStyle(d.getElementById(id));
      return { border: s.borderTopColor, color: s.color, shadow: s.boxShadow };
    };
    return {
      dirOn: pick('tDirOn'), dirOff: pick('tDirOff'),
      vOn: pick('tVOn'), vOff: pick('tVOff'),
      favOn: pick('tFavOn'), favOff: pick('tFavOff'),
      watchOn: pick('tWatchOn'), alightOn: pick('tAlightOn'),
    };
  } finally { dom.window.close(); }
}
const boxesBroken = allBoxes([v8]);
assert.equal(boxesBroken.dirOn.border, boxesBroken.dirOff.border, '复现：v8 把方向芯片选中框也冲掉');
assert.equal(boxesBroken.vOn.border, boxesBroken.vOff.border, '复现：v8 把车辆芯片选中框也冲掉');
const boxes = allBoxes([v8, v9]);
assert.notEqual(boxes.dirOn.border, boxes.dirOff.border, '方向芯片选中框要恢复');
assert.notEqual(boxes.vOn.border, boxes.vOff.border, '车辆芯片选中框要恢复');
assert.notEqual(boxes.dirOn.shadow, boxes.dirOff.shadow, '方向芯片选中内描边要恢复');
assert.notEqual(boxes.vOn.shadow, boxes.vOff.shadow, '车辆芯片选中内描边要恢复');
assert.notEqual(boxes.favOn.border, boxes.favOff.border, '收藏按钮选中框要恢复');
assert.notEqual(boxes.favOn.color, boxes.favOff.color, '收藏按钮选中文字要恢复');
assert.notEqual(boxes.watchOn.border, boxes.favOff.border, '盯站按钮选中框要恢复');
assert.notEqual(boxes.alightOn.border, boxes.favOff.border, '下车提醒按钮选中框要恢复');

console.log('PASS 选中态：策略、方向、车辆、收藏、盯站、下车提醒的框都由 v9 恢复');
