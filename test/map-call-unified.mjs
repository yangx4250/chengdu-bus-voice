import fs from 'node:fs';
import assert from 'node:assert/strict';

const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
const bridge = fs.readFileSync(new URL('../app/src/com/chengdu/bus/BusBridge.java', import.meta.url), 'utf8');
const main = fs.readFileSync(new URL('../app/src/com/chengdu/bus/MainActivity.java', import.meta.url), 'utf8');
const detailMap = fs.readFileSync(new URL('../app/src/com/chengdu/bus/DetailMap.java', import.meta.url), 'utf8');
const navActivity = fs.readFileSync(new URL('../app/src/com/chengdu/bus/NavActivity.java', import.meta.url), 'utf8');

/* 前端：原生地图调用只能有一个出口 MapService（其他模块不准直接 bridge.detailMap 系列 / navMap 系列） */
const svcStart = html.indexOf('var MapService = (function () {');
const svcEnd = html.indexOf('window.cdBusMapService = MapService;', svcStart);
assert.ok(svcStart > 0 && svcEnd > svcStart, '缺少统一地图调用入口 MapService');
const outside = (html.slice(0, svcStart) + html.slice(svcEnd))
  .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
assert.ok(!/bridge\.(?:detailMap|navMap)[A-Za-z]*/.test(outside),
  'MapService 之外仍有人直接调用 bridge.detailMap*/navMap*');
assert.ok(/bridge\.mapCall\(action, argText\(action, arg\)\)/.test(html), 'MapService 应优先走统一桥 mapCall');
assert.ok(/return !lineMapNativeDisabled && MapService\.available\(\)/.test(html) &&
  /detailMapBigOpen \|\| \(view\.name === "detail" && !isStationPageMode\(\) && !!state\.lineView\)/.test(html),
  '详情小地图/大地图原生可用性应走 MapService');
assert.ok(/function navNativeAvailable\(\) \{[\s\S]{0,200}return MapService\.navAvailable\(\);/.test(html),
  '导航地图原生可用性应走 MapService');
for (const m of ['rect', 'data', 'hide', 'zoom', 'focusPoint', 'focusVehicle', 'preload', 'backdrop']) {
  assert.ok(new RegExp('MapService\\.' + m + '\\(').test(html), '缺少统一地图能力调用：MapService.' + m);
}

/* 原生：BusBridge 单一 @JavascriptInterface mapCall；旧桥全部转调 mapCall */
assert.ok(/@JavascriptInterface\s+public void mapCall\(String action, String payload\)/.test(bridge),
  'BusBridge 缺少统一地图入口 mapCall');
for (const old of ['detailMapRect', 'detailMapUpdate', 'detailMapHide', 'detailMapFocusVehicle',
  'detailMapFocusPoint', 'detailMapBackdrop', 'navMapShow', 'navMapUpdate', 'navMapHide',
  'navMapZoom', 'detailMapZoom', 'detailMapPreload']) {
  const re = new RegExp('public void ' + old + '\\([^)]*\\)\\s*\\{\\s*mapCall\\(');
  assert.ok(re.test(bridge), `BusBridge.${old} 应委托 mapCall 单点入口`);
}

/* MainActivity 也只有一个 switch 分发器，其余方法委托 mapCall */
assert.ok(/void mapCall\(String action, String payload\) \{[\s\S]*?switch \(act\)/.test(main), 'MainActivity 缺少统一 mapCall 分发器');
const wrapperRe = /void (setDetailMapRect|setNavMapData|setDetailMapData|hideDetailMap|focusDetailMapVehicle|focusDetailMapPoint|zoomDetailMap|preloadDetailMap)\([^)]*\)\s*\{\s*mapCall\(/g;
const wrappers = [...main.matchAll(wrapperRe)].map((m) => m[1]);
for (const name of ['setDetailMapRect', 'setNavMapData', 'setDetailMapData', 'hideDetailMap',
  'focusDetailMapVehicle', 'focusDetailMapPoint', 'zoomDetailMap', 'preloadDetailMap']) {
  assert.ok(wrappers.includes(name), `MainActivity.${name} 应委托 mapCall`);
}

assert.ok(/private void postMapEvent\(final String script\)/.test(main) &&
  (main.match(/postMapEvent\(/g) || []).length >= 6,
  'MainActivity 地图事件回调应统一走 postMapEvent');

assert.ok(/void setNightMode\(final boolean night\)/.test(detailMap) &&
  /AMap\.MAP_TYPE_NIGHT/.test(detailMap) && /applyMapNightMode\(\)/.test(main) &&
  /detailMap\.setNightMode\(!isLightModeSaved\(\)\)/.test(main) &&
  /AMap\.MAP_TYPE_NIGHT/.test(navActivity),
  '原生地图应跟随 App 深浅色切换高德夜间地图');
console.log('PASS 地图调用统一：前端 MapService 唯一出口 + 原生 mapCall 单点分发 + 地图事件统一回传');
