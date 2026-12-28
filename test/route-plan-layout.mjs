import fs from 'node:fs';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
const html=fs.readFileSync(new URL('../app/assets/index.html',import.meta.url),'utf8');
const start=html.indexOf('  /* 站内换乘判定。');
const end=html.indexOf('  /* ------------------------------------------------------------ 搜索实时候选',start);
assert.ok(start>=0&&end>start);
const dom=new JSDOM('<main id="fixture"></main>',{runScripts:'outside-only'});
try{
 const w=dom.window;let nav=0,detail=0;
 Object.assign(w,{routeStopKey:n=>String(n||'').trim().replace(/[（(][^）)]*[）)]$/,'').replace(/站$/,''),fmtDuration:()=> '1 小时 45 分',fmtWalk:m=>m+' 米',walkNavTarget:()=>({name:'上车站',lat:30.6,lng:104.1}),openWalkNavigation:()=>nav++,openDetail:()=>detail++,isPlanSaved:()=>false,togglePlanSaved:()=>{}});
 w.eval(html.slice(start,end));
 const plan={duration:6300,transferCount:4,walkingDistance:1500,segments:[
  {mode:'walk',walkDistance:514},
  {mode:'bus',name:'720路',lineId:'720',from:'郫都区客运中心站',to:'犀浦快铁站',viaNum:14},
  {mode:'metro',name:'地铁6号线',from:'望丛祠',to:'西北桥',viaNum:18},
 ]};
 const card=w.renderPlan(plan,0,{name:'目的地'},{});w.document.querySelector('#fixture').appendChild(card);
 assert.equal(card.querySelectorAll('.segmode').length,3);
 assert.equal(card.querySelectorAll('.bus').length,0,'交通类型标签不得使用站点卡片的bus类');
 assert.equal(card.querySelector('.segmode.mode-bus').textContent,'公交');
 assert.equal(card.querySelector('.segmode.metro').textContent,'地铁');
 assert.equal(card.querySelectorAll('.segtext').length,3);
 assert.equal(card.querySelector('.segcount').textContent,'14 站');
 card.querySelector('.segwalknav').click();card.querySelector('.segb').click();
 assert.equal(nav,1);assert.equal(detail,1);
 assert.ok(card.textContent.includes('郫都区客运中心站 → 犀浦快铁站'));
 console.log('路线结果回归通过：标签隔离大卡片样式、行程文本、站数、导航与线路点击正常');
}finally{dom.window.close();}
