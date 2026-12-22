import fs from 'node:fs';import assert from 'node:assert/strict';
const cities=await import('../lib/cities.mjs');
const html=fs.readFileSync(new URL('../app/assets/index.html',import.meta.url),'utf8');
const readme=fs.readFileSync(new URL('../README.md',import.meta.url),'utf8');

/* ① 数据层：21 个市州都不能再判为「无实时」 */
assert.equal(cities.UNCOVERED_CITIES.length,0,'不应再有「无实时」市州');
const sum=cities.coverageSummary();
assert.equal(sum.total,21,'四川 21 个市州');
assert.equal(sum.none.length,0,'没有一个市州是「完全无数据」');
for(const name of ['德阳','广元','广安','甘孜','阿坝','凉山']){
  const pref=cities.SICHUAN_PREFECTURES.find(p=>p.name===name);
  assert.ok(pref,'缺市州 '+name);
  assert.ok(pref.primary||pref.covered,`${name} 必须有可用节点`);
}
/* 掌上公交 5 城 + 西昌已进节点表 */
const ids=cities.CITY_NODES.map(n=>n.cityId);
for(const id of ['mg-deyang','mg-guangyuan','mg-guangan','mg-ganzi','mg-aba','xc-xichang']){
  assert.ok(ids.includes(id),'节点表缺 '+id);
}

/* ② App 文案：不再说「标灰的城市暂无实时公交」 */
assert.ok(!/标灰的城市暂无实时公交/.test(html),'城市选择器底部说明要更新');
assert.ok(!/class="cityfoot"/.test(html),'城市选择器底部说明应取消');
assert.ok(/实时到站（掌上公交）/.test(html),'掌上公交节点要有自己的副标题');

/* ③ README 同步 */
assert.ok(/21 个市州，全部可查实时到站/.test(readme),'README 要写全省实时');
assert.ok(!/阿坝暂无实时数据/.test(readme),'README 不能再写阿坝无实时');
assert.ok(!/广元 \/ 阿坝暂无/.test(readme),'README 不能再写广元无实时');

console.log('PASS 21 市州全部有实时：数据层无「未覆盖」、App 与 README 文案同步');
