import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';import {JSDOM} from 'jsdom';
const html=fs.readFileSync(new URL('../app/assets/index.html',import.meta.url),'utf8');
function fn(name){const m=new RegExp('^  function '+name+'\\(','m').exec(html);assert.ok(m,name);return html.slice(m.index,html.indexOf('\n  }',m.index)+4)}
const src=html.slice(html.indexOf('  /* 站内换乘判定。'),html.indexOf('  function renderPlan('));
const dom=new JSDOM('<main id="fixture"></main>');
const c={document:dom.window.document,routeStopKey:n=>String(n||'').trim().replace(/[（(][^）)]*[）)]$/,'').replace(/站$/,''),
  fmtDuration:()=>'1 小时',fmtWalk:m=>m+' 米',walkNavTarget:()=>null,openNavPickFor:()=>{},openDetail:()=>{}};
vm.createContext(c);vm.runInContext(src+'\n'+fn('renderPlan'),c);
// 截图真实结构：西北桥步行2米、高升桥步行336米，都是站内换乘
const real={duration:8400,transferCount:4,walkingDistance:1700,segments:[
 {mode:'walk',walkDistance:365},
 {mode:'bus',name:'P36路',lineId:'x',from:'永泉村村委会站',to:'望丛祠'},
 {mode:'walk',walkDistance:541},
 {mode:'metro',name:'地铁6号线',from:'望丛祠',to:'西北桥'},
 {mode:'walk',walkDistance:2},
 {mode:'metro',name:'地铁5号线',from:'西北桥',to:'高升桥'},
 {mode:'walk',walkDistance:336},
 {mode:'metro',name:'地铁10号线',from:'高升桥',to:'武侯祠'},
 {mode:'walk',walkDistance:498}]};
const card=c.renderPlan(real,0,{name:'成都武侯祠博物馆'},{});c.document.querySelector('#fixture').appendChild(card);
const rows=[...card.querySelectorAll('.segtransfer-row')];
assert.equal(rows.length,2,'西北桥与高升桥都应是站内换乘，实际 '+rows.length);
assert.match(rows[0].textContent,/西北桥/);assert.match(rows[0].textContent,/2 米/);
assert.match(rows[1].textContent,/高升桥/);assert.match(rows[1].textContent,/336 米/);
assert.match(rows[1].textContent,/不用出站/);
// 末端 498 米不是换乘，仍是普通步行行
// 末端 498 米不是换乘：最后一条步行行仍是普通步行（含「步行」标签）
const walkRows=[...card.querySelectorAll('.segreq')].filter(r=>/步行/.test(r.textContent));
assert.ok(walkRows.some(r=>/498 米/.test(r.textContent)),'498 米应是普通步行行');
assert.equal([...card.querySelectorAll('.segtransfer-row')].filter(r=>/498/.test(r.textContent)).length,0);
// 站名不同不算
const diff={segments:[{mode:'metro',from:'A',to:'B'},{mode:'walk',walkDistance:30},{mode:'metro',from:'C',to:'D'}]};
assert.equal(c.renderPlan(diff,0,{name:'x'},{}).querySelectorAll('.segtransfer-row').length,0);
// 带「站」后缀仍同一站
const suffix={segments:[{mode:'metro',from:'A',to:'西北桥'},{mode:'walk',walkDistance:50},{mode:'metro',from:'西北桥站',to:'C'}]};
const sc=c.renderPlan(suffix,0,{name:'x'},{});assert.equal(sc.querySelectorAll('.segtransfer-row').length,1);assert.match(sc.textContent,/50 米/);
// 紧邻地铁同站（无步行）也提示
const adj={segments:[{mode:'metro',from:'A',to:'B'},{mode:'metro',from:'B',to:'C'}]};
assert.equal(c.renderPlan(adj,0,{name:'x'},{}).querySelectorAll('.segtransfer-row').length,1);
console.log('PASS 西北桥2米、高升桥336米均标站内换乘并显示米数；末端498米不误标；站名不同排除；带站后缀与紧邻地铁正确');
dom.window.close();
