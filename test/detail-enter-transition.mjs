import fs from 'node:fs';
import assert from 'node:assert/strict';
import { JSDOM, VirtualConsole } from 'jsdom';

const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
assert.ok(/id="detailTransition"/.test(html) && /id="dtLine"/.test(html) && /id="dtStation"/.test(html),
  '缺少详情页进入过渡层');
assert.ok(/\.detail-loading \{[^}]*position: fixed; inset: 0; z-index: 75;/.test(html),
  '过渡层应全屏盖住数据回来前的详情页');
assert.ok(/@keyframes detailPageIn/.test(html) && /@keyframes dlBusMove/.test(html),
  '过渡层与详情页应有过渡动画');
const openFn = (html.match(/async function openDetail\(opts\) \{[\s\S]*?\n  \}/) || [''])[0];
assert.ok(openFn.indexOf('startDetailTransition(opts)') >= 0 &&
  openFn.indexOf('startDetailTransition(opts)') < openFn.indexOf('showView("detail")'),
  '进入详情页应先显示过渡层再切页');
assert.ok(/finally \{[\s\S]{0,120}endDetailTransition\(transSeq\)/.test(openFn),
  '数据加载完成或失败后都要收掉过渡层');
assert.ok(/if \(name !== "detail" && typeof cancelDetailTransition/.test(html),
  '离开详情页时要取消过渡层');

const bridge = {
  start() { return 't0'; },
  poll() { return '{"state":"error","error":"offline"}'; },
  status() { return '{}'; },
  backend() { return 'none'; },
  setView() {}, note() {}, speak() {},
};
const dom = new JSDOM(html, {
  runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://local/',
  virtualConsole: new VirtualConsole(),
  beforeParse(w) { w.AndroidBus = bridge; },
});
try {
  await new Promise((r) => setTimeout(r, 300));
  const w = dom.window, d = w.document;
  const layer = d.getElementById('detailTransition');
  assert.ok(layer.classList.contains('hidden'), '初始不显示过渡层');
  const pending = w.cdBusOpenDetail({
    lineId: 'L1', lineName: '716路', stationName: '龙溪村委会',
    stationId: 's1', fromOrder: 1, title: '716路 · 龙溪村委会'
  });
  assert.equal(layer.classList.contains('hidden'), false, '点进详情页后立即显示过渡层');
  assert.equal(d.getElementById('dtLine').textContent, '716路', '过渡层显示线路号');
  assert.equal(d.getElementById('dtStation').textContent, '龙溪村委会', '过渡层显示站名');
  assert.equal(d.getElementById('detail').classList.contains('hidden'), false, '详情页在过渡层下准备');
  await pending;
  await new Promise((r) => setTimeout(r, 700));
  assert.ok(layer.classList.contains('hidden'), '首屏加载结束后过渡层收起，不再露出空白详情页');
  console.log('PASS 首页进详情过渡：立即可见过渡动画，加载完成才揭示详情页');
} finally {
  dom.window.close();
}
