import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';import {JSDOM} from 'jsdom';
const html=fs.readFileSync(new URL('../app/assets/index.html',import.meta.url),'utf8');
function fn(name){const m=new RegExp('^  function '+name+'\\(','m').exec(html);assert.ok(m,name);return html.slice(m.index,html.indexOf('\n  }',m.index)+4)}
const src=html.slice(html.indexOf('  /* 站内换乘判定。'),html.indexOf('  function renderPlan('));
assert.ok(src.includes('sameStopBusTransfer'),'判定函数应在提取范围内');
const dom=new JSDOM('<main id="fixture"></main>');
const c={document:dom.window.document,routeStopKey:n=>String(n||'').trim().replace(/[（(][^）)]*[）)]$/,'').replace(/站$/,''),
  fmtDuration:()=>'1 小时',fmtWalk:m=>m+' 米',walkNavTarget:()=>null,openNavPickFor:()=>{},openDetail:()=>{}};
vm.createContext(c);vm.runInContext(src+'\n'+fn('renderPlan'),c);
// 截图真实结构：P36路→P106路 紧邻同站，无步行段 = 同站换乘
const real={duration:4900,transferCount:2,walkingDistance:583,segments:[
 {mode:'walk',walkDistance:360},
 {mode:'bus',name:'P36路',lineId:'a',from:'永泉村村委会站',to:'郫花路花样广场站',viaNum:18},
 {mode:'bus',name:'社区巴士P106路',lineId:'b',from:'郫花路花样广场',to:'快铁郫都站',viaNum:9},
 {mode:'walk',walkDistance:222}]};
const card=c.renderPlan(real,0,{name:'万达广场'},{});c.document.querySelector('#fixture').appendChild(card);
const rows=[...card.querySelectorAll('.segtransfer-row')];
assert.equal(rows.length,1,'应只有一处同站换乘，实际 '+rows.length);
assert.match(rows[0].textContent,/同站换乘/);
assert.ok(!/站内换乘/.test(rows[0].textContent),'公交不应显示「站内换乘」');
assert.match(rows[0].textContent,/不用过马路/);
assert.ok(rows[0].classList.contains('samespot'),'应有公交配色类');
// 中间夹步行段（可能要过马路）→ 不标
const withWalk={segments:[{mode:'bus',from:'A',to:'B'},{mode:'walk',walkDistance:120},{mode:'bus',from:'B',to:'C'}]};
assert.equal(c.renderPlan(withWalk,0,{name:'x'},{}).querySelectorAll('.segtransfer-row').length,0);
// 站名不同 → 不标
const diff={segments:[{mode:'bus',from:'A',to:'B'},{mode:'bus',from:'C',to:'D'}]};
assert.equal(c.renderPlan(diff,0,{name:'x'},{}).querySelectorAll('.segtransfer-row').length,0);
// 带「站」后缀仍算同站
const suffix={segments:[{mode:'bus',from:'A',to:'郫花路花样广场站'},{mode:'bus',from:'郫花路花样广场',to:'C'}]};
assert.equal(c.renderPlan(suffix,0,{name:'x'},{}).querySelectorAll('.segtransfer-row').length,1);
// 公交→地铁 / 地铁→公交 不标
const mixed={segments:[{mode:'bus',from:'A',to:'B'},{mode:'metro',from:'B',to:'C'}]};
assert.equal(c.renderPlan(mixed,0,{name:'x'},{}).querySelectorAll('.segtransfer-row').length,0);
// 地铁站内换乘不受影响
const metro={segments:[{mode:'metro',from:'A',to:'B'},{mode:'walk',walkDistance:336},{mode:'metro',from:'B',to:'C'}]};
const mc=c.renderPlan(metro,0,{name:'x'},{});const mr=mc.querySelectorAll('.segtransfer-row');
assert.equal(mr.length,1);assert.match(mr[0].textContent,/站内换乘/);assert.match(mr[0].textContent,/336 米/);
assert.ok(!mr[0].classList.contains('samespot'));
console.log('PASS 公交紧邻同站=同站换乘（不用过马路）；夹步行段/站名不同/公交地铁混合不标；地铁站内换乘不受影响');
dom.window.close();
