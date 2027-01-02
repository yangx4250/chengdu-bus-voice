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
assert.ok(/routeOpenLineDetail\(opts\) \{[\s\S]{0,120}routeDetailStopLiveTracking\(\)/.test(html),
  '进入线路详情时应停止下层方案详情的定位刷新');
for (const token of ['body.innerHTML = ""', 'routeDetailLive.sig = ""']) {
  assert.ok(html.includes(token), '关闭页面/详情时应释放大块 DOM 与定位缓存');
}
assert.ok(!/id="dnavpick"/.test(html) && !/var navPickOpen /.test(html), '旧第三方导航选择页应已删除');
assert.ok(/body\.nav-page-open\.nav-native-map #rideSheet \{ display: none !important; \}/.test(html) &&
  !/nav-page-open\.nav-native-map #rideSheet,\s*\n\s*\.navm-route-line/.test(html),
  '导航页原生地图模式必须隐藏下层页面（含方案详情/去哪儿）');
for (const id of ['cityPicker', 'elderStationPicker', 'metroCityMenu', 'metroSheet', 'optSheet', 'rideSheet', 'setSub']) {
  assert.ok(new RegExp('AppNav\\.register\\("' + id + '"').test(html), '剩余弹层未接入 AppNav：' + id);
}
console.log('PASS 统一基础架构：定位/地图视口/底部卡片/弹窗/地点/存储/事件/图标/提示/剩余返回栈');
