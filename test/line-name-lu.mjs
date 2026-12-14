import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';
const html=fs.readFileSync(new URL('../app/assets/index.html',import.meta.url),'utf8');
/* 抽取真实 luName 跑一遍 */
const m=/^  function luName\(name\) \{/m.exec(html);assert.ok(m,'luName 必须存在');
const end=html.indexOf('  /* 播报用的线路名',m.index);
const src=html.slice(m.index,end);
const c={String,window:{}};vm.createContext(c);vm.runInContext(src,c);
const lu=c.luName;
const cases=[['15路','15路'],['16路','16路'],['2路','2路'],['彩灯会专线','彩灯会专线'],
 ['地铁1号线','地铁1号线'],['K1','K1路'],['T36','T36路'],['P29','P29路'],
 ['夜班1','夜班1路'],['',''],[null,''],[undefined,''],[151,'151路'],['  15路  ','15路']];
for(const [i,o] of cases) assert.equal(lu(i),o,`luName(${JSON.stringify(i)}) 应为 ${JSON.stringify(o)}`);
/* 页面里不允许再有任何直接拼「路」的写法（漏一个就会重新出现「15路路」） */
assert.ok(!/lineName \+ "路"|name \+ "路"|\.name\) \+ "路"/.test(html),'不得再有直接拼「路」的地方');
assert.ok(!/\+ "路 · "/.test(html),'标题也不得直接拼「路」');
console.log('PASS 线路名只带一个「路」：15路 不再变成 15路路，专线/号线不重复，K1→K1路');
