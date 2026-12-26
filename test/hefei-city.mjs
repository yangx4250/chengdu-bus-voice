import fs from 'node:fs';
import assert from 'node:assert/strict';
const cities = await import('../lib/cities.mjs');
const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
const java = fs.readFileSync(new URL('../app/src/com/chengdu/bus/ChelaileClient.java', import.meta.url), 'utf8');
const bridge = fs.readFileSync(new URL('../app/src/com/chengdu/bus/BusBridge.java', import.meta.url), 'utf8');
const readme = fs.readFileSync(new URL('../README.md', import.meta.url), 'utf8');

const node = cities.findByName('合肥');
assert.ok(node, '城市注册表缺少合肥');
assert.equal(node.cityId, '005', '合肥应使用车来了 cityId 005');
assert.equal(node.province, '安徽', '合肥应标注安徽');
assert.equal(cities.findByCityId('005').name, '合肥');
const near = cities.nearestNode(31.8206, 117.2272);
assert.equal(near && near.node.cityId, '005', '合肥坐标应定位到合肥节点');
assert.equal(cities.coverageSummary().total, 21, '四川 21 个市州统计不应改变');

assert.ok(/\{"005", "合肥", "合肥"\}/.test(java), 'Java CITY_TABLE 缺少合肥节点');
assert.ok(/"005"\.equals\(cityId\)\) return "安徽"/.test(java), 'Java provinceOf 缺少安徽规则');
assert.ok(/\{"005", "合肥市"\}/.test(bridge), '掌上公交回退表缺少合肥市');
assert.ok(/合肥:'H'/.test(html), '前端 CITY_INITIAL 缺少合肥');
assert.ok(/"安徽": 6/.test(html), '前端省份排序缺少安徽');
assert.ok(/id === "005" \|\| \/合肥\//.test(html), '前端 provinceOf 缺少合肥兜底识别');
assert.ok(/本\ App\ 用于查询全国城市公交班次与预计到达信息（车来了\ \+\ 掌上公交双源）/.test(html), '许可协议文案未改为全国口径');
assert.ok(/覆盖全国：车来了城市\ \+\ 掌上公交补充城市/.test(html), '设置文案未改为全国口径');
assert.ok(/合肥（005）/.test(readme), 'README 未说明合肥');

console.log('PASS 合肥公交：Java 城市表、注册表、定位、首字母、省份分组、掌上公交回退和文案均已接入');
