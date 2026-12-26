import fs from 'node:fs';
import assert from 'node:assert/strict';
const cities = await import('../lib/cities.mjs');
const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
const cl = fs.readFileSync(new URL('../app/src/com/chengdu/bus/ChelaileClient.java', import.meta.url), 'utf8');
const mg = fs.readFileSync(new URL('../app/src/com/chengdu/bus/MyGolbsClient.java', import.meta.url), 'utf8');
const readme = fs.readFileSync(new URL('../README.md', import.meta.url), 'utf8');

/* 数据层：天津是车来了节点 006 */
const node = cities.findByName('天津');
assert.ok(node, '城市注册表缺少天津');
assert.equal(node.cityId, '006', '天津应使用车来了 cityId 006');
assert.equal(node.province, '天津', '天津节点应标注省份');
assert.equal(cities.findByCityId('006').name, '天津');
assert.equal(cities.nearestNode(39.0851, 117.1994).node.cityId, '006');
assert.equal(cities.coverageSummary().total, 21, '四川 21 个市州统计不应改变');

/* Android 原生：城市表、省份、城市定位按名字兜底 */
assert.ok(/\{"006", "天津", "天津"\}/.test(cl), 'ChelaileClient CITY_TABLE 缺少天津');
assert.ok(/"006"\.equals\(cityId\)\) return "天津"/.test(cl), 'ChelaileClient provinceOf 缺少天津');
assert.ok(/cityIdOf\(officialName\)/.test(cl), '车来了只回城市名时应回查本地城市表');
assert.ok(!/"mg-tianjin"/.test(mg), '天津不应再用掌上公交节点');

/* 前端首字母、省份分组、文案 */
assert.ok(/天津:'T'/.test(html), '前端 CITY_INITIAL 缺少天津');
assert.ok(/"天津": 4/.test(html), '前端省份排序缺少天津');
assert.ok(/id === "006" \|\| \/天津\//.test(html), '前端 provinceOf 缺少天津兜底识别');
assert.ok(/本\ App\ 用于查询全国城市公交班次与预计到达信息（车来了\ \+\ 掌上公交双源）/.test(html), '许可协议文案未改为全国口径');
assert.ok(/覆盖全国：车来了城市\ \+\ 掌上公交补充城市/.test(html), '设置文案未改为全国口径');
assert.ok(/天津（006）/.test(readme), 'README 未说明天津');

console.log('PASS 天津公交：车来了 006、定位兜底、前端分组与文案均已接入');
