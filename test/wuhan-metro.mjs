import fs from 'node:fs';
import assert from 'node:assert/strict';

const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
const dataSrc = fs.readFileSync(new URL('../app/assets/metro-wh-data.js', import.meta.url), 'utf8');
const data = JSON.parse(dataSrc.slice(dataSrc.indexOf('{'), dataSrc.lastIndexOf('}') + 1));

assert.equal(data.lines.length, 13, '武汉应有 13 条地铁路线');
assert.equal(data.lines.reduce((n, l) => n + l.stations.length, 0), 352, '武汉地铁站点条目总数');
assert.ok(data.lines.some((l) => l.id === 'WH1' && l.stations.some((s) => s.name === '径河') && l.stations.some((s) => s.name === '汉口北')));
assert.ok(data.lines.some((l) => l.id === 'WH12' && l.shortName === '12号线' && l.stations.length === 37));
assert.ok(data.lines.some((l) => l.id === 'WH21' && l.shortName === '21号线/阳逻线'));
assert.ok(data.lines.some((l) => l.id === 'WH4' && l.stations.some((s) => s.name === '武汉火车站')));
assert.ok(data.lines.some((l) => l.id === 'WH16' && l.stations.some((s) => s.name === '通航机场')));
assert.ok(data.lines.some((l) => l.id === 'WH19' && l.stations.some((s) => s.name === '武汉站西广场')));

const ids = new Set();
for (const line of data.lines) {
  assert.ok(line.id && line.name && line.shortName && line.badgeText);
  assert.ok(!ids.has(line.id), '武汉线路 id 不能重复：' + line.id);
  ids.add(line.id);
  assert.equal(line.source, 'wh-metro');
  assert.equal(line.city, 'wh');
  assert.ok(/^#[0-9a-f]{6}$/i.test(line.colour), line.name + ' 缺少颜色');
  assert.ok(line.dirs.length >= 2, line.name + ' 缺少方向 ID');
  assert.equal(line.times.length, 2, line.name + ' 缺少双向首末班');
  assert.deepEqual(line.times.map((t) => t.dir).sort(), [line.from, line.to].sort(), line.name + ' 首末班方向');
  for (const t of line.times) {
    assert.match(t.first, /^\d{2}:\d{2}$/, line.name + ' 首班');
    assert.match(t.last, /^\d{2}:\d{2}$/, line.name + ' 末班');
  }
  for (const st of line.stations) {
    assert.ok(st.name && st.sid, line.name + ' 站名/站号');
    assert.ok(Number.isFinite(st.lat) && Number.isFinite(st.lng), line.name + ' 站坐标');
    assert.ok(st.lat > 29.8 && st.lat < 31.2 && st.lng > 113.8 && st.lng < 114.8, st.name + ' 武汉坐标');
  }
}
assert.ok(data.transfers['循礼门'] && data.transfers['循礼门'].includes('WH1') && data.transfers['循礼门'].includes('WH2'), '循礼门换乘');

assert.ok(/<script src="metro-wh-data\.js"><\/script>/.test(html), '页面没有加载武汉地铁数据');
assert.ok(/<script src="metro-tj-data\.js"><\/script>/.test(html), '页面没有加载天津地铁数据');
assert.ok(/data-metro-city="cd"/.test(html) && /data-metro-city="tj"/.test(html) && /data-metro-city="wh"/.test(html), '城市切换缺少成都/天津/武汉');
assert.ok(/function metroLinesForCity/.test(html) && /wh-metro/.test(html), '缺少武汉城市过滤');
assert.ok(/if \(cityId\(\) === "000"\) return "wh"/.test(html), '武汉城市默认应进武汉地铁');
assert.ok(/function metroTransfersForLine/.test(html) && /whTransfers/.test(html), '武汉换乘数据未接入');
assert.ok(/source === "wh-metro"\) return true/.test(html), '武汉线路应标记无实时列车位置');
assert.ok(/武汉地铁线路图：静态站序与首末班/.test(html), '武汉站点详情缺少静态说明');
assert.ok(/metroTrains: 1/.test(html) && /case "metroTrains"/.test(fs.readFileSync(new URL('../app/src/com/chengdu/bus/BusBridge.java', import.meta.url), 'utf8')), '成都地铁实时接口不应被破坏');

console.log('PASS 武汉地铁：13 条线路 / 352 站线路图、城市切换与成都实时保留');
