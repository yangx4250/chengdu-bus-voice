import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';
const html=fs.readFileSync(new URL('../app/assets/index.html',import.meta.url),'utf8');
const java=fs.readFileSync(new URL('../app/src/com/chengdu/bus/MyGolbsClient.java',import.meta.url),'utf8');

assert.ok(java.includes('item.put("moveTo", curOrder + 1)'),'单站到站带 moveTo');
assert.ok(java.includes('meta.put("moveTo"'),'矩阵车辆带 moveTo');
assert.ok(html.includes('bus.moveTo || bus.order'),'前端车标优先 moveTo');
assert.ok(html.includes('function stationArrivedNow'),'车标与时间列共用同一套到站判据');

/* 抽取 sliceAtOrder + stationArrivedNow + busChipPlacement 整段跑真实代码 */
const m=/^  function sliceAtOrder\(/m.exec(html);
const end=html.indexOf('  /* 换线路时清状态 */',m.index);
const src=html.slice(m.index,end);

/* 掌上公交矩阵车辆没有 lat/lng → busDistToOrder 恒为 null（这正是线上出问题的形状） */
const c={
  busStopState:{},stationEverArrived:{},ARRIVE_ON_STATION_M:50,
  busDistToOrder:()=>null,
  arrivedHoldKey:(bus,o)=>String((bus&&(bus.busId||bus.plate))||'?')+'@'+Number(o),
  hasEverArrived:(bus,o)=>Boolean(c.stationEverArrived[c.arrivedHoldKey(bus,o)]),
  isReallyArrived:(b)=>{const d=Number(b&&b.distanceMeters);return Number.isFinite(d)&&d>=0&&d<=50;},
  Number,Math,Boolean,isFinite
};
vm.createContext(c);vm.runInContext(src,c);
const norm=o=>JSON.parse(JSON.stringify(o));
const place=bus=>c.busChipPlacement(bus);

/* ① 掌上公交：车在 11 站、开往 12 站、离 12 站 450 米 → 画在 11~12 之间 */
let p=place({order:11,moveTo:12,times:[{order:12,distanceMeters:450}]});
assert.equal(p.atOrder,null);assert.deepEqual(norm(p.between),{from:11,to:12},'在途应画在两站之间');

/* ② 时间列说「已到站」（到 12 站 30 米）→ 🚌 必须贴到 12 站，不能停在路上 */
p=place({order:11,moveTo:12,times:[{order:12,distanceMeters:30}]});
assert.equal(p.atOrder,12,'已到站必须贴站');assert.equal(p.between,null);

/* ③ 车还停在当前站（11 站距离 0）、下一站还远 → 贴 11 站，不许提前画到 12 */
p=place({order:11,moveTo:12,times:[{order:11,distanceMeters:0},{order:12,distanceMeters:900}]});
assert.equal(p.atOrder,11,'停在当前站应贴当前站');assert.equal(p.between,null);

/* ④ 旧数据源（车来了，无 moveTo）行为不变：order 就是正开往的站 */
p=place({order:7,times:[{order:7,distanceMeters:900}]});
assert.deepEqual(norm(p.between),{from:6,to:7},'旧来源在途行为不变');
p=place({order:7,times:[{order:7,distanceMeters:20}]});
assert.equal(p.atOrder,7,'旧来源到站贴站');

console.log('PASS 车标与时间列同一判据：在途画两站之间、已到站贴站、停靠当前站不提前，旧来源行为不变');
