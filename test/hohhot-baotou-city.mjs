import fs from 'node:fs';
import assert from 'node:assert/strict';
const cities = await import('../lib/cities.mjs');
const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
const java = fs.readFileSync(new URL('../app/src/com/chengdu/bus/ChelaileClient.java', import.meta.url), 'utf8');
const readme = fs.readFileSync(new URL('../README.md', import.meta.url), 'utf8');

const items = [
  { name: '呼和浩特', id: '049', initial: 'H', lat: 40.8426, lng: 111.7492 },
  { name: '包头', id: '067', initial: 'B', lat: 40.6577, lng: 109.8403 },
];
for (const it of items) {
  const node = cities.findByName(it.name);
  assert.ok(node, '城市注册表缺少 ' + it.name);
  assert.equal(node.cityId, it.id, it.name + '城市节点不对');
  assert.equal(node.province, '内蒙古自治区', it.name + '应标注内蒙古');
  const byId = cities.findByCityId(it.id);
  assert.equal(byId.name, it.name, it.name + ' cityId 反查失败');
  const near = cities.nearestNode(it.lat, it.lng);
  assert.equal(near && near.node.cityId, it.id, it.name + '坐标应定位到本城市');
  assert.ok(new RegExp('\\{"' + it.id + '", "' + it.name + '", "' + it.name + '"\\}').test(java), 'Java CITY_TABLE 缺少 ' + it.name);
  assert.ok(new RegExp(it.name + ":'" + it.initial + "'").test(html), '前端 CITY_INITIAL 缺少 ' + it.name);
}
assert.equal(cities.coverageSummary().total, 21, '四川 21 个市州统计不应改变');
assert.ok(/"049"\.equals\(cityId\) \|\| "067"\.equals\(cityId\)\) return "内蒙古自治区"/.test(java), 'Java provinceOf 缺少内蒙古规则');
assert.ok(/内蒙古自治区/.test(html) && /"内蒙古自治区": 2/.test(html), '前端省份分组缺少内蒙古');
assert.ok(!/class="cityfoot"/.test(html), '城市选择器底部说明应取消');
assert.ok(/本\ App\ 用于查询全国城市公交班次与预计到达信息（车来了\ \+\ 掌上公交双源）/.test(html), '许可协议文案未改为全国口径');
assert.ok(/另支持广东珠海（242）、内蒙古呼和浩特（049）和包头（067）/.test(readme), 'README 未说明新城市');
console.log('PASS 呼和浩特/包头：Java 城市表、注册表、定位、首字母、省份分组和文案均已接入');
