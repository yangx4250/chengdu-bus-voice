import fs from 'node:fs';import assert from 'node:assert/strict';import vm from 'node:vm';
const html=fs.readFileSync(new URL('../app/assets/index.html',import.meta.url),'utf8');
function fn(name){const m=new RegExp('^  (?:async )?function '+name+'\\(','m').exec(html);assert.ok(m,'missing '+name);return html.slice(m.index,html.indexOf('\n  }',m.index)+4)}
const RealDate=globalThis.Date;
function fakeDate(h,m){class FakeDate extends RealDate{constructor(...a){super(...(a.length?a:[2026,0,1,h,m,0]));}static now(){return new RealDate(2026,0,1,h,m,0).getTime();}}return FakeDate;}
const ctx={
  pastLastTime:(f,l)=>true,
  beforeFirstWindow:()=>false,
  firstDepartureText:f=>'预计 '+f+' 首班发车',
  noServiceText:(f,l)=>'不在运营时段（首班 '+f+' · 末班 '+l+'）',
  preStartText:p=>p?'预计 '+p+' 发车':'',
  minutesOf:t=>{const m=/^(\d+):(\d+)$/.exec(String(t||''));return m?Number(m[1])*60+Number(m[2]):null;},
  state:{lineView:null},
  view:{data:null,departure:''},
  Date:fakeDate(20,17)
};
vm.createContext(ctx);vm.runInContext(fn('predictionStillPending')+'\n'+fn('elderEtaText'),ctx);
let r=ctx.elderEtaText({stationsAway:4,etaSeconds:null,firstTime:'06:30',lastTime:'19:30'});
assert.equal(r.text,'还有 4 站','有车但缺 ETA 时不能用收班文案盖掉');
assert.equal(r.cls,'none','应触发 fillElderDeparture 补拉精确时间');
r=ctx.elderEtaText({stationsAway:null,etaSeconds:null,firstTime:'06:30',lastTime:'19:30'});
assert.match(r.text,/不在运营时段/,'确实没车且过末班才显示收班');
r=ctx.elderEtaText({stationsAway:4,etaSeconds:390,firstTime:'06:30',lastTime:'19:30'});
assert.match(r.text,/大约 7 分钟，还有 4 站/,'有 ETA 时末班后仍显示到站时间');
r=ctx.elderEtaText({stationsAway:null,etaSeconds:null,preStartTime:'20:25~20:35',firstTime:'06:30',lastTime:'19:30'});
assert.match(r.text,/预计 20:25~20:35 发车/,'未来待发车预测优先于收班文案');
r=ctx.elderEtaText({stationsAway:null,etaSeconds:null,preStartTime:'12:17',firstTime:'07:43',lastTime:'19:13'});
assert.match(r.text,/不在运营时段/,'过期预测（12:17）不能盖掉收班文案');
r=ctx.elderEtaText({stationsAway:null,etaSeconds:null,preArrivalTime:'19:40~19:50',firstTime:'06:30',lastTime:'19:30'});
assert.match(r.text,/不在运营时段/,'已过去的发车预测不能继续显示时间');
assert.equal(ctx.predictionStillPending('12:17'),false,'20:17 时 12:17 预测应判过期');
assert.equal(ctx.predictionStillPending('20:25~20:35'),true,'未来预测应有效');

/* 末班在途：刚过末班 1 分钟不标（末班车可能还没发车）；有下一班未来发车预测也不标 */
let isCtx={minutesOf:ctx.minutesOf,state:{lineView:null},view:{data:null,departure:''}};
function setNow(h,m){isCtx.Date=fakeDate(h,m);}
vm.createContext(isCtx);vm.runInContext(fn('predictionStillPending')+'\n'+fn('isLastBusInTransit'),isCtx);
setNow(19,31);
assert.equal(isCtx.isLastBusInTransit({firstTime:'06:30',lastTime:'19:30',buses:[{order:13}]}),false,'刚过末班 1 分钟不应标末班在途');
setNow(19,45);
assert.equal(isCtx.isLastBusInTransit({firstTime:'06:30',lastTime:'19:30',buses:[{order:13}]}),true,'末班后足够久且有车应标末班在途');
isCtx.state.lineView={firstTime:'06:30',lastTime:'19:30',buses:[{order:13}]};
isCtx.view.data={line:{departLeft:isCtx.Date.now()+600000,preArrivalTime:""}};
assert.equal(isCtx.isLastBusInTransit(),false,'还有下一班发车预测时不能标末班在途');
isCtx.view.data={line:{preArrivalTime:'20:00~20:10'}};
assert.equal(isCtx.isLastBusInTransit(),false,'有未来 preArrivalTime 待发车时不能标末班在途');
setNow(20,17);
isCtx.view.data={line:{preArrivalTime:'12:17'}};
assert.equal(isCtx.isLastBusInTransit(),true,'过期 preArrivalTime 不应阻止末班在途判定');
isCtx.view.data=null;isCtx.state.lineView=null;
setNow(0,33);
assert.equal(isCtx.isLastBusInTransit({firstTime:'21:00',lastTime:'04:30',buses:[{order:5}]}),false,'跨夜运营时段不标末班');
setNow(4,45);
assert.equal(isCtx.isLastBusInTransit({firstTime:'21:00',lastTime:'04:30',buses:[{order:5}]}),true,'跨夜末班后足够久应标末班');
console.log('PASS 老人首页有车不误判收班；过期预测不挡收班；末班在途有宽限期且未来待发车不误标');
