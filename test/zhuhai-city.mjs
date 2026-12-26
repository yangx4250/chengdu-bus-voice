import fs from 'node:fs';
import assert from 'node:assert/strict';
const cities = await import('../lib/cities.mjs');
const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
const java = fs.readFileSync(new URL('../app/src/com/chengdu/bus/ChelaileClient.java', import.meta.url), 'utf8');
const readme = fs.readFileSync(new URL('../README.md', import.meta.url), 'utf8');

/* 数据层：珠海节点可被识别、搜索、定位 */
const node = cities.findByName('珠海');
assert.ok(node, '城市注册表缺少珠海');
assert.equal(node.cityId, '242', '珠海应使用车来了 cityId 242');
assert.equal(cities.findByCityId('242').name, '珠海');
assert.equal(cities.findByCityId('242').province, '广东', '珠海节点应标注省份');
const near = cities.nearestNode(22.271, 113.5767);
assert.equal(near && near.node.cityId, '242', '珠海坐标应定位到珠海节点');
assert.equal(cities.coverageSummary().total, 21, '四川 21 个市州的统计不应被珠海改变');

/* Android 原生城市表 */
assert.ok(/\{"242", "珠海", "珠海"\}/.test(java), 'Java CITY_TABLE 缺少珠海节点');
assert.ok(/private static String provinceOf\(String cityId\)/.test(java) && /"242"\.equals\(cityId\)\) return "广东"/.test(java), 'Java 城市表缺少 province 字段');
/* 前端首字母与文案 */
assert.ok(/珠海:'Z'/.test(html), '前端 CITY_INITIAL 缺少珠海');
assert.ok(!/class="cityfoot"/.test(html), '城市选择器底部说明应取消');
assert.ok(/本\ App\ 用于查询全国城市公交班次与预计到达信息（车来了\ \+\ 掌上公交双源）/.test(html), '许可协议文案未改为全国口径');
assert.ok(/覆盖全国：车来了城市\ \+\ 掌上公交补充城市/.test(html), '设置文案未改为全国口径');
assert.ok(/搜索城市中文名或拼音/.test(html), '城市搜索框应支持中文/拼音搜索');
assert.ok(!/如 绵阳 \/ 都江堰/.test(html), '城市搜索框不应再有如绵阳示例');
assert.ok(/function provinceOf\(item\)/.test(html) && /function provinceLabel\(p\)/.test(html), '缺少按省份分组辅助函数');
assert.ok(/id="cpProv"/.test(html) && /id="cpCities"/.test(html), '城市切换面板缺省份/城市两栏');
assert.ok(/byProv\[p\]\.length/.test(html), '省份行没有城市数量');
assert.ok(/html\[data-mode="dark"\] \.pickgroup\.province-group/.test(html), '省份行缺少深色背景');
assert.ok(/另支持广东珠海/.test(readme), 'README 未说明珠海支持');

console.log('PASS 珠海公交：Java 城市表、城市注册表、定位/别名、前端首字母与文案均已接入');
