import fs from 'node:fs';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
const patch = fs.readFileSync(new URL('../tools/hotpatch-v14-transfer-tags.js', import.meta.url), 'utf8');
const metroJson = /<script[^>]*id="metroData"[^>]*>([\s\S]*?)<\/script>/.exec(html)[1];
const stations = [
  { order: 22, name: '凤凰山公园', lat: 30.740596, lng: 104.085866 },
  { order: 23, name: '三环路（BRT）', lat: 30.725256, lng: 104.083016 },
  { order: 25, name: '火车北站西', lat: 30.697076, lng: 104.068856 },
  { order: 26, name: '商贸大道口', lat: 30.697136, lng: 104.060556 },
  { order: 27, name: '西南交大', lat: 30.697186, lng: 104.053596 },
  { order: 28, name: '营门口北', lat: 30.694336, lng: 104.039326 },
];
const chips = stations.map(s => `<div class="chip" data-order="${s.order}"><span class="cbody"><span class="clead"><span class="cname">${s.name}</span></span></span></div>`).join('');
const dom = new JSDOM(`<!doctype html><html><body>
  <script type="application/json" id="metroData">${metroJson}</script>
  <div id="lchips">${chips}</div></body></html>`, { url: 'https://app.local/', runScripts: 'outside-only', pretendToBeVisual: true });
const w = dom.window;
w.cdBusLineView = () => ({ stations });
w.eval(patch);
await new Promise(r => setTimeout(r, 20));
function labels(order) {
  return Array.from(w.document.querySelectorAll(`.chip[data-order="${order}"] .mtag`), x => x.textContent);
}
assert.deepEqual(labels(22), [], '凤凰山公园（不是 BRT 站名）不应被误标');
assert.deepEqual(labels(23), ['BRT'], '三环路（BRT）应标 BRT');
assert.deepEqual(labels(25), ['BRT', '1号线', '7号线'], '火车北站西应补 BRT+1+7 号线');
assert.deepEqual(labels(26), ['BRT', '5号线', '7号线'], '商贸大道口应补 BRT+5+7 号线');
{ const l = labels(27); assert.ok(l.includes('BRT') && l.includes('6号线') && l.includes('7号线'), '西南交大补 BRT，已有地铁不重复：' + l); }
assert.deepEqual(labels(28), ['BRT'], '营门口北应补 BRT');
dom.window.close();

/* 新页面已经有 cdbusStationTransitTags：v14 必须跳过，避免重复补 */
const dom2 = new JSDOM('<div id="lchips"></div>', { url: 'https://app.local/', runScripts: 'outside-only' });
const w2 = dom2.window;
w2.cdBusStationTransitTags = () => [];
w2.eval(patch);
assert.equal(w2.__cdBusTransferTagsV14, undefined, '新页面不应安装旧包补丁');
dom2.window.close();
console.log('PASS v14 热更：旧包补全 BRT 与地铁换乘标签，新包自动跳过');
