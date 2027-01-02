import fs from 'node:fs';
import assert from 'node:assert/strict';

const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');

/* 统一基础模块：定位 / 地图视口 / 底部卡片手势 / 弹窗 / 地点选择 / 本地存储 / 地图事件 / 图标 / 提示 */
for (const token of [
  'var LocationHub = (function ()', 'window.cdBusLocationHub = LocationHub;',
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
for (const id of ['cityPicker', 'elderStationPicker', 'metroCityMenu', 'metroSheet', 'optSheet', 'rideSheet', 'setSub']) {
  assert.ok(new RegExp('AppNav\\.register\\("' + id + '"').test(html), '剩余弹层未接入 AppNav：' + id);
}
console.log('PASS 统一基础架构：定位/地图视口/底部卡片/弹窗/地点/存储/事件/图标/提示/剩余返回栈');
