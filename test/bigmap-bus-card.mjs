import fs from 'node:fs';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
const html=fs.readFileSync(new URL('../app/assets/index.html',import.meta.url),'utf8');
const java=fs.readFileSync(new URL('../app/src/com/chengdu/bus/DetailMap.java',import.meta.url),'utf8');
const mainJava=fs.readFileSync(new URL('../app/src/com/chengdu/bus/MainActivity.java',import.meta.url),'utf8');

/* 结构：大地图页底部有车辆信息卡，占屏高三分之一 */
const pageHtml=(html.match(/id="dmapPage"[\s\S]*?<\/section>\s*<\/div>/)||[''])[0];
assert.ok(/id="dmapBigWrap"[\s\S]{0,200}<section id="dmapBusCard"/.test(html),'大地图页底部要有车辆信息卡');
for(const id of ['dmapBusPlate','dmapBusBadge','dmapBusStatus','dmapBusMeta']) {
  assert.ok(new RegExp('id="'+id+'"').test(html),'车辆信息卡缺少 '+id);
}
assert.ok(/\.dmap-bus-card \{[^}]*flex: 0 0 33\.333vh;[^}]*flex-basis: 33\.333dvh;[^}]*height: 33\.333vh;[^}]*height: 33\.333dvh;/.test(html),'车辆信息卡要占屏高三分之一');
assert.ok(/\.dmap-bus-card\.hidden \{ display: none !important; \}/.test(html),'没有车辆时信息卡要隐藏');
assert.ok(/function lineMapSelectNearestBus\(force\)/.test(html) && /geoDistanceMeters\(Number\(fx\.lat\), Number\(fx\.lng\), lat, lng\)/.test(html),'要按定位距离找最近车辆');
assert.ok(/lineMapSelectNearestBus\(true\);\s*renderDmapBusCard\(\);\s*renderLineMap\(\);/.test(html),'进入大地图要先自动选最近车辆再渲染地图和信息卡');
assert.ok(/if \(detailMapBigOpen\) renderDmapBusCard\(\);/.test(html),'大地图自动刷新地图时要同步刷新车辆信息卡');
assert.ok(/var busCard = \$\("dmapBusCard"\);\s*if \(busCard\) busCard\.classList\.add\("hidden"\);/.test(html),'关闭大地图要隐藏车辆信息卡');
assert.ok(/\.dmap-bus\.bigmap \{ pointer-events: auto; cursor: pointer; \}/.test(html),'大地图车辆标记要可点击选择');
assert.ok(/d\.setAttribute\("data-bus-id", String\(bp\.busId \|\| bp\.plate \|\| ""\)\);/.test(html),'兜底地图车辆标记要带车辆 ID');
assert.ok(/marksBox\.addEventListener\("click"[\s\S]{0,600}lineMapSelectBusById\(bid\)/.test(html),'点击大地图车辆标记要切换选中车辆');
assert.ok(/function lineMapSelectBusById\(busId\)/.test(html) && /window\.cdBusDetailMapBusSelected = function \(busId\)/.test(html),'原生地图点选车辆要回调前端切换');
assert.ok(/stroke="#9aa7b5"/.test(html) && /stroke="#18a058"/.test(html),'页面内兜底地图要把选中车已驶过线路画灰、未驶过保持绿色');
assert.ok(/setOnMarkerClickListener/.test(java) && /notifyDetailMapBusSelected/.test(java) && /bus:" \+ busId/.test(java),'原生地图要监听车辆标记点击并回调车辆 ID');
assert.ok(/0xFF9AA7B5/.test(java) && /0xFF18A058/.test(java) && /nearestPointIndex/.test(java),'原生地图已驶过线路要画灰');
assert.ok(/notifyDetailMapBusSelected/.test(mainJava) && /cdBusDetailMapBusSelected/.test(mainJava),'MainActivity 要新增车辆选择回调');

/* 行为：过站的车辆如果离我最近也要被选中，信息卡显示它 */
const start=html.indexOf('  function lineMapBusKey(b) {');
const end=html.indexOf('  function openDetailMapPage(focusMode) {', start);
assert.ok(start>=0 && end>start);
const dom=new JSDOM('<section id="dmapBusCard" class="hidden"><span id="dmapBusPlate"></span><span id="dmapBusBadge"></span><div id="dmapBusStatus"></div><div id="dmapBusMeta"></div></section>',{runScripts:'outside-only'});
try {
  const w=dom.window;
  w.$=id=>w.document.getElementById(id);
  w.detailMapBigOpen=true;
  w.state={ fix:{lat:30.0,lng:104.0}, station:{order:2,name:'本站'}, lineView:{stations:[{order:1,name:'起点',lat:30.01,lng:104.01},{order:2,name:'本站',lat:30.02,lng:104.02},{order:3,name:'终点',lat:30.03,lng:104.03}]} };
  w.view={ buses:[
    { busId:'A', plate:'川A11111', order:1, lat:30.01, lng:104.01, stationsToEnd:5, times:[] },
    { busId:'B', plate:'川A22222', order:3, lat:30.001, lng:104.001, stationsToEnd:2, times:[] }
  ], fromFavorite:false, fromOrder:2, index:0, selectedBusId:'A', highlightBusId:'A' };
  w.geoDistanceMeters=(lat1,lng1,lat2,lng2)=>{ const dx=(lat2-lat1)*111000, dy=(lng2-lng1)*96000; return Math.sqrt(dx*dx+dy*dy); };
  w.busAwayFromSelected=bus=>{ const f=Number(w.view.fromOrder), o=Number(bus.order); return {passed:o>f, away:f-o}; };
  w.busSliceAt=()=>null;
  w.fmtEta=()=> '3分';
  w.renderBusChips=()=>{}; w.renderLineStations=()=>{};
  w.eval(html.slice(start,end));
  const hit=w.lineMapSelectNearestBus(true);
  assert.equal(hit.busId,'B','即使已过站，离我最近的 B 车也要被选中');
  assert.equal(w.view.highlightBusId,'B','选中车辆要高亮到地图上');
  w.renderDmapBusCard();
  const card=w.document.getElementById('dmapBusCard');
  assert.equal(card.classList.contains('hidden'),false,'有车辆时信息卡要显示');
  assert.equal(w.document.getElementById('dmapBusPlate').textContent,'川A22222','信息卡要显示选中车牌');
  assert.ok(/已过本站/.test(w.document.getElementById('dmapBusStatus').textContent),'信息卡要显示过站状态');
  assert.ok(/距终点 2 站/.test(w.document.getElementById('dmapBusStatus').textContent),'信息卡要显示距终点站数');
  w.renderLineMap=()=>{};
  assert.equal(w.lineMapSelectBusById('A'),true,'大地图点选另一辆车要切换选中');
  assert.equal(w.view.highlightBusId,'A','选中车辆要高亮');
  assert.equal(w.document.getElementById('dmapBusPlate').textContent,'川A11111','信息卡要跟着切换');
  w.detailMapBigOpen=false;
  w.renderDmapBusCard();
  assert.equal(card.classList.contains('hidden'),true,'退出大地图后信息卡要隐藏');
  console.log('PASS 大地图车辆卡：进入自动选离我最近的车辆（含过站），底部卡片占屏 1/3');
} finally { dom.window.close(); }
