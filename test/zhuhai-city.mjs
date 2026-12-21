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
const near = cities.nearestNode(22.271, 113.5767);
assert.equal(near && near.node.cityId, '242', '珠海坐标应定位到珠海节点');
assert.equal(cities.coverageSummary().total, 21, '四川 21 个市州的统计不应被珠海改变');

/* Android 原生城市表 */
assert.ok(/\{"242", "珠海", "珠海"\}/.test(java), 'Java CITY_TABLE 缺少珠海节点');
/* 前端首字母与文案 */
assert.ok(/珠海:'Z'/.test(html), '前端 CITY_INITIAL 缺少珠海');
assert.ok(/四川 21 个市州都能查实时到站，另支持珠海/.test(html), '城市选择器文案未说明珠海');
assert.ok(/覆盖四川全省及珠海/.test(html), '设置文案未说明覆盖珠海');
assert.ok(/另支持广东珠海/.test(readme), 'README 未说明珠海支持');

console.log('PASS 珠海公交：Java 城市表、城市注册表、定位/别名、前端首字母与文案均已接入');
