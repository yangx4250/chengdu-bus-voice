import fs from 'node:fs';import assert from 'node:assert/strict';import vm from 'node:vm';
const html=fs.readFileSync(new URL('../app/assets/index.html',import.meta.url),'utf8');
const java=fs.readFileSync(new URL('../app/src/com/chengdu/bus/WatchService.java',import.meta.url),'utf8');
const bridge=fs.readFileSync(new URL('../app/src/com/chengdu/bus/BusBridge.java',import.meta.url),'utf8');
function fn(name){const m=new RegExp('^  (?:async )?function '+name+'\\(','m').exec(html);assert.ok(m,'missing '+name);return html.slice(m.index,html.indexOf('\n  }',m.index)+4)}

/* 行为模拟：盯的是 busId=B，即使列表第一辆是 A，也不能改盯 A */
const calls=[];
const c={bridge:{watchStatus:()=>JSON.stringify({running:true})},
  watch:{on:true,target:{lineId:'716',lineName:'716路',stationId:'stop',stationName:'目标站',order:8,busId:'B',busPlate:'川A·B'},liveText:''},
  watchMarks:{busId:'',ten:false,five:false,two:false,one:false,arrived:false,depart:false},
  document:{hidden:false},view:{open:false},WATCH_ARRIVE_M:100,
  rpc:async()=>[{busId:'A',stationsAway:1,etaSeconds:60,distanceMeters:200},{busId:'B',stationsAway:5,etaSeconds:900,distanceMeters:4000}],
  describe:b=>b?('车'+b.busId):'',lineSpeech:x=>x,stationLabel:x=>x,awayWords:x=>String(x),etaWords:x=>x+'秒',
  isReallyArrived:()=>false,geoDistanceMeters:()=>4000,updateWatchUI(){},setStatus(){},clockTime:()=>'12:00',setTimeout(){},
  watchSpeak:(t)=>calls.push(t),speak:(t)=>calls.push(t),checkDeparture:async()=>null,watchArrivedCleanup(){}};
vm.createContext(c);vm.runInContext(fn('syncWatchMarksFromNative')+'\n'+fn('watchTick'),c);
await c.watchTick();
assert.equal(c.watch.liveText,'车B','watchTick 必须选用户指定的 busId，而不是列表第一辆');
assert.equal(calls.length,0,'B 还有 5 站，不应拿 A 的一站触发播报');

/* B 不在列表里：保持盯 B，不偷换成 A */
c.rpc=async()=>[{busId:'A',stationsAway:1,etaSeconds:60,distanceMeters:200}];
await c.watchTick();
assert.equal(c.watch.liveText,'上车提醒车辆暂无位置','未确认已过站时不能自动换盯最近车');
assert.equal(calls.length,0,'指定车辆消失时不应播报别的车');

/* 指定车已过本站且暂无在途车辆：退回普通上车提醒继续等下一辆（不是失效） */
c.watch.target.busId='B'; c.watch.target.busPlate='川A·B'; c.view.buses=[{busId:'B',order:10}]; c.rpc=async()=>[];
await c.watchTick();
assert.equal(c.watch.on,true,'没车时上车提醒应继续保持');
assert.equal(c.watch.target.busId,'','已过站的车应解除指定车辆');
assert.equal(c.watch.liveText,'暂无车辆','没车时应提示暂无车辆并等待');
/* 下一辆出现后照常提醒 */
c.rpc=async()=>[{busId:'C',stationsAway:1,etaSeconds:60,distanceMeters:200}];
await c.watchTick();
assert.ok(calls.length>=1,'下一辆出现后上车提醒应恢复生效');

/* 源码断言：入口带 busId、点车换盯、payload 传 busId */
assert.ok(/var wb = watchBusFromView\(\);[\s\S]{0,500}?busId: wb \? String\(wb\.busId \|\| wb\.plate \|\| ""\) : ""/.test(html),
  '详情页上车提醒必须绑定当前选中的车辆');
assert.ok(/if \(typeof switchWatchBus === "function"\) switchWatchBus\(hitBus\)/.test(html),
  '上车提醒中点击其他车辆芯片应切换上车提醒车辆');
assert.ok(/function switchWatchBus\(bus\)[\s\S]{0,900}?startBackgroundWatch\(\)/.test(html),
  '切换上车提醒车辆后应重启后台服务绑定新车');
assert.ok(/busId: target\.busId \|\| ""/.test(html),'watchPayload 缺少 busId');
assert.ok(/watch\.target\.busId/.test(html) && /vbadge watchbadge/.test(html),'车辆芯片缺少盯车徽标');
assert.ok(/function busIsWatched\(bus\)[\s\S]{0,700}?if \(away && away\.passed\) return false;/.test(html),
  '已过本站的车辆芯片不应显示盯徽标');

/* Java 侧：Intent/SharedPreferences/服务启动都要带上 busId */
assert.ok(/intent\.getStringExtra\("busId"\)/.test(java),'WatchService 未读取 busId');
assert.ok(/currentBusId = targetBusId/.test(java),'WatchService 启动时未按指定车辆追踪');
assert.ok(/putString\("busId", targetBusId/.test(java) && /getString\("busId", ""\)/.test(java),
  'WatchService 重启后未持久化指定车辆');
assert.ok(/intent\.putExtra\("busId", args\.optString\("busId", ""\)\)/.test(bridge),'BusBridge 未透传 busId');
assert.ok(/targetBusId = "";[\s\S]{0,900}?updateNotification\("当前没有在途车辆"\)/.test(java),
  'WatchService 指定车从未出现时应退回普通上车提醒等下一辆');
console.log('PASS 上车提醒换车：默认选当前车辆、点车切换上车提醒、后台按 busId 追踪');
