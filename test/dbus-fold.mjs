import fs from 'node:fs';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
const html=fs.readFileSync(new URL('../app/assets/index.html',import.meta.url),'utf8');

/* 结构：车辆信息行就是折叠气泡，位于车辆芯片上方；不再单独占一行 */
assert.ok(/id="dbusinfo"[\s\S]{0,260}id="dbusInfoText"[\s\S]{0,200}id="dbusFoldBtn"[\s\S]{0,200}id="dbuses"/.test(html),'车辆信息行内要有文字和折叠按钮，且位于车辆芯片上方');
assert.ok(!/id="dbusFold"/.test(html),'不应再保留单独的 dbusFold 行');
assert.ok(/id="dbusFoldBtn"[^>]*>收起 ▴<\/span>/.test(html),'折叠按钮默认显示收起');
assert.ok(/id="dbusinfo"[^>]*class="dhead"/.test(html),'车辆信息行仍保留 dhead 基础类');
assert.ok(/var busChipsFolded = false;/.test(html),'进入详情默认展开全部车辆芯片');
assert.ok(/resetOthersFold\(\);\s*\/\*[\s\S]{0,120}\*\/\s*resetBusChipsFold\(\);/.test(html),'进入详情页要重置车辆芯片为展开');
assert.ok(/#dbuses\.folded \{ display: none !important; \}/.test(html),'折叠后要隐藏车辆芯片');
assert.ok(/dbusInfoRow\.onclick = function \(\) \{ toggleBusChipsFold\(\); \}/.test(html),'点车辆信息整行气泡要切换折叠');
assert.ok(/dbusFoldBtn\.onclick = function[\s\S]{0,180}toggleBusChipsFold\(\)/.test(html),'折叠按钮自身也要绑定切换事件');

/* 车辆信息行和同站其它头部都做成整行玻璃气泡 */
assert.ok(/#detail #dbusinfo \{[\s\S]{0,500}background: var\(--liquid-btn-bg\);/.test(html),'车辆信息行要覆盖整行液态玻璃气泡');
assert.ok(/#detail #dbusinfo \{[\s\S]{0,500}border-radius: var\(--radius-999\);/.test(html),'车辆信息行气泡要圆角整行');
assert.ok(/#detail #dothers \.others-label \{[\s\S]{0,500}background: var\(--liquid-btn-bg\);/.test(html),'同站其它头部气泡也要覆盖整行');
assert.ok(/#detail #dothers \.others-label \{[\s\S]{0,500}cursor: pointer;/.test(html),'同站其它整行气泡要可点击');
assert.ok((html.match(/label\.onclick = function \(\) \{\s*othersFolded = !othersFolded;/g)||[]).length>=2,'两处同站其它渲染都要支持整行点击收起/展开');
assert.ok((html.match(/toggle\.onclick = function \(ev\) \{\s*if \(ev && ev\.stopPropagation\) ev\.stopPropagation\(\);/g)||[]).length>=2,'点内部按钮不能和整行点击重复触发');

/* 行为：默认展开、点整行/按钮收起、再点展开、无车辆隐藏 */
const start=html.indexOf('  var busChipsFolded = false;');
const end=html.indexOf('  function renderBusChips()',start);
assert.ok(start>=0 && end>start);
const dom=new JSDOM('<div id="detail"><div id="dbusinfo" class="dhead"><span id="dbusInfoText"></span><span id="dbusFoldBtn" class="others-toggle" aria-expanded="true">收起 ▴</span></div><div id="dbuses" class="chips"></div></div>',{runScripts:'outside-only'});
try {
  const w=dom.window;
  w.$=id=>w.document.getElementById(id);
  w.view={buses:[{busId:'A'},{busId:'B'}]};
  w.eval(html.slice(start,end));
  const box=w.document.getElementById('dbuses');
  const btn=w.document.getElementById('dbusFoldBtn');
  w.resetBusChipsFold();
  assert.equal(box.classList.contains('folded'),false);
  w.syncBusFold();
  assert.equal(btn.style.display,'','有车辆时要显示折叠按钮');
  assert.equal(box.classList.contains('folded'),false,'默认展开全部');
  assert.equal(btn.textContent,'收起 ▴');
  w.toggleBusChipsFold();
  assert.equal(box.classList.contains('folded'),true,'点气泡要收起车辆芯片');
  assert.equal(btn.textContent,'展开 ▾');
  assert.equal(btn.getAttribute('aria-expanded'),'false');
  w.toggleBusChipsFold();
  assert.equal(box.classList.contains('folded'),false,'再点要展开全部');
  assert.equal(btn.textContent,'收起 ▴');
  w.view.buses=[];
  w.syncBusFold();
  assert.equal(btn.style.display,'none','没有车辆时不显示折叠按钮');
  assert.equal(box.classList.contains('folded'),false);
  console.log('PASS 车辆芯片折叠：信息行整行气泡可点，默认展开全部，按钮收起/展开，无车辆隐藏');
} finally { dom.window.close(); }
