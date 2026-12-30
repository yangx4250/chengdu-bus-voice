import fs from 'node:fs';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
const html=fs.readFileSync(new URL('../app/assets/index.html',import.meta.url),'utf8');
const java=fs.readFileSync(new URL('../app/src/com/chengdu/bus/DetailMap.java',import.meta.url),'utf8');
const mainJava=fs.readFileSync(new URL('../app/src/com/chengdu/bus/MainActivity.java',import.meta.url),'utf8');

/* 结构：大地图页底部有车辆信息卡，占屏高三分之一 */
assert.ok(/id="dmapBigWrap"[\s\S]{0,900}<section id="dmapBusCard"/.test(html),'大地图页底部要有车辆信息卡');
for(const id of ['dmapBusPlate','dmapBusBadge','dmapBusStatus','dmapBusMeta']) {
  assert.ok(new RegExp('id="'+id+'"').test(html),'车辆信息卡缺少 '+id);
}
assert.ok(/\.dmap-bus-card \{[^}]*position: absolute; left: 0; right: 0; bottom: 0;[^}]*min-height: 33\.333vh;[^}]*min-height: 33\.333dvh;[^}]*max-height: 48vh;[^}]*max-height: 48dvh;/.test(html),'车辆信息卡按内容抬高并浮在地图上，最小占屏三分之一、最大 48%');
assert.ok(/\.dmap-big-wrap \{ position: absolute; inset: 0;/.test(html) && /\.dmap-page \{ position: fixed; inset: 0; z-index: 58; display: block;/.test(html),'地图层要铺满全页');
assert.ok(/\.dmap-page-head \{ position: absolute; top: 0; left: 0; right: 0; z-index: 6;/.test(html),'标题栏浮在地图上层');
assert.ok(/if \(detailMapBigOpen && lineMapNativeAvailable\(\)\) \{[\s\S]{0,2000}touchLeft: r\.left, touchTop: touchTop/.test(html) && /quickLeft: qr \? qr\.left : 0/.test(html),'原生大地图铺满全屏，触控层避开标题栏/车辆信息卡/快捷按钮');
assert.ok(/html\.dmap-native \.dmap-page, html\.dmap-native \.dmap-big-wrap,[\s\S]{0,120}html\.dmap-native #dmap \{ background: transparent !important;/.test(html),'原生地图模式下大地图页透明露出矢量底图');
assert.ok(/\.dmap-bus-card\.hidden \{ display: none !important; \}/.test(html),'没有车辆时信息卡要隐藏');
assert.ok(/function lineMapSelectNearestBus\(force\)/.test(html) && /geoDistanceMeters\(Number\(fx\.lat\), Number\(fx\.lng\), lat, lng\)/.test(html),'要按定位距离找最近车辆');
assert.ok(/if \(lineMapBusPassedSelected\(b\)\) continue;/.test(html),'自动选车要跳过已过本站的车辆');
assert.ok(/if \(!bus\) \{[\s\S]{0,700}lineMapDepartureInfo\(\)/.test(html),'没有车辆时车辆卡要显示发班时间');
assert.ok(/bigMapSelManual = true;/.test(html) && /var selBusId = detailMapBigOpen \? bigMapSelBusId/.test(html),'手动选中的车辆不能被自动选车覆盖');
assert.ok(/lineMapSelectNearestBus\(true\);\s*renderDmapBusCard\(\);\s*renderLineMap\(\);/.test(html),'进入大地图要先自动选最近车辆再渲染地图和信息卡');
assert.ok(/if \(detailMapBigOpen\) renderDmapBusCard\(\);/.test(html),'大地图自动刷新地图时要同步刷新车辆信息卡');
assert.ok(/var busCard = \$\("dmapBusCard"\);\s*if \(busCard\) busCard\.classList\.add\("hidden"\);/.test(html),'关闭大地图要隐藏车辆信息卡');
assert.ok(/\.dmap-bus\.bigmap \{[^}]*pointer-events: auto; cursor: pointer;/.test(html),'大地图车辆标记要可点击选择');
assert.ok(/\.dmap-marks\.has-sel \.dmap-bus\.bigmap:not\(\.on\) \{ opacity: \.68; \}/.test(html),'选中车辆是实体，其他车辆半透明');
assert.ok(/\.dmap-bus\.bigmap:not\(\.on\)/.test(html),'其他车辆半透明样式只作用于大地图');
assert.ok(/d\.setAttribute\("data-bus-id", String\(bp\.busId \|\| bp\.plate \|\| ""\)\);/.test(html),'兜底地图车辆标记要带车辆 ID');
assert.ok(/marksBox\.addEventListener\("click"[\s\S]{0,600}lineMapSelectBusById\(bid\)/.test(html),'点击大地图车辆标记要切换选中车辆');
assert.ok(/function lineMapSelectBusById\(busId\)/.test(html) && /window\.cdBusDetailMapBusSelected = function \(busId\)/.test(html),'原生地图点选车辆要回调前端切换');
assert.ok(/stroke="#9aa7b5"/.test(html) && /stroke="#18a058"/.test(html),'页面内兜底地图要把选中车已驶过线路画灰、未驶过保持绿色');
assert.ok(/setOnMarkerClickListener/.test(java) && /notifyDetailMapBusSelected/.test(java) && /bus:" \+ busId/.test(java),'原生地图要监听车辆标记点击并回调车辆 ID');
assert.ok(/0xFF9AA7B5/.test(java) && /0xFF18A058/.test(java) && /nearestPointIndex/.test(java),'原生地图已驶过线路要画灰');
assert.ok(/notifyDetailMapBusSelected/.test(mainJava) && /cdBusDetailMapBusSelected/.test(mainJava),'MainActivity 要新增车辆选择回调');
assert.ok(/id="dmapBusStation"/.test(html) && /id="dmapBusAlight"/.test(html) && /id="dmapBusBoard"/.test(html) && /id="dmapBusAlightBtn"/.test(html),'车辆卡要按图改成候车站 + 选择下车站 + 上下车提醒');
assert.ok(/\.dmap-bus-card \{[^}]*border-radius: 0;/.test(html) && /\.dbc-actions \{[^}]*display: flex;/.test(html),'车辆卡顶部不要圆角，保留底部两个操作按钮');
assert.ok(/function lineMapUpdateCardButtons\(\)/.test(html) && /openElderStationPicker\("alight"\)/.test(html) && /watchStationByOrder\(st\.order\)/.test(html),'卡片按钮要能打开下车站选择、上下车提醒');
assert.ok(/id="dmapBusAlightTime"/.test(html) && /function lineMapDestinationTimeText\(order\)/.test(html),'选择下车站后卡片要显示下车站时间信息');
assert.ok(/id="dmapQuickVehicle"/.test(html) && /id="dmapQuickMe"/.test(html),'大地图要有定位选中车辆和回到我的位置两个快捷按钮');
assert.ok(/if \(bp\.plate && \(!isBigMap \|\| bp\.on\)\)/.test(html),'小地图要显示所有车辆号，大地图只显示选中车辆号');
assert.ok(/function lineMapFocusMyLocation\(\)/.test(html) && /lineMapFocusMyLocation\(\);/.test(html) && /lineMapLocateVehicle\(\);/.test(html),'快捷按钮要能聚焦选中车辆/我的位置');
assert.ok(/#dmapPage #dmapPageBack \{ opacity: \.7; \}/.test(html) && !/id="dmapPageLocate"/.test(html),'大地图返回按钮透明度 70%，取消车辆位置按钮');
assert.ok(/id="dmapQuickZoomOut"/.test(html) && /id="dmapQuickZoomIn"/.test(html) && /id="dmapQuickZoomIn"[\s\S]{0,300}id="dmapQuickVehicle"/.test(html),'在刷新按钮上面增加缩小/放大快捷按钮');
assert.ok(/\.dmap-quick \{[^}]*position: absolute; right: 12px; bottom: calc\(var\(--dmap-card-h, 0px\) \+ 14px\);/.test(html) && /--dmap-card-h/.test(html),'快捷按钮要浮在车辆卡上方右侧');
assert.ok(/var alightOn = Boolean\(alightRunning && sameLineDest\);/.test(html),'点下车提醒后按钮要变成已开启（按线路和目的地判断）');
assert.ok(/elder-station-here/.test(html) && /here\.textContent = "车在这";/.test(html) && !/\.elder-station-item\.approaching \{ color: #0a8f4c/.test(html),'换站列表不要给站名加绿色，改为显示「车在这」');
assert.ok(/\.elder-station-here \{[^}]*margin-left: auto;[^}]*border: 1px solid #18a058;[^}]*color: #0a8f4c;/.test(html) && /\.elder-station-item \{[^}]*display: flex;[^}]*align-items: center;/.test(html),'「车在这」放到行右侧，绿色字体加绿色圆角框');
assert.ok(/if \(!alightRunning\) \{[\s\S]{0,200}alightDest = null;[\s\S]{0,200}alightLine = null;/.test(html),'进入大地图时未运行的下车站要清空，不自动选');
assert.ok(/currentOrder = activeAlight \? Number\(activeAlight\.order\) : null;/.test(html),'下车站选择面板不要默认高亮当前站');
assert.ok(/function setAlightDestination\(order\)/.test(html) && /alightRunning = false;/.test(html),'选择下车站只设置目的地，不自动开启下车提醒');
assert.ok(/detailMapBigOpen[\s\S]{0,120}setAlightDestination\(st\.order\)[\s\S]{0,120}else startAlight\(st\.order\)/.test(html),'大地图选择下车站不自动 startAlight');
assert.ok(/classList\.contains\("elder-station-picker"\)\) return true;/.test(html) && /lineMapOverlayOpen\(\)[\s\S]{0,800}elder-station-picker/.test(html),'站点选择面板打开时要隐藏原生地图');
assert.ok(/elder-station-picker"\);\s*\/\* 立刻隐藏原生地图/.test(html) && /选择面板关闭后恢复原生大地图/.test(html),'站点选择开关要同步隐藏/恢复原生地图');
assert.ok(/dotIconPassed/.test(java) && /busIconLeftDim/.test(java) && /dimBitmap/.test(java) && /ptOrders/.test(java),'原生地图过站站点变灰、其他车辆半透明');
assert.ok(/id="dmapStNames"/.test(html) && /function lineMapRenderStationNames/.test(html),'大地图要给每个站点加站名层');
assert.ok(/stationLabelIcon/.test(java) && /stationLabelBitmap/.test(java) && /ptNames/.test(java),'原生大地图也要给每个站点画站名');
assert.ok(/stroke="#9aa7b5"/.test(html) && /selOrder !== null && isFinite\(selOrder\)/.test(html),'兜底地图已驶过站点也要变灰');

/* 行为：不再自动选已过站车辆；无车显示发班时间；手动选车后刷新不自动切回 */
const start=html.indexOf('  function lineMapBusKey(b) {');
const end=html.indexOf('  function openDetailMapPage(focusMode) {', start);
assert.ok(start>=0 && end>start);
const dom=new JSDOM('<section id="dmapBusCard" class="hidden"><span id="dmapBusPlate"></span><span id="dmapBusBadge"></span><div id="dmapBusStatus"></div><div id="dmapBusMeta"></div><div id="dmapBusStation"></div><button id="dmapBusAlight"><span id="dmapBusAlightLabel"></span><span id="dmapBusAlightRowText"></span><span id="dmapBusAlightTime"></span></button><button id="dmapBusBoard"><span id="dmapBusBoardText"></span></button><button id="dmapBusAlightBtn"><span id="dmapBusAlightText"></span></button><span id="dmapBusBadge"></span></section>',{runScripts:'outside-only'});
try {
  const w=dom.window;
  w.$=id=>w.document.getElementById(id);
  w.detailMapBigOpen=true;
  w.state={ fix:{lat:30.0,lng:104.0}, station:{order:2,name:'本站'}, lineView:{lineId:'L1',stations:[{order:1,name:'起点',lat:30.01,lng:104.01},{order:2,name:'本站',lat:30.02,lng:104.02},{order:3,name:'终点',lat:30.03,lng:104.03}]} };
  w.view={ buses:[
    { busId:'A', plate:'川A11111', order:1, lat:30.01, lng:104.01, stationsToEnd:5, times:[] },
    { busId:'B', plate:'川A22222', order:3, lat:30.001, lng:104.001, stationsToEnd:2, times:[] }
  ], fromFavorite:false, fromOrder:2, index:0, selectedBusId:'A', highlightBusId:'A', departure:'' };
  w.geoDistanceMeters=(lat1,lng1,lat2,lng2)=>{ const dx=(lat2-lat1)*111000, dy=(lng2-lng1)*96000; return Math.sqrt(dx*dx+dy*dy); };
  w.busAwayFromSelected=bus=>{ const f=Number(w.view.fromOrder), o=Number(bus.order); return {passed:o>f, away:f-o}; };
  w.busSliceAt=()=>null;
  w.fmtEta=()=> '3分';
  w.renderBusChips=()=>{}; w.renderLineStations=()=>{}; w.renderLineMap=()=>{};
  w.watch={on:false,target:null}; w.alightRunning=false; w.alightDest=null; w.alightLine=null;
  w.eval('var bigMapSelBusId="", bigMapSelAuto=false, bigMapSelManual=false;');
  w.eval(html.slice(start,end));
  const hit=w.lineMapSelectNearestBus(true);
  assert.equal(hit.busId,'A','已过站的 B 即使更近也不能被自动选中，要选未过站的 A');
  assert.equal(w.view.highlightBusId,'A','选中车辆要高亮到地图上');
  w.renderDmapBusCard();
  const card=w.document.getElementById('dmapBusCard');
  assert.equal(card.classList.contains('hidden'),false,'有车辆时信息卡要显示');
  assert.equal(w.document.getElementById('dmapBusPlate').textContent,'川A11111','信息卡要显示自动选中车牌');
  assert.equal(w.document.getElementById('dmapBusBadge').textContent,'离我最近','自动选中显示离我最近');
  /* 手动点选已过站的 B，之后刷新卡片不能自动切回 A */
  assert.equal(w.lineMapSelectBusById('B'),true,'手动可以点选已过站车辆查看');
  assert.equal(w.bigMapSelBusId,'B','手动选中 B');
  assert.equal(w.bigMapSelManual,true,'标记为手动选择');
  assert.equal(w.document.getElementById('dmapBusPlate').textContent,'川A22222','信息卡要跟着切换');
  assert.equal(w.document.getElementById('dmapBusBadge').textContent,'已选择','手动选择显示已选择');
  assert.ok(/已过本站/.test(w.document.getElementById('dmapBusStatus').textContent),'信息卡要显示过站状态');
  assert.ok(!/已过本站/.test(w.document.getElementById('dmapBusMeta').textContent),'下方信息行不要再重复显示已过本站');
  w.renderDmapBusCard(); w.renderDmapBusCard();
  assert.equal(w.document.getElementById('dmapBusPlate').textContent,'川A22222','刷新后不能自动切回自动选择的 A 车');
  assert.equal(w.view.highlightBusId,'B','刷新后高亮仍是手动选择的 B');
  /* 没有未过站车辆：不自动选过站车，显示发班时间 */
  w.view.buses=[w.view.buses[1]];
  w.bigMapSelBusId=''; w.view.departure='发车间隔约 15 分钟';
  assert.equal(w.lineMapSelectNearestBus(true),null,'全部车辆已过站时不应自动选择');
  assert.equal(w.bigMapSelBusId,'','没有未过站车辆时选中为空');
  w.renderDmapBusCard();
  assert.equal(card.classList.contains('hidden'),false,'没有车辆时信息卡仍要显示');
  assert.equal(w.document.getElementById('dmapBusPlate').textContent,'等待发车','无车时显示等待发车');
  assert.equal(w.document.getElementById('dmapBusBadge').textContent,'暂无在途车辆','无车时显示暂无在途车辆');
  assert.ok(/15 分钟/.test(w.document.getElementById('dmapBusStatus').textContent),'无车时要显示发班时间/间隔');
  assert.ok(/候车站：本站/.test(w.document.getElementById('dmapBusMeta').textContent),'无车时显示候车站');
  /* 选择下车站后显示下车站名与时间信息 */
  w.alightDest={name:'友爱',order:3}; w.alightLine={lineId:'L1'}; w.view.departure='发车间隔约 15 分钟';
  w.renderDmapBusCard();
  assert.equal(w.document.getElementById('dmapBusAlightLabel').textContent,'下车站','选择后显示下车站标签');
  assert.equal(w.document.getElementById('dmapBusAlightRowText').textContent,'友爱','选择后显示下车站名');
  assert.ok(/15 分钟/.test(w.document.getElementById('dmapBusAlightTime').textContent),'选择下车站后显示时间信息');
  assert.equal(w.alightRunning,false,'选择下车站后不能自动开启下车提醒');
  assert.equal(w.document.getElementById('dmapBusAlightBtn').classList.contains('on'),false,'下车提醒按钮保持未开启');
  assert.equal(w.document.getElementById('dmapBusAlightText').textContent,'下车提醒','选择下车站后仍显示下车提醒按钮');
  /* 点下车提醒后按钮要变成已开启 */
  w.alightRunning=true;
  w.renderDmapBusCard();
  assert.equal(w.document.getElementById('dmapBusAlightText').textContent,'已开启','点下车提醒后要显示已开启');
  assert.equal(w.document.getElementById('dmapBusAlightBtn').classList.contains('on'),true,'点下车提醒后按钮要高亮');
  w.alightRunning=false;
  w.detailMapBigOpen=false;
  w.renderDmapBusCard();
  assert.equal(card.classList.contains('hidden'),true,'退出大地图后信息卡要隐藏');
  console.log('PASS 大地图车辆卡：不自动选过站车，无车显示发班时间，手动选车不被自动切回');
} finally { dom.window.close(); }
