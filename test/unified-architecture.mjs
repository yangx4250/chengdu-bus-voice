import fs from 'node:fs';
import assert from 'node:assert/strict';

const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');

/* 统一基础模块：定位 / 地图视口 / 底部卡片手势 / 弹窗 / 地点选择 / 本地存储 / 地图事件 / 图标 / 提示 */
for (const token of [
  'var LocationHub = (function ()', 'window.cdBusLocationHub = LocationHub;',
  'var MapLocate = (function ()', 'MapLocate.run(function (fx)', 'MapLocate.run(apply',
  'LocationHub.subscribe(function ()', 'LocationHub.refresh(4000)', 'window.cdBusLocationHub.notify()',
  'var MapViewport = (function ()', 'MapViewport.full(vw, vh, {', 'MapViewport.build(vw, vh, r, {',
  'var BottomSheet = (function ()', 'BottomSheet.attach({', 'BottomSheet.swipe({',
  'var ModalManager = (function ()', 'ModalManager.show("routeTime"', 'ModalManager.show("routeRideChoice"',
  'var PlacePicker = (function ()', 'PlacePicker.pick(place, {',
  'var AppStorage = (function ()', 'AppStorage.readJson(ROUTE_PLACES_KEY', 'AppStorage.readJson(ROUTE_SEARCH_HISTORY_KEY',
  'var MapEventBus = (function ()', 'MapEventBus.emit("center"', 'MapEventBus.on("center"', 'MapEventBus.emit("loaded"',
  '--icon-bus:', '--icon-train:', '--icon-gear:', '.icon-mask {', 'var(--icon-bus)',
  'var Feedback = (function ()', 'Feedback.toast('
]) {
  assert.ok(html.includes(token), '统一架构缺失：' + token);
}
/* 性能与内存护栏：定位点缓存、后台定时器可见性保护、关闭页面释放大 DOM、旧弹层已删除 */
assert.ok(html.includes('routeDetailLive.sig') && html.includes('if (!force && sig === routeDetailLive.sig) return'),
  '详情定位点应命中签名缓存，避免每 5 秒重建 DOM');
assert.ok(/lineMapOverlayTimer = setInterval\(function \(\) \{[\s\S]{0,160}document\.hidden/.test(html),
  '地图覆盖检测定时器应在页面不可见时跳过');
assert.ok(/function routeHideUnderDetail\(\) \{[\s\S]{0,160}routeDetailStopLiveTracking\(\)/.test(html) &&
  /function routeOpenLineDetail\(opts\) \{[\s\S]{0,120}routeHideUnderDetail\(\)/.test(html),
  '进入线路详情/地铁详情时应停止下层方案详情的定位刷新');
for (const token of ['body.innerHTML = ""', 'routeDetailLive.sig = ""']) {
  assert.ok(html.includes(token), '关闭页面/详情时应释放大块 DOM 与定位缓存');
}
assert.ok(!/id="dnavpick"/.test(html) && !/var navPickOpen /.test(html), '旧第三方导航选择页应已删除');
assert.ok(/body\.nav-page-open\.nav-native-map #rideSheet \{ display: none !important; \}/.test(html) &&
  !/nav-page-open\.nav-native-map #rideSheet,\s*\n\s*\.navm-route-line/.test(html),
  '导航页原生地图模式必须隐藏下层页面（含方案详情/去哪儿）');
assert.ok(/html\[data-mode="dark"\] #searchCard \{\s*background: transparent;\s*border-color: transparent;\s*box-shadow: none;/.test(html) &&
  !/html\[data-mode="dark"\] #searchCard \{ background: var\(--glass-dark-card\);/.test(html),
  '深色模式搜索框外层不应再有背景');
assert.ok(html.includes('id="setAutoAlertMode"') && html.includes('id="autoAlertSelect"') &&
  html.includes('AUTO_ALERT_MODE_KEY') && html.includes('applyAutoAlertMode') &&
  html.includes('bridge.playAlertRingtone') && html.includes('autoAlertMode() === "ring"'),
  '设置页应提供详情播报/铃声提醒切换并接入原生铃声');
assert.ok(html.includes('function routeFmtTimeText') && html.includes('routePlanScheduleInfo') && html.includes('routeFmtTimeText(ftRaw)'),
  '首班/下一班时间应统一格式化为 HH:MM（含地铁）');
assert.ok(html.includes('function routeOpenMetroLine') && html.includes('lineClickable = (seg.mode === "bus"'),
  '方案详情地铁段也应可点击跳转线路详情');
assert.ok(html.includes('x = w - size - 18;') && html.includes('默认右下角'),
  '播报按钮默认应位于右下角，拖动后保存位置');
assert.ok(html.includes('bridge.updateNavIsland') && html.includes('navIslandUpdate(st,') &&
  html.includes('bridge.stopNavIsland'), '导航页应把转向信息上报到系统实时活动/灵动岛');
assert.ok(/cell\.onclick = function \(ev\) \{\s*if \(ev && ev\.stopPropagation\) ev\.stopPropagation\(\)/.test(html),
  '首页线路格子点击进入详情必须阻止冒泡，否则会把站点卡自动收起');
assert.ok(/setTimeout\(function \(\) \{[\s\S]{0,300}navNativeSync\(navState\)/.test(html),
  '导航页显示后应延时再同步一次原生地图，避免空白深色页');
assert.ok(html.includes('routeLoadPlanSegmentsLive') && html.includes('routePlacesState.liveBySeg') &&
  html.includes('routeFetchSegmentLive') && html.includes('appendPreferredArrival(rowsBox, group, a, pref)'),
  '方案详情各段应加载实时/下一班时间，首页应保留详情页换向后选择的方向');
assert.ok(html.includes('function lineMapSetNativeBackdrop(on) {\n    /* 导航页期间线路详情在下层') &&
  html.includes('if (typeof navPageOpen !== "undefined" && navPageOpen) return;\n    var card = $("dmapCard");') &&
  html.includes('if (typeof navPageOpen !== "undefined" && navPageOpen) return;\n    if (!lineMapNativeAvailable()) return;'),
  '导航页期间线路详情刷新不得关闭导航地图背景/隐藏地图');
assert.ok(html.includes('favfoldsum') && html.includes('favfoldchip') &&
  html.includes('lineFavs.slice(showCount, showCount + 5)'),
  '收藏线路折叠时应显示被收起的线路号行，最多 5 个');
assert.ok(html.includes('chip.className = "favfoldchip"') && html.includes('openDetail({\n            lineId: lineId,'),
  '折叠线路小胶囊应可点击进入线路详情');
assert.ok(html.includes('compact-window') && html.includes('function isCompactWindow') &&
  html.includes('isInMultiWindowMode') && html.includes('function syncSmallWindowMode'),
  '小窗模式应有独立紧凑布局、底栏常驻和原生多窗口状态判定');
{
  const alertTone = fs.readFileSync(new URL('../app/src/com/chengdu/bus/AlertTone.java', import.meta.url), 'utf8');
  assert.ok(fs.existsSync(new URL('../app/assets/sounds/alert-ring.mp3', import.meta.url)) &&
    alertTone.includes('sounds/alert-ring.mp3') && alertTone.includes('ensureRingAsset(context)'),
    '铃声提醒必须优先播放内置 alert-ring.mp3');
}
for (const id of ['cityPicker', 'elderStationPicker', 'metroCityMenu', 'metroSheet', 'optSheet', 'rideSheet', 'setSub']) {
  assert.ok(new RegExp('AppNav\\.register\\("' + id + '"').test(html), '剩余弹层未接入 AppNav：' + id);
}
console.log('PASS 统一基础架构：定位/地图视口/底部卡片/弹窗/地点/存储/事件/图标/提示/剩余返回栈');
