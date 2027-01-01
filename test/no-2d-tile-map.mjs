import fs from 'node:fs';
import assert from 'node:assert/strict';

const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
const detail = fs.readFileSync(new URL('../app/src/com/chengdu/bus/DetailMap.java', import.meta.url), 'utf8');

/* 2D 瓦片地图从 App 完全剔除：不得再有高德栅格瓦片 URL / 瓦片 DOM / 页面自绘兜底 */
for (const bad of ['appmaptile', 'wprd0', 'webrd0', 'lineMapTileUrl', 'dmapTiles', 'dmap-tiles',
  'dmapSvg', 'dmapMarks', 'dmapStNames', 'navm-tile', 'navm-tiles', 'navm-svg', 'navm-marks',
  'rtm-tile', 'rtm-tiles', 'lineMapRenderTiles', 'lineMapRenderOverlay', 'lineMapRenderStationNames']) {
  assert.ok(!html.includes(bad), `仍残留 2D 瓦片地图代码/样式：${bad}`);
}
assert.ok(!/function lineMapRender\(/.test(html) && !/function navRenderMap\([\s\S]{0,400}createElement\("img"\)/.test(html),
  '不能保留页面内 2D 地图重绘逻辑');

/* 所有地图统一走原生高德 3D 矢量地图接口 MapService */
assert.ok(/function lineMapNativeUpdate\(payload, opts\) \{[\s\S]{0,260}MapService\.data\(lineMapNativePayload\(payload\)\)/.test(html),
  '详情小地图/大地图应走 MapService.data 原生 3D 地图');
assert.ok(/function navRenderMap\(st\) \{[\s\S]{0,300}navNativeSync\(st\)/.test(html),
  '步行导航地图应只走原生 3D 地图');
assert.ok(/function routeMapSyncNative\(forceData\)[\s\S]{0,1800}MapService\.rect\(rect\)[\s\S]{0,1800}MapService\.data\(\{/.test(html),
  '去哪儿地图应走 MapService 原生 3D 地图');
assert.ok(/function lineMapNativeAvailable\(\)[\s\S]{0,400}view\.name === "detail"/.test(html),
  '详情页小地图也要启用原生 3D 地图');
assert.ok(/return !lineMapNativeDisabled && MapService\.available\(\)/.test(html), '原生地图可用性判断统一走 MapService');

/* 小地图由原生图层浮在 WebView 上方并可点击进大地图/拖动滚页 */
assert.ok(/boolean overlayMode = !interactive && !fullscreen;/.test(detail) && /hostOverlay/.test(detail),
  'DetailMap 需支持小地图原生宿主浮层与大地图底层切换');
assert.ok(/activity\.scrollDetailBy\(Math\.round\(dy\)\)/.test(detail) && /void scrollDetailBy\(final int dy\)/.test(
  fs.readFileSync(new URL('../app/src/com/chengdu/bus/MainActivity.java', import.meta.url), 'utf8')),
  '小地图原生点击层应把竖向滑动转给详情页滚动');
assert.ok(/window\.cdBusDetailScrollBy = function \(dy\)/.test(html), '前端缺少小地图滚动转交函数');

console.log('PASS 2D瓦片地图已从APP完全剔除，所有地图统一原生高德3D矢量（MapService）');
