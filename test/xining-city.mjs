import fs from 'node:fs';
import assert from 'node:assert/strict';
const cities = await import('../lib/cities.mjs');
const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
const cl = fs.readFileSync(new URL('../app/src/com/chengdu/bus/ChelaileClient.java', import.meta.url), 'utf8');
const mg = fs.readFileSync(new URL('../app/src/com/chengdu/bus/MyGolbsClient.java', import.meta.url), 'utf8');
const readme = fs.readFileSync(new URL('../README.md', import.meta.url), 'utf8');

/* 数据层：西宁是车来了节点 566 */
const node = cities.findByName('西宁');
assert.ok(node, '城市注册表缺少西宁');
assert.equal(node.cityId, '566', '西宁应使用车来了 cityId 566');
assert.equal(node.province, '青海', '西宁节点应标注省份青海');
assert.equal(cities.findByCityId('566').name, '西宁');
assert.equal(cities.nearestNode(36.6171, 101.7782).node.cityId, '566');
assert.equal(cities.coverageSummary().total, 21, '四川 21 个市州统计不应改变');

/* Android 原生：城市表、省份、城市定位按名字兜底 */
assert.ok(/\{"566", "西宁", "西宁"\}/.test(cl), 'ChelaileClient CITY_TABLE 缺少西宁');
assert.ok(/"566"\.equals\(cityId\)\) return "青海"/.test(cl), 'ChelaileClient provinceOf 缺少西宁');
assert.ok(!/"mg-xining"/.test(mg), '西宁不应用掌上公交节点');

/* 前端首字母、省份分组、文案 */
assert.ok(/西宁:'X'/.test(html), '前端 CITY_INITIAL 缺少西宁');
assert.ok(/"青海": 5/.test(html), '前端省份排序缺少西宁');
assert.ok(/id === "566" \|\| \/西宁\//.test(html), '前端 provinceOf 缺少西宁兜底识别');
assert.ok(/本\ App\ 用于查询全国城市公交班次与预计到达信息（车来了\ \+\ 掌上公交双源）/.test(html), '许可协议文案未改为全国口径');
assert.ok(/覆盖全国：车来了城市\ \+\ 掌上公交补充城市/.test(html), '设置文案未改为全国口径');
assert.ok(/西宁（566）/.test(readme), 'README 未说明西宁');

console.log('PASS 西宁公交：车来了 566、定位兜底、前端分组与文案均已接入');
