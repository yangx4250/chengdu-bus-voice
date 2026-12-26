import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
const dataSrc = fs.readFileSync(new URL('../app/assets/metro-hefei-data.js', import.meta.url), 'utf8');
const data = JSON.parse(dataSrc.slice(dataSrc.indexOf('{'), dataSrc.lastIndexOf('}') + 1));
const bridge = fs.readFileSync(new URL('../app/src/com/chengdu/bus/BusBridge.java', import.meta.url), 'utf8');
const client = fs.readFileSync(new URL('../app/src/com/chengdu/bus/HefeiMetroClient.java', import.meta.url), 'utf8');

assert.equal(data.lines.length, 9, '合肥应有 9 条线路');
assert.equal(data.lines.reduce((n, l) => n + l.stations.length, 0), 225, '合肥地铁站点条目总数');
assert.ok(data.lines.some((l) => l.id === 'HF1' && l.stations.some((s) => s.name === '张洼')));
assert.ok(data.lines.some((l) => l.id === 'HFS1' && l.stations.some((s) => s.name === '新桥2号航站楼')), 'S1 线');

const ids = new Set();
for (const line of data.lines) {
  assert.ok(line.source === 'hf-metro' && line.city === 'hf');
  assert.ok(/^#[0-9a-f]{6}$/i.test(line.colour), line.name + ' 颜色');
  assert.ok(line.from && line.to, line.name + ' 起终点');
  assert.ok(line.stations.length > 0, line.name + ' 站数');
  for (const st of line.stations) {
    assert.ok(st.name, line.name + ' 站名');
    assert.ok(/^\d{3,4}$/.test(st.no), line.name + ' 站号应为 3~4 位数字');
  }
  const nos = line.stations.map((s) => s.no);
  assert.equal(new Set(nos).size, nos.length, line.name + ' 站号不能重复');
  ids.add(line.id);
}
assert.equal(ids.size, 9);

assert.ok(/<script src="metro-hefei-data\.js"><\/script>/.test(html), '页面没有加载合肥地铁数据');
assert.ok(/<script src="metro-hefei-official\.js"><\/script>/.test(html), '页面没有加载合肥官方图数据');
const offSrc = fs.readFileSync(new URL('../app/assets/metro-hefei-official.js', import.meta.url), 'utf8');
const offData = JSON.parse(offSrc.slice(offSrc.indexOf('{'), offSrc.lastIndexOf('}') + 1));
assert.equal(offData.lines.length, 9, '合肥官方图应有 9 条线');
assert.equal(offData.lines[0].color, '#9E8368', 'S1 线颜色应与官方一致');
assert.ok(offData.stations['张洼'] && offData.stations['张洼'].lat > 31 && offData.stations['张洼'].lng > 117,
  '官方图站点应带真实经纬度（附近公交/路线用）');
assert.ok(/data-metro-city="hf"/.test(html), '线路选择左上角没有合肥城市项');
assert.ok(/function metroLinesForCity/.test(html), '城市过滤');
assert.ok(/metroCity === "hf" \? "hf-metro"/.test(html), 'metroLinesForCity 未接合肥');
assert.ok(/data-metro-city="hf"[\s\S]*?metroCityName/.test(html) || /合肥/.test(html));
assert.ok(/function hefeiArrivalBlocks/.test(html) && /rpc\("metroHfArrivals"/.test(html), '合肥到站接口');
assert.ok(/metroHfArrivals: 1/.test(html), 'metroHfArrivals 需加入 CITY_FREE_METHODS');
assert.ok(/case "metroHfArrivals"/.test(bridge), 'BusBridge 缺少 metroHfArrivals');
assert.ok(/class HefeiMetroClient/.test(client), '缺少合肥地铁客户端');
assert.ok(/schedule\/station/.test(client), '客户端未指向合肥轨道接口');
assert.ok(/RSA\/ECB\/PKCS1Padding/.test(client) && /MessageDigest\.getInstance\("MD5"\)/.test(client), '客户端缺少签名实现');
assert.ok(/A340120220800001/.test(client), '客户端缺少 appid');
assert.ok(/v2\/bas\/station\/detail/.test(client), '客户端缺少站点详情接口');
assert.ok(/ipis\/station\/nearby_bus/.test(client), '客户端缺少附近公交站接口');
assert.ok(/stationDetail/.test(client) && /nearbyBus/.test(client), '客户端缺少详情/附近公交方法');
assert.ok(/case "metroHfStationDetail"/.test(bridge) && /case "metroHfNearbyBus"/.test(bridge), 'BusBridge 缺少详情/附近公交分派');
assert.ok(/metroHfStationDetail: 1/.test(html) && /metroHfNearbyBus: 1/.test(html), '前端白名单缺少详情/附近公交');
assert.ok(/function openMetroStationInfo/.test(html) && /function renderMpdStrip/.test(html), '缺少站点详情渲染');
assert.ok(/mpd-bubble/.test(html) && /mpd-strip/.test(html), '途经站点缺横滑条/换乘气泡');
assert.ok(/\.mpd-stop::before/.test(html) && /mpd-dotwrap/.test(html), '途经站点缺连接线段/固定圆心容器');
assert.ok(/function showMetroStationPop/.test(html) && /mpSPop/.test(html), '缺少地图点站气泡');
assert.ok(/arrival_time/.test(client), '客户端未返回 absolute arrival_time（车标串车用）');

/* 合肥车标：没有车位置接口，靠各站 arrival_time 串成一趟车 */
assert.ok(/function hfTrainsFromResults/.test(html), '缺少合肥车标推算');
assert.ok(/function hfParseStamp/.test(html), '缺少合肥到站时间解析');
assert.ok(/function loadHefeiTrains/.test(html), '缺少合肥车标加载');
assert.ok(/applyMetroTrainsToTrack/.test(html) && /pos\.fixed/.test(html), '车标进度未支持合肥推算值');

/* 合肥默认仍是线路列表；右上角按钮可切换到官方整图（2026-12-25 起） */
assert.ok(/return metroCity === "tj" \|\| metroCity === "wh";/.test(html), '默认整图只应是天津/武汉（合肥默认列表）');
assert.ok(/id="mpMapToggle"/.test(html), '缺少右上角地铁图切换按钮');

console.log('PASS 合肥地铁：9 条线路 / 225 站 / 官方签名接口 / 不进线路图');

/* 用真实页面里的函数跑一遍「串车」推算，确认车标位置合理 */
function grabFunction(name) {
  const b = html.indexOf('  function ' + name + '(');
  assert.ok(b >= 0, '缺少函数 ' + name);
  const e = html.indexOf('\n  }\n', b);
  assert.ok(e > b, '函数截取失败 ' + name);
  return html.slice(b, e + 4);
}
function bjStamp(ms) {
  const d = new Date(ms + 8 * 3600 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return '' + d.getUTCFullYear() + p(d.getUTCMonth() + 1) + p(d.getUTCDate()) +
    p(d.getUTCHours()) + p(d.getUTCMinutes()) + p(d.getUTCSeconds());
}
const sandbox = { Date, Math, parseInt, isFinite, JSON };
vm.createContext(sandbox);
vm.runInContext(grabFunction('hfParseStamp') + '\n' + grabFunction('hfTrainsFromResults'), sandbox);

const t0 = Date.now() - 60000;
const line = { stations: [{ name: '甲', no: '901' }, { name: '乙', no: '902' }, { name: '丙', no: '903' }] };
const results = [
  { no: '901', data: { ok: true, down: [{ at: bjStamp(t0) }], up: [] } },
  { no: '902', data: { ok: true, down: [{ at: bjStamp(t0 + 120000) }], up: [] } },
  { no: '903', data: { ok: true, down: [{ at: bjStamp(t0 + 240000) }], up: [] } },
];
const trains = sandbox.hfTrainsFromResults(line, results);
assert.equal(trains.length, 1, '应推出一趟车');
assert.equal(trains[0].stationName, '甲');
assert.equal(trains[0].nextStationName, '乙');
assert.ok(trains[0].progress > 0.3 && trains[0].progress < 0.7, '甲→乙 进度应接近一半');
