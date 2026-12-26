import fs from 'node:fs';
import assert from 'node:assert/strict';

const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
const dataSrc = fs.readFileSync(new URL('../app/assets/metro-tj-data.js', import.meta.url), 'utf8');
const jsonText = dataSrc.slice(dataSrc.indexOf('{'), dataSrc.lastIndexOf('}') + 1);
const data = JSON.parse(jsonText);
const busBridge = fs.readFileSync(new URL('../app/src/com/chengdu/bus/BusBridge.java', import.meta.url), 'utf8');
const client = fs.readFileSync(new URL('../app/src/com/chengdu/bus/TianjinMetroClient.java', import.meta.url), 'utf8');

assert.equal(data.lines.length, 14, '天津应有 14 条线路（4号线南北分段）');
assert.equal(data.lines.reduce((n, l) => n + l.stations.length, 0), 299, '天津地铁站点总数');
assert.ok(data.lines.some((l) => l.id === 'TJ1' && l.stations.some((s) => s.name === '营口道')));
assert.ok(data.lines.some((l) => l.id === 'TJ10' && l.stations.length === 21), '10号线');
assert.ok(data.lines.some((l) => l.id === 'TJJJ' && l.stations.some((s) => s.name === '团泊医学园')), '津静线');
assert.ok(data.lines.some((l) => l.id === 'TJ4S') && data.lines.some((l) => l.id === 'TJ4N'), '4号线南北段');
assert.equal(data.lines.filter((l) => l.id === 'TJZ4').length, 1, 'Z4线');

const lineIds = new Set(data.lines.map((l) => l.id));
const allDirs = new Set();
let queryCount = 0;
for (const line of data.lines) {
  assert.ok(line.source === 'tj-metro' && line.city === 'tj');
  assert.ok(/^#[0-9a-f]{6}$/i.test(line.colour), line.name + ' 颜色');
  assert.equal(line.dirs.length, 2, line.name + ' 方向');
  assert.ok(!allDirs.has(line.dirs[0]) && !allDirs.has(line.dirs[1]), line.name + ' 方向 ID 不能复用');
  line.dirs.forEach((d) => allDirs.add(d));
  assert.equal(line.times.length, 2, line.name + ' 双向首末班');
  const dirs = line.times.map((t) => t.dir).sort();
  assert.deepEqual(dirs, [line.from, line.to].sort(), line.name + ' 首末班方向');
  for (const t of line.times) {
    assert.match(t.first, /^\d{2}:\d{2}$/, line.name + ' 首班');
    assert.match(t.last, /^\d{2}:\d{2}$/, line.name + ' 末班');
  }
  for (const st of line.stations) {
    assert.ok(st.name && st.sid && st.sidRev, line.name + ' 站名/双向站号');
    assert.ok(Number.isFinite(st.lat) && Number.isFinite(st.lng), line.name + ' 站坐标');
    assert.ok(st.lat > 38 && st.lat < 40.5 && st.lng > 116.5 && st.lng < 118.5, st.name + ' 天津坐标');
  }
}
assert.equal(allDirs.size, 28, '14 条线路共 28 个方向 ID');

for (const [key, inValue] of Object.entries(data.arrivals)) {
  const [dir, sid] = key.split('|');
  assert.ok(allDirs.has(dir), '查询方向必须属于天津线路：' + key);
  assert.ok(inValue.length > 200, '查询串应有效：' + key);
  queryCount++;
}
assert.equal(queryCount, 41, '内置 41 个站点到站查询');
for (const lid of lineIds) {
  assert.ok(Object.keys(data.arrivals).some((k) => data.lines.find((l) => l.id === lid).dirs.includes(k.split('|')[0])),
    lid + ' 至少要有一个站点到站查询');
}
assert.ok(data.transfers['西站'] && data.transfers['西站'].length >= 3, '西站换乘');

assert.ok(/<script src="metro-tj-data\.js"><\/script>/.test(html), '页面没有加载天津地铁数据');
assert.ok(/id="mpCity"/.test(html) && /data-metro-city="tj"/.test(html), '线路选择左上角没有城市选择');
assert.ok(/function metroLinesForCity/.test(html), '城市过滤');
assert.ok(/function tianjinArrivalBlocks/.test(html) && /rpc\("metroTjArrivals"/.test(html), '天津到站接口');
assert.ok(/metroTjArrivals: 1/.test(html), ' metroTjArrivals 需加入 CITY_FREE_METHODS');
assert.ok(/case "metroTjArrivals"/.test(busBridge), 'BusBridge 缺少 metroTjArrivals');
assert.ok(/class TianjinMetroClient/.test(client) && /railway_depart_time_v2/.test(client), '缺少天津地铁客户端');
assert.ok(/stationDepartTime/.test(client) && /tripTime/.test(client), '客户端未解析到站结果');

console.log('PASS 天津地铁：14 条线路 / 299 站 / 41 个到站查询，城市选择与原生接口齐全');
