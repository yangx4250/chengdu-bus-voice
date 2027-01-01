import fs from 'node:fs';
import assert from 'node:assert/strict';

const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
const java = fs.readFileSync(new URL('../app/src/com/chengdu/bus/DetailMap.java', import.meta.url), 'utf8');
const bridge = fs.readFileSync(new URL('../app/src/com/chengdu/bus/BusBridge.java', import.meta.url), 'utf8');
const mainJava = fs.readFileSync(new URL('../app/src/com/chengdu/bus/MainActivity.java', import.meta.url), 'utf8');
const build = fs.readFileSync(new URL('../build-apk.sh', import.meta.url), 'utf8');

/* 结构：地图在普通详情页滚动区；站点页隐藏 */
const dscroll = html.slice(html.indexOf('id="dscroll"'), html.indexOf('id="dscroll"') + 2600);
assert.ok(/id="dscroll"[\s\S]*id="lnav"[\s\S]*id="dbusinfo"[\s\S]*id="dbuses"[\s\S]*id="dmapCard"[\s\S]*id="depbar"/.test(dscroll), '地图卡片应插在详情页车辆芯片 #dbuses 下方、发车预测条之前');
assert.ok(!/id="dmapHint"/.test(html) && !/id="dmapLocate"/.test(html), '小地图卡片头部红框里的提示和车辆位置按钮应取消');
assert.ok(!/id="dmapPageLocate"/.test(html), '取消大地图顶部车辆位置按钮');
assert.ok(/#detail\.station-mode #dmapCard \{ display: none !important; \}/.test(html), '站点页应隐藏线路地图');

/* 原生高德 3D 矢量地图：小地图 + 大地图都走原生，不再有页面 2D 瓦片兜底 */
assert.ok(/import com\.amap\.api\.maps\.MapView;/.test(java), 'DetailMap 应使用高德 3D 矢量 MapView');
assert.ok(/MapsInitializer\.updatePrivacyShow/.test(java) && /MapsInitializer\.updatePrivacyAgree/.test(java), '3D 地图 SDK 需先完成隐私合规声明');
assert.ok(/setRotateGesturesEnabled\(true\)/.test(java) && /setTiltGesturesEnabled\(true\)/.test(java), '3D 矢量地图要开放旋转和仰视');
assert.ok(/new MapView\(activity\)/.test(java) && /MapsInitializer\.setProtocol\(MapsInitializer\.HTTPS\)/.test(java), '原生地图应按 HTTPS 初始化');
assert.ok(/addPolyline/.test(java) && /addMarker/.test(java) && /newLatLngBounds/.test(java), '原生地图要画线路、站点/车辆标记并适配全览');
assert.ok(/optJSONArray\("path"\)/.test(java) && /pathPending/.test(java), '原生地图要优先用道路几何，等待几何时不画站点直线');
assert.ok(/clickCatcher/.test(java) && /setScrollGesturesEnabled\(interactive\)/.test(java), '小地图要禁手势并盖透明点击层');
assert.ok(/notifyDetailMapTapped/.test(java) && /cdBusDetailMapTapped/.test(mainJava), '点击小地图要回调前端打开大地图');
assert.ok(/getMapScreenShot/.test(java) && /pushMiniMapSnapshot/.test(mainJava) && /miniMode/.test(java), '小地图用原生 3D 渲染快照传回网页显示');
assert.ok(!/hostOverlay/.test(java), '不要把原生小地图宿主浮在 WebView 上方（会晃动/拦截返回）');
assert.ok(/window\.cdBusMiniMapSnapshot = function \(url\)/.test(html) && /id="dmapSnapshot"/.test(html), '网页用快照图片显示小地图');
assert.ok(/body\.dmap-big-open #dmapSnapshot \{ display: none !important; \}/.test(html), '进入大地图时隐藏快照层');
assert.ok(/window\.cdBusDetailScrollBy = function \(dy\)/.test(html), '前端保留滚动转交函数兼容旧桥');
assert.ok(/focusPoint/.test(java) && /detailMapFocusPoint/.test(bridge), '进入大地图要能自动聚焦最近站点');
assert.ok(/function lineMapFocusNearestStation/.test(html) && /MapService\.focusPoint\(/.test(html), '前端聚焦最近站点走 MapService');
assert.ok(/function lineMapNativeAvailable\(\) \{[\s\S]{0,400}view\.name === "detail"/.test(html), '详情小地图和大地图都启用原生 3D 矢量底图');
assert.ok(/mini: !detailMapBigOpen/.test(html) && /lastMiniMode/.test(java) && /fitRouteOnUi\(true\)/.test(java), '小地图固定全路线全览');
assert.ok(/var overlayOpen = lineMapOverlayOpen\(\);[\s\S]{0,300}rect\.interactive = Boolean\(detailMapBigOpen\) && !overlayOpen && !dmapVehiclesOpen;/.test(html), '小地图必须不可滑动缩放，只有大地图才交互（更多车辆页时关闭触控代理）');
assert.ok(/if \(!detailMapBigOpen && overlayOpen\) \{ hideLineMapNative\(\); return; \}/.test(html), '网页弹层打开时要隐藏原生小地图宿主');
assert.ok(!/appmaptile|wprd0|lineMapTileUrl|dmapTiles|dmapSvg|dmapMarks|dmapStNames/.test(html), '2D 瓦片地图已从页面完全剔除');
assert.ok(/root\.addView\(host, 0,/.test(java) && /touchProxy/.test(java) && /dispatchTouchEvent\(copy\)/.test(java), '全屏地图铺在 WebView 下方，并用透明触控层转发地图手势');
assert.ok(/detailMapBackdrop/.test(bridge) && /setDetailMapBackdrop/.test(mainJava), '全屏地图需要切换 WebView 透明以露出原生矢量底图');
assert.ok(/MapService\.zoom\(1\)/.test(html) && /MapService\.zoom\(-1\)/.test(html) && /zoomBy\(/.test(java), '快捷放大缩小按钮要能控制原生地图');
const htmlBig = html.match(/id="dmapPage"[\s\S]{0,1200}/) || [''];
assert.ok(/id="dmapPageBack"/.test(htmlBig[0]) && /id="dmapBigWrap"/.test(htmlBig[0]), '要有独立的大地图页和返回按钮');
assert.ok(/linePath/.test(bridge) && /busLineGeometry/.test(bridge), 'BusBridge 要接车来了几何和高德公交线路几何兜底');
assert.ok(/focusVehicleOnUi/.test(java) && /MapService\.focusVehicle\(\)/.test(html), '车辆位置按钮走 MapService 聚焦原生车辆');
assert.ok(/@JavascriptInterface\s+public void mapCall/.test(bridge) && /@JavascriptInterface\s+public void detailMapRect/.test(bridge), 'BusBridge 保留统一 mapCall 与旧桥兼容');
assert.ok(/void onResume\(\)/.test(java) && /void onPause\(\)/.test(java) && /void onDestroy\(\)/.test(java), 'MapView 生命周期要齐全');
assert.ok(/3dmap-10\.0\.600\.jar/.test(build) && /sdk\/amap\/search-9\.7\.1\.jar/.test(build), '构建脚本要带高德 3D 矢量地图 SDK');
assert.ok(/arm64-v8a/.test(build) && /lib\/arm64-v8a/.test(build), '构建脚本要打包 3D SDK 的 arm64-v8a 原生库');

/* 地图数据/样式 token */
assert.ok(/\.dmap-page-head \{[^}]*display: grid;[^}]*grid-template-columns: minmax\(0, 1fr\) minmax\(0, auto\) minmax\(0, 1fr\)/.test(html) && /\.dmap-page-title \{[^}]*justify-self: center;/.test(html), '大地图标题要相对整屏居中，不被返回按钮挤偏');
assert.ok(/html\[data-mode="dark"\] \.dmap-page-head \{[^}]*background: var\(--g-dmap-head\)/.test(html) && /--g-dmap-head: linear-gradient\(180deg, rgba\(13,21,32,\.96\)/.test(html) && /html\[data-mode="dark"\] \.dmap-page-title \{[^}]*color: var\(--c-eaf2ff\)/.test(html) && /--c-eaf2ff: #eaf2ff/.test(html), '深色模式大地图标题栏标题可见');
assert.ok(/function lineMapBuildPayload/.test(html) && /wgs84ToGcj02\(lat, lng\)/.test(html), '站点/车辆 WGS84 坐标要转 GCJ-02');
assert.ok(/view\.highlightBusId = hitBus\.busId;[\s\S]{0,1800}renderLineMap\(\)/.test(html), '点车辆芯片后小地图要联动同一辆车');
assert.ok(/function lineMapUseDetailSelectedBus\(\)/.test(html) && /lineMapUseDetailSelectedBus\(\);/.test(html), '进入大地图要沿用详情页当前选中车辆');
assert.ok(/String selBusId = selBusObj/.test(java) && /busSelChanged/.test(java) && /busSelChanged\) scheduleMiniSnapshot\(\)/.test(java), '选车变化后要重拍小地图快照高亮同一辆车');
assert.ok(/renderLineMap\(\);/.test(html) && /function lineMapGetPath/.test(html) && /rpc\("linePath"/.test(html), '前端要拉取并缓存车来了道路几何');
const chelaileJava = fs.readFileSync(new URL('../app/src/com/chengdu/bus/ChelaileClient.java', import.meta.url), 'utf8');
const amapJava = fs.readFileSync(new URL('../app/src/com/chengdu/bus/AmapBridge.java', import.meta.url), 'utf8');
const chelaileLib = fs.readFileSync(new URL('../lib/chelaile.mjs', import.meta.url), 'utf8');
assert.ok(/public JSONObject linePath\(String lineId\)/.test(chelaileJava) && /jxPath/.test(chelaileJava), 'Java 要解析车来了 jxPath 道路几何');
assert.ok(/busLineGeometry/.test(amapJava) && /getDirectionsCoordinates/.test(amapJava), '高德 SDK 要给无 jxPath 线路提供公交线道路几何');
assert.ok(/async linePath\(lineId\)/.test(chelaileLib) && /jxPath/.test(chelaileLib), 'Node 车来了客户端保留同样的道路几何能力');
assert.ok(/nav-icons\/bus-map\.png/.test(java) && /setRotateAngle/.test(java) && /busIconRight/.test(java), '原生大地图要用彩色公交图片并按方向旋转');
assert.ok(/STATION_LABEL_MIN_ZOOM = 11f/.test(java) && /setOnCameraChangeListener/.test(java) && /updateStationLabelsVisibility/.test(java), '原生大地图缩小时隐藏站名、放大后再显示');
assert.ok(/Math\.round\(dp\(44\)\)/.test(java) && /Math\.round\(dp\(15\)\)/.test(java), '原生大地图车标要缩小到 44×15dp');
assert.ok(/float deg = -\(float\) b\.optDouble\("deg", 0\)/.test(java), '原生车标旋转角要取反，保证车头朝行驶方向');
{
  const png = fs.readFileSync(new URL('../app/assets/nav-icons/bus-map.png', import.meta.url));
  assert.equal(png.slice(1, 4).toString(), 'PNG', 'bus-map.png 应为 PNG');
  assert.equal(png.readUInt32BE(16), 192, 'bus-map.png 宽度应为 192');
  assert.equal(png.readUInt32BE(20), 64, 'bus-map.png 高度应为 64');
  assert.equal(png[25], 6, 'bus-map.png 应为透明 RGBA');
}

console.log('PASS 普通模式详情页地图：小地图/大地图统一原生高德 3D 矢量（MapService），无 2D 瓦片');
