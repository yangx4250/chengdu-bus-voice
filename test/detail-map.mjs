import fs from 'node:fs';
import assert from 'node:assert/strict';
import { JSDOM, VirtualConsole } from 'jsdom';

const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
const java = fs.readFileSync(new URL('../app/src/com/chengdu/bus/DetailMap.java', import.meta.url), 'utf8');
const bridge = fs.readFileSync(new URL('../app/src/com/chengdu/bus/BusBridge.java', import.meta.url), 'utf8');
const build = fs.readFileSync(new URL('../build-apk.sh', import.meta.url), 'utf8');

/* 结构：地图在普通详情页滚动区、导航行之后；站点页/老人页不显示 */
const dscroll = html.slice(html.indexOf('id="dscroll"'), html.indexOf('id="dscroll"') + 2600);
assert.ok(/id="dscroll"[\s\S]*id="lnav"[\s\S]*id="dmapCard"[\s\S]*id="dbusinfo"/.test(dscroll), '地图卡片应插在详情页 #lnav 之后、车辆信息之前');
assert.ok(/id="dmapLocate"[^>]*>车辆位置</.test(html), '地图要有车辆位置按钮');
assert.ok(/#detail\.station-mode #dmapCard \{ display: none !important; \}/.test(html), '站点页应隐藏线路地图');
assert.ok(/#dmap \{[\s\S]{0,300}touch-action: none/.test(html), '地图区域要接住自己的手势，不带动页面滚动');

/* 原生高德地图：2D MapView + key + 桥接 + 生命周期 */
assert.ok(/import com\.amap\.api\.maps2d\.MapView;/.test(java), 'DetailMap 应使用高德 2D MapView');
assert.ok(/new MapView\(activity\)/.test(java) && /MapsInitializer\.setProtocol\(MapsInitializer\.HTTPS\)/.test(java), '原生地图应按 HTTPS 初始化');
assert.ok(/addPolyline/.test(java) && /addMarker/.test(java) && /newLatLngBounds/.test(java), '原生地图要画线路、站点/车辆标记并适配全览');
assert.ok(/focusVehicleOnUi/.test(java) && /detailMapFocusVehicle/.test(bridge), '车辆位置按钮要能调用原生聚焦车辆');
assert.ok(/@JavascriptInterface\s+public void detailMapRect/.test(bridge) && /detailMapUpdate/.test(bridge) && /detailMapHide/.test(bridge), 'BusBridge 要暴露地图矩形/数据/隐藏桥接');
assert.ok(/detailMapRect\(String json\)[\s\S]{0,200}setRect/.test(java) || /void setRect\(/.test(java), '原生地图要接收页面传的可见矩形');
assert.ok(/void onResume\(\)/.test(java) && /void onPause\(\)/.test(java) && /void onDestroy\(\)/.test(java), 'MapView 生命周期要齐全');
assert.ok(/map2d-6\.0\.0\.jar/.test(build), '构建脚本要带高德 2D 地图 SDK');
assert.ok(/assets\/ap2d\.data/.test(java) === false && /PYMAP/.test(build), '构建时要解出高德地图 SDK 自带 assets');

/* 兜底：没有原生桥时用高德瓦片在页面内绘制线路/站点/车辆 */
assert.ok(/wprd0/.test(html) && /is\.autonavi\.com\/appmaptile/.test(html), '兜底地图要使用高德瓦片');
assert.ok(/function lineMapBuildPayload/.test(html) && /wgs84ToGcj02\(lat, lng\)/.test(html), '站点/车辆 WGS84 坐标要转 GCJ-02');
assert.ok(/renderLineMap\(\);/.test(html), '详情页渲染流程要挂上地图更新');

/* 真实 DOM 跑一遍兜底渲染 */
let JSDOMClass = JSDOM;
const dom = new JSDOMClass(html, {
  runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://local/',
  virtualConsole: new VirtualConsole()
});
await new Promise((r) => setTimeout(r, 300));
const w = dom.window, d = w.document;
const card = d.getElementById('dmapCard');
assert.ok(card, '缺少地图卡片');
assert.ok(card.classList.contains('hidden'), '初始未进详情页时地图卡片隐藏');
const payload = {
  lineKey: '028-1-0|3', selectedKey: '2|天府广场',
  stations: [
    { lat: 30.6521, lng: 104.0651, name: '春熙路', order: 1 },
    { lat: 30.6572, lng: 104.0658, name: '天府广场', order: 2 },
    { lat: 30.6622, lng: 104.0662, name: '人民公园', order: 3 }
  ],
  buses: [{ lat: 30.6550, lng: 104.0654, plate: '川A12345', on: true }],
  selected: { lat: 30.6572, lng: 104.0658, name: '天府广场', order: 2 },
  nearest: { lat: 30.6572, lng: 104.0658, name: '天府广场', order: 2 },
  fix: { lat: 30.6575, lng: 104.0660 }
};
const st = w.cdBusLineMapRenderTest(payload, { fit: true });
assert.ok(st && st.stations === 3 && st.buses === 1, '兜底地图应渲染站点与车辆');
assert.ok(!card.classList.contains('hidden'), '有数据后地图卡片显示');
const tiles = d.querySelectorAll('#dmapTiles img');
assert.ok(tiles.length > 0, '兜底地图应生成高德瓦片');
assert.ok(/wprd0\d\.is\.autonavi\.com\/appmaptile\?x=\d+&y=\d+&z=\d+&lang=zh_cn&size=1&scl=1&style=7/.test(tiles[0].src), '瓦片 URL 应指向高德地图');
assert.ok(/<polyline/.test(d.getElementById('dmapSvg').innerHTML), '应画出线路折线');
assert.ok(d.querySelector('#dmapMarks .dmap-bus'), '应画出车辆标记');
assert.ok(d.querySelector('#dmapMarks .dmap-sel'), '应画选中站标记');
assert.ok(d.querySelector('#dmapMarks .dmap-me'), '应画我的位置');
const beforeZoom = w.cdBusLineMapState().zoom;
d.getElementById('dmapZoomIn').onclick();
assert.ok(w.cdBusLineMapState().zoom > beforeZoom, '放大按钮应能放大');
d.getElementById('dmapLocate').onclick();
const c = w.cdBusLineMapState().center;
assert.ok(Math.abs(c.lat - payload.buses[0].lat) < 1e-4 && Math.abs(c.lng - payload.buses[0].lng) < 1e-4, '车辆位置按钮应聚焦车辆');
dom.window.close();
console.log('PASS 普通模式详情页高德地图：原生 MapView + 瓦片兜底、线路/站点/车辆/定位按钮');
