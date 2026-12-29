import fs from 'node:fs';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
const html=fs.readFileSync(new URL('../app/assets/index.html',import.meta.url),'utf8');

assert.ok(/id="dbuses"[^>]*><\/div>\s*<div id="dbusFold" class="dbus-fold hidden">\s*<span id="dbusFoldBtn" class="others-toggle"[^>]*>收起 ▴<\/span>/.test(html),'车辆芯片下方要有折叠按钮');
assert.ok(/id="dbusFoldBtn"[\s\S]{0,200}id="dmapCard"/.test(html),'折叠按钮跟随车辆芯片、位于地图之前');
assert.ok(/var busChipsFolded = false;/.test(html),'进入详情默认展开全部车辆芯片');
assert.ok(/resetOthersFold\(\);\s*\/\*[\s\S]{0,120}\*\/\s*resetBusChipsFold\(\);/.test(html),'进入详情页要重置车辆芯片为展开');
assert.ok(/#dbuses\.folded \{ display: none !important; \}/.test(html),'折叠后要隐藏车辆芯片');
assert.ok(/dbusFoldBtn\.onclick = function[\s\S]{0,180}toggleBusChipsFold\(\)/.test(html),'折叠按钮要绑定切换事件');

const start=html.indexOf('  var busChipsFolded = false;');
const end=html.indexOf('  function renderBusChips()',start);
assert.ok(start>=0 && end>start);
const dom=new JSDOM('<div id="detail"><div id="dbuses" class="chips"></div><div id="dbusFold" class="dbus-fold hidden"><span id="dbusFoldBtn" class="others-toggle" aria-expanded="true">收起 ▴</span></div></div>',{runScripts:'outside-only'});
try {
  const w=dom.window;
  w.$=id=>w.document.getElementById(id);
  w.view={buses:[{busId:'A'},{busId:'B'}]};
  w.eval(html.slice(start,end));
  const box=w.document.getElementById('dbuses');
  const row=w.document.getElementById('dbusFold');
  const btn=w.document.getElementById('dbusFoldBtn');
  w.resetBusChipsFold();
  assert.equal(box.classList.contains('folded'),false);
  assert.equal(row.classList.contains('hidden'),true);
  w.syncBusFold();
  assert.equal(row.classList.contains('hidden'),false,'有车辆时要显示折叠按钮');
  assert.equal(box.classList.contains('folded'),false,'默认展开全部');
  assert.equal(btn.textContent,'收起 ▴');
  w.toggleBusChipsFold();
  assert.equal(box.classList.contains('folded'),true,'点按钮要收起车辆芯片');
  assert.equal(btn.textContent,'展开 ▾');
  assert.equal(btn.getAttribute('aria-expanded'),'false');
  w.toggleBusChipsFold();
  assert.equal(box.classList.contains('folded'),false,'再点要展开全部');
  assert.equal(btn.textContent,'收起 ▴');
  w.view.buses=[];
  w.syncBusFold();
  assert.equal(row.classList.contains('hidden'),true,'没有车辆时不显示折叠按钮');
  assert.equal(box.classList.contains('folded'),false);
  console.log('PASS 车辆芯片折叠：默认展开全部，按钮收起/展开，无车辆自动隐藏');
} finally { dom.window.close(); }
