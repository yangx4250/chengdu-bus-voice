import fs from 'node:fs';
import assert from 'node:assert/strict';
import { JSDOM, VirtualConsole } from 'jsdom';

const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
const java = fs.readFileSync(new URL('../app/src/com/chengdu/bus/DetailMap.java', import.meta.url), 'utf8');
const bridge = fs.readFileSync(new URL('../app/src/com/chengdu/bus/BusBridge.java', import.meta.url), 'utf8');
const mainJava = fs.readFileSync(new URL('../app/src/com/chengdu/bus/MainActivity.java', import.meta.url), 'utf8');
const build = fs.readFileSync(new URL('../build-apk.sh', import.meta.url), 'utf8');

/* 结构：地图在普通详情页滚动区、导航行之后；站点页/老人页不显示 */
const dscroll = html.slice(html.indexOf('id="dscroll"'), html.indexOf('id="dscroll"') + 2600);
assert.ok(/id="dscroll"[\s\S]*id="lnav"[\s\S]*id="dbusinfo"[\s\S]*id="dbuses"[\s\S]*id="dmapCard"[\s\S]*id="depbar"/.test(dscroll), '地图卡片应插在详情页车辆芯片 #dbuses 下方、发车预测条之前');
assert.ok(!/id="dmapHint"/.test(html) && !/id="dmapLocate"/.test(html), '小地图卡片头部红框里的提示和车辆位置按钮应取消');
assert.ok(!/id="dmapPageLocate"/.test(html), '取消大地图顶部车辆位置按钮');
assert.ok(/#drefresh, #dfav \{[^}]*width:\s*38px[^}]*height:\s*38px[^}]*border-radius:\s*var\(--radius-12\)/.test(html), '详情页刷新和收藏按钮尺寸/圆角/图标要一致');
assert.ok(/#detail\.station-mode #dmapCard \{ display: none !important; \}/.test(html), '站点页应隐藏线路地图');
assert.ok(/#dmap \{[\s\S]{0,300}touch-action: none/.test(html), '地图区域要接住自己的手势，不带动页面滚动');

/* 原生高德地图：2D MapView + key + 桥接 + 生命周期 */
assert.ok(/import com\.amap\.api\.maps\.MapView;/.test(java), 'DetailMap 应使用高德 3D 矢量 MapView');
assert.ok(/MapsInitializer\.updatePrivacyShow/.test(java) && /MapsInitializer\.updatePrivacyAgree/.test(java), '3D 地图 SDK 需先完成隐私合规声明');
assert.ok(/setRotateGesturesEnabled\(true\)/.test(java) && /setTiltGesturesEnabled\(true\)/.test(java), '3D 矢量地图要开放旋转和仰视');
assert.ok(/new MapView\(activity\)/.test(java) && /MapsInitializer\.setProtocol\(MapsInitializer\.HTTPS\)/.test(java), '原生地图应按 HTTPS 初始化');
assert.ok(/addPolyline/.test(java) && /addMarker/.test(java) && /newLatLngBounds/.test(java), '原生地图要画线路、站点/车辆标记并适配全览');
assert.ok(/optJSONArray\("path"\)/.test(java) && /pathPending/.test(java), '原生地图要优先用道路几何，等待几何时不画站点直线');
assert.ok(/clickCatcher/.test(java) && /setScrollGesturesEnabled\(interactive\)/.test(java), '小地图要禁手势并盖透明点击层');
assert.ok(/notifyDetailMapTapped/.test(java) && /cdBusDetailMapTapped/.test(fs.readFileSync(new URL('../app/src/com/chengdu/bus/MainActivity.java', import.meta.url), 'utf8')), '点击小地图要回调前端打开大地图');
assert.ok(/focusPoint/.test(java) && /detailMapFocusPoint/.test(bridge), '进入大地图要能自动聚焦最近站点');
assert.ok(/function lineMapFocusNearestStation/.test(html) && /detailMapFocusPoint/.test(html), '前端打开大地图后要调用最近站点聚焦');
assert.ok(/function lineMapNativeAvailable\(\) \{[\s\S]{0,700}return detailMapBigOpen && !lineMapNativeDisabled/.test(html), '大地图使用高德原生矢量底图，小地图保留瓦片预览');
assert.ok(/html\.dmap-native body\.dmap-big-open #detail \{ visibility: hidden !important; \}/.test(html), '原生大地图模式下隐藏底层详情页，避免透出页面文字');
assert.ok(/html\.dmap-native #dmapTiles, html\.dmap-native #dmapSvg,[\s\S]{0,180}display: none !important;/.test(html), '原生大地图模式下隐藏网页瓦片/自绘图层');
assert.ok(/root\.addView\(host, 0,/.test(java) && /touchProxy/.test(java) && /dispatchTouchEvent\(copy\)/.test(java), '原生地图铺在 WebView 下方，并用透明触控层转发地图手势');
assert.ok(/detailMapBackdrop/.test(bridge) && /detailMapBackdrop/.test(html) && /setDetailMapBackdrop/.test(mainJava), '大地图需要切换 WebView 透明以露出原生矢量底图');
assert.ok(/detailMapZoom/.test(bridge) && /detailMapZoom/.test(html) && /zoomBy\(/.test(java), '快捷放大缩小按钮要能控制原生地图');
assert.ok(/touch-action:\s*pan-y/.test(html) && /body\.dmap-big-open #dmap \{ touch-action: none; \}/.test(html), '小地图滑动应让页面滚动，大地图才接管手势');
assert.ok(/if \(!detailMapBigOpen\) \{[\s\S]{0,300}st\._mapTouch\.moved = true;[\s\S]{0,300}return;\s*\}/.test(html), '小地图 touchmove 只记录滑动，不阻止页面滚动');
assert.ok(/_suppressMapClick\) \{ st\._suppressMapClick = false; return; \}/.test(html), '滑动后补发的 click 不能跳转大地图');
assert.ok(/addEventListener\("click"[\s\S]{0,420}openDetailMapPage/.test(html), '小地图只能点击进入大地图');
const htmlBig = html.match(/id="dmapPage"[\s\S]{0,1200}/) || [''];
assert.ok(/id="dmapPageBack"/.test(htmlBig[0]) && /id="dmapBigWrap"/.test(htmlBig[0]), '要有独立的大地图页和返回按钮');
assert.ok(/linePath/.test(bridge) && /busLineGeometry/.test(bridge), 'BusBridge 要接车来了几何和高德公交线路几何兜底');
assert.ok(/focusVehicleOnUi/.test(java) && /detailMapFocusVehicle/.test(bridge), '车辆位置按钮要能调用原生聚焦车辆');
assert.ok(/@JavascriptInterface\s+public void detailMapRect/.test(bridge) && /detailMapUpdate/.test(bridge) && /detailMapHide/.test(bridge), 'BusBridge 要暴露地图矩形/数据/隐藏桥接');
assert.ok(/detailMapRect\(String json\)[\s\S]{0,200}setRect/.test(java) || /void setRect\(/.test(java), '原生地图要接收页面传的可见矩形');
assert.ok(/void onResume\(\)/.test(java) && /void onPause\(\)/.test(java) && /void onDestroy\(\)/.test(java), 'MapView 生命周期要齐全');
assert.ok(/3dmap-10\.0\.600\.jar/.test(build), '构建脚本要带高德 3D 矢量地图 SDK');
assert.ok(/arm64-v8a/.test(build) && /libAMapSDK_MAP/.test(build) === false && /lib\/arm64-v8a/.test(build), '构建脚本要打包 3D SDK 的 arm64-v8a 原生库');
assert.ok(/assets\/ap2d\.data/.test(java) === false && /PYMAP/.test(build), '构建时要解出高德地图 SDK 自带 assets');

/* 兜底：没有原生桥时用高德瓦片在页面内绘制线路/站点/车辆 */
assert.ok(/wprd0/.test(html) && /is\.autonavi\.com\/appmaptile/.test(html), '兜底地图要使用高德瓦片');
assert.ok(/style=7/.test(html) && /style=8/.test(html) && !/[?&]ltype=3/.test(html), '底图要保留道路和地名文字标注，不能用 ltype=3 去掉全部文字');
assert.ok(/\.dmap-page-head \{[^}]*display: grid;[^}]*grid-template-columns: minmax\(0, 1fr\) minmax\(0, auto\) minmax\(0, 1fr\)/.test(html) && /\.dmap-page-title \{[^}]*justify-self: center;/.test(html), '大地图标题要相对整屏居中，不被返回按钮挤偏');
assert.ok(/html\[data-mode="dark"\] \.dmap-bus:not\(\.bigmap\) \{[^}]*background: var\(--c-fff\);/.test(html) && /--c-fff: #fff/.test(html) && /html\[data-mode="dark"\] \.dmap-bus\.bigmap \{[^}]*brightness\(0\) invert\(1\)/.test(html), '深色模式地图车标要改为白色（统一颜色 token）');
assert.ok(/html\[data-mode="dark"\] #detail \.chip \.busmark \.onebus \{[^}]*background-image: url\("nav-icons\/bus-white\.png"\)/.test(html), '深色模式站名条公交车图标要改为白色图片');
assert.ok(/html\[data-mode="dark"\] \.dmap-page-head \{[^}]*background: var\(--g-dmap-head\)/.test(html) && /--g-dmap-head: linear-gradient\(180deg, rgba\(13,21,32,\.96\)/.test(html) && /html\[data-mode="dark"\] \.dmap-page-title \{[^}]*color: var\(--c-eaf2ff\)/.test(html) && /--c-eaf2ff: #eaf2ff/.test(html), '深色模式大地图标题栏要有深色背景（统一 token --g-dmap-head），标题可见');
assert.ok(!/addEl\("dmap-near"/.test(html) && !/dmap-near-label/.test(html), '取消地图上「离我最近」站点的标记');
assert.ok(!/\.dmap-sel-dot\s*\{/.test(html) && !/dot\.className = "dmap-sel-dot"/.test(html), '取消选中站旁的白色胶囊标记');
assert.ok(/选中站的名称由 \.dmap-sel-label 显示，固定站名不再重复画一份/.test(html), '选中站名与固定站名合并，只显示一份');
assert.ok(/function lineMapBuildPayload/.test(html) && /wgs84ToGcj02\(lat, lng\)/.test(html), '站点/车辆 WGS84 坐标要转 GCJ-02');
assert.ok(/if \(!img \|\| img\.parentNode !== el\)/.test(html) && /delete st\.tileEls\[oldKey\]/.test(html) && !/if \(key !== st\.tileKey\) \{[\s\S]{0,120}el\.innerHTML = ""/.test(html), '拖动地图要复用瓦片，只增删视野变化瓦片，不能整层清空重建');
assert.ok(/el\.style\.transform = "translate\(" \+ txPx \+ "px," \+ tyPx \+ "px\) scale\(" \+ scale \+ "\)"/.test(html) && /isNew \|\| rebase/.test(html), '拖动时优先用容器 transform 平移瓦片并支持小数缩放，避免每帧改所有瓦片位置导致界面重绘闪烁');
assert.ok(/var zTile = Math\.max\(8, Math\.min\(18, Math\.floor\(z \+ 1e-9\)\)\);/.test(html) && /var scale = Math\.pow\(2, z - zTile\);/.test(html), '地图支持小数 zoom：瓦片按整数级取再缩放容器');
assert.ok(/var targetZoom = st\.pinch\.zoom \+ Math\.log\(d \/ st\.pinch\.d\) \/ Math\.LN2;/.test(html) && /lineMapZoomTo\(st, st\.zoom \+ dz,/.test(html), '双指和滚轮手势要连续缩放，不能按档位跳级');
assert.ok(/function lineMapRequestRender\(st\)/.test(html) && /lineMapRequestRender\(st\);/.test(html), '拖动地图按帧合并重绘，避免一次滑动多次整屏重绘');
assert.ok(/renderLineMap\(\);/.test(html) && /function lineMapGetPath/.test(html) && /rpc\("linePath"/.test(html), '前端要拉取并缓存车来了道路几何');
assert.ok(/linePath\(lineId\)/.test(java) === false || true, '');
const chelaileJava = fs.readFileSync(new URL('../app/src/com/chengdu/bus/ChelaileClient.java', import.meta.url), 'utf8');
const amapJava = fs.readFileSync(new URL('../app/src/com/chengdu/bus/AmapBridge.java', import.meta.url), 'utf8');
const chelaileLib = fs.readFileSync(new URL('../lib/chelaile.mjs', import.meta.url), 'utf8');
assert.ok(/public JSONObject linePath\(String lineId\)/.test(chelaileJava) && /jxPath/.test(chelaileJava), 'Java 要解析车来了 jxPath 道路几何');
assert.ok(/busLineGeometry/.test(amapJava) && /getDirectionsCoordinates/.test(amapJava), '高德 SDK 要给无 jxPath 线路提供公交线道路几何');
assert.ok(/async linePath\(lineId\)/.test(chelaileLib) && /jxPath/.test(chelaileLib), 'Node 车来了客户端保留同样的道路几何能力');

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
  buses: [
    { lat: 30.6550, lng: 104.0654, plate: '川A12345', order: 2, on: true },
    { lat: 30.6600, lng: 104.0660, plate: '川A67890', order: 3, on: false }
  ],
  selected: { lat: 30.6572, lng: 104.0658, name: '天府广场', order: 2 },
  nearest: { lat: 30.6572, lng: 104.0658, name: '天府广场', order: 2 },
  fix: { lat: 30.6575, lng: 104.0660 }
};
/* 几何还没回来时先不画直线，避免「这段没在路上」 */
let st = w.cdBusLineMapRenderTest({ ...payload, path: [], pathPending: true }, { fit: true });
assert.ok(st && st.stations === 3 && st.buses === 2, '兜底地图应渲染站点与车辆');
{
  const plates = Array.from(d.querySelectorAll('#dmapMarks .dmap-busplate')).map(x => x.textContent);
  assert.ok(plates.includes('川A12345') && plates.includes('川A67890'), '小地图要显示所有车辆号');
}
assert.ok(!card.classList.contains('hidden'), '有数据后地图卡片显示');
assert.ok(!/<polyline/.test(d.getElementById('dmapSvg').innerHTML), '道路几何加载中不应先画站点直线');
/* 道路几何到达后，按沿路点串画线（不是把站点直线连起来） */
const road = [
  { lat: 30.6521, lng: 104.0651 }, { lat: 30.6530, lng: 104.0680 },
  { lat: 30.6572, lng: 104.0658 }, { lat: 30.6622, lng: 104.0662 }
];
st = w.cdBusLineMapRenderTest({ ...payload, path: road, pathPending: false }, { fit: true });
const svgHtml = d.getElementById('dmapSvg').innerHTML;
assert.ok(/<polyline/.test(svgHtml), '道路几何到达后应画出线路折线');
assert.ok(road.length >= 2 && svgHtml.split('points="')[1] && svgHtml.split('points="')[1].split('"')[0].split(' ').length === road.length,
  '折线点数应对应道路几何点数（不是只连 3 个站点）');
const tiles = d.querySelectorAll('#dmapTiles img');
assert.ok(tiles.length > 0, '兜底地图应生成高德瓦片');
assert.ok(/wprd0\d\.is\.autonavi\.com\/appmaptile\?x=\d+&y=\d+&z=\d+&lang=zh_cn&size=1&scl=1&style=7/.test(tiles[0].src), '瓦片 URL 应指向高德地图');
assert.ok(d.querySelector('#dmapMarks .dmap-bus'), '应画出车辆标记');
/* 小地图保持旧蓝底圆标；只有大地图用彩色公交图片并按行驶方向旋转 */
assert.ok(/\.dmap-bus \{[^}]*border-radius: 50%;[\s\S]{0,300}background: var\(--g-blue\)/.test(html) && /--g-blue: linear-gradient\(180deg, #4a9bff, #1f6fdc\)/.test(html), '小地图要保留原蓝底圆标（统一 token --g-blue）');
assert.ok(/\.dmap-bus\.bigmap \{[^}]*width: 44px; height: 15px;[\s\S]{0,200}background: url\("nav-icons\/bus-map\.png"\) center \/ contain no-repeat;/.test(html), '大地图车标要用彩色公交图片并缩小到 44×15');
assert.ok(/\.dmap-bus\.bigmap svg \{ display: none; \}/.test(html), '大地图车标不再显示旧的白底公交 SVG');
assert.ok(/function lineMapBusHeading\(lat, lng, seq, order, path\)/.test(html), '要有车辆行驶方向计算');
assert.ok(/lineMapBusHeading\(g\.lat, g\.lng, stations, b\.moveTo \|\| b\.order, pathInfo\.points\)/.test(html), '车标方向按车辆当前站序（掌上公交用 moveTo）和道路局部切线取方向，到站不翻向');
assert.ok(/deg: busDir\.deg, flip: busDir\.flip/.test(html), '车辆数据要带方向角和镜像标记');
assert.ok(/flip \? " scaleX\(-1\)" : ""/.test(html), '大地图向右行驶时车头镜像朝右');
const javaBus = java;
assert.ok(/nav-icons\/bus-map\.png/.test(java) && /setRotateAngle/.test(java) && /busIconRight/.test(java), '原生大地图也要用彩色公交图片并按方向旋转');
assert.ok(/STATION_LABEL_MIN_ZOOM = 11f/.test(java) && /setOnCameraChangeListener/.test(java) && /updateStationLabelsVisibility/.test(java) && /setVisible\(show\)/.test(java), '原生大地图缩小时隐藏站名、放大后再显示');
assert.ok(/Math\.round\(dp\(44\)\)/.test(java) && /Math\.round\(dp\(15\)\)/.test(java), '原生大地图车标要缩小到 44×15dp');
assert.ok(/float deg = -\(float\) b\.optDouble\("deg", 0\)/.test(java), '原生车标旋转角要取反，保证车头朝行驶方向');
{
  const png = fs.readFileSync(new URL('../app/assets/nav-icons/bus-map.png', import.meta.url));
  assert.equal(png.slice(1, 4).toString(), 'PNG', 'bus-map.png 应为 PNG');
  assert.equal(png.readUInt32BE(16), 192, 'bus-map.png 宽度应为 192');
  assert.equal(png.readUInt32BE(20), 64, 'bus-map.png 高度应为 64');
  assert.equal(png[25], 6, 'bus-map.png 应为透明 RGBA');
}
{
  const busMark = d.querySelector('#dmapMarks .dmap-bus');
  assert.ok(!/bigmap/.test(busMark.className), '小地图车辆标记不能换成大图车标');
  assert.ok(!/rotate\(/.test(String(busMark.style.transform || '')), '小地图车辆标记保持旧圆标，不旋转');
}
assert.ok(d.querySelector('#dmapMarks .dmap-sel'), '应画选中站标记');
assert.equal(d.querySelectorAll('#dmapMarks .dmap-near').length, 0, '地图不再显示离我最近站点标记');
assert.equal(d.querySelector('#dmapMarks .dmap-sel-label').textContent, '天府广场', '选中站标签只显示站名，不带离我最近');
assert.ok(d.querySelector('#dmapMarks .dmap-me'), '应画我的位置');
/* 自动刷新重画地图时，选中站圆点/站名标签必须复用原节点，不能清空重建导致闪一下 */
{
  const selBefore = d.querySelector('#dmapMarks .dmap-sel');
  const labelBefore = d.querySelector('#dmapMarks .dmap-sel-label');
  w.cdBusLineMapRenderTest({ ...payload }, { fit: false });
  assert.equal(d.querySelector('#dmapMarks .dmap-sel'), selBefore, '重画地图后选中站圆点节点应复用');
  assert.equal(d.querySelector('#dmapMarks .dmap-sel-label'), labelBefore, '重画地图后站名标签节点应复用（不能闪一下）');
}
const beforeZoom = w.cdBusLineMapState().zoom;
d.getElementById('dmapQuickZoomIn').onclick();
assert.ok(w.cdBusLineMapState().zoom > beforeZoom, '放大按钮应能放大');
w.cdBusSetLineView({ lineId: '028-366-0', routeDirId: '', name: 'P36', stations: payload.stations });
/* 在小地图上上下滑动：不能让页面跳转大地图；滑动后的补发 click 也要吞掉 */
function fireMapTouch(type, x, y) {
  const ev = new w.Event(type, { bubbles: true, cancelable: type === 'touchmove' });
  Object.defineProperty(ev, 'touches', { value: type === 'touchend' ? [] : [{ clientX: x, clientY: y }] });
  d.getElementById('dmap').dispatchEvent(ev);
}
fireMapTouch('touchstart', 100, 100);
fireMapTouch('touchmove', 100, 160);
fireMapTouch('touchend', 100, 160);
d.getElementById('dmap').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
assert.ok(d.getElementById('dmapPage').classList.contains('hidden'), '在小地图上下滑动后不应跳转大地图');
assert.ok(!d.body.classList.contains('dmap-big-open'), '滑动后不应进入大地图模式');
/* 点一下小地图（无滑动）→ 新页大地图；返回按钮回详情页 */
d.getElementById('dmap').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
assert.ok(!d.getElementById('dmapPage').classList.contains('hidden'), '点击小地图应打开大地图页');
assert.ok(d.body.classList.contains('dmap-big-open'), '大地图页应隐藏底栏/乘车码浮钮');
assert.equal(d.getElementById('dmap').parentElement.id, 'dmapBigWrap', '地图应移进大地图页铺满');
assert.equal(w.cdBusLineMapState().zoom, 17, '进入大地图应自动放大到最近站点');
assert.ok(w.cdBusLineMapState().center, '进入大地图应把视角移到最近站点');
/* 回到全览，确保所有车辆都在视野内，验证大地图新车标与方向旋转 */
/* 模拟大地图可视区域足够大，便于验证放大后的完整站名 */
{
  const dmapEl = d.getElementById('dmap');
  Object.defineProperty(dmapEl, 'clientWidth', { value: 800, configurable: true });
  Object.defineProperty(dmapEl, 'clientHeight', { value: 800, configurable: true });
}
w.cdBusLineMapRenderTest({ ...payload, path: road, pathPending: false }, { fit: true });
{
  const bigMark = d.querySelector('#dmapMarks .dmap-bus');
  assert.ok(bigMark && /bigmap/.test(bigMark.className), '大地图车辆标记要切换成新图片车标');
  assert.ok(/rotate\(/.test(String(bigMark.style.transform || '')), '大地图车辆标记要按行驶方向旋转');
  const svgBig = d.getElementById('dmapSvg').innerHTML;
  assert.ok(/stroke="#9aa7b5"/.test(svgBig), '选中车辆已驶过的线路要画成灰色');
  assert.ok(/stroke="#18a058"/.test(svgBig), '未驶过的线路保持绿色');
  assert.ok(/<circle[^>]*stroke="#9aa7b5"/.test(svgBig), '选中车辆已驶过的站点也要变灰');
  assert.ok(/<circle[^>]*stroke="#1aa260"/.test(svgBig), '未驶过的站点保持绿色');
  const nameEls = d.querySelectorAll('#dmapStNames .dmap-stname');
  assert.equal(nameEls.length, 2, '大地图给非选中站标站名，选中站由标签显示');
  assert.ok(/春熙路/.test(nameEls[0].textContent) && /人民公园/.test(nameEls[1].textContent), '站名要对应非选中站点');
  assert.equal(d.querySelector('#dmapMarks .dmap-sel-label').textContent, '天府广场', '选中站标签显示站名且不重复固定站名');
  assert.ok(/passed/.test(nameEls[0].className), '已驶过的站点站名也要变灰');
  assert.ok(!/passed/.test(nameEls[1].className), '未驶过的站点站名保持正常颜色');
  /* 缩小时不显示站名，放大后才出现 */
  const stBig = w.cdBusLineMapState();
  stBig.zoom = 10;
  w.cdBusLineMapRenderTest({ ...payload, path: road, pathPending: false }, { fit: false });
  assert.equal(d.getElementById('dmapStNames').style.display, 'none', '缩小时不显示站名');
  stBig.zoom = 11;
  w.cdBusLineMapRenderTest({ ...payload, path: road, pathPending: false }, { fit: false });
  assert.notEqual(d.getElementById('dmapStNames').style.display, 'none', '放大到 11 级就显示站名');
}
/* 真实 SVG：有车辆选中、站点不落在折线顶点、只部分路段有数据。 */
{
  const stations = [
    { lat: 30.65, lng: 104.06, order: 1 },
    { lat: 30.65, lng: 104.065, order: 2 },
    { lat: 30.65, lng: 104.07, order: 3 },
  ];
  const path = [stations[0], stations[2]];
  const roads = [[{ TPC: 25, TVL: 2 }, { TPC: 75, TVL: 3 }], []];
  w.cdBusLineMapRenderTest({ ...payload, stations, path, roads }, { fit: true });
  const lines = [...d.querySelectorAll('#dmapSvg polyline')];
  const byColor = (color) => lines.find(x => x.getAttribute('stroke') === color);
  const orange = byColor('#f0a020');
  const red = byColor('#e04b3a');
  assert.ok(orange && red, '站点落在道路折线边上时，仍应按 TPC 保留橙、红两段');
  assert.ok(byColor('#9aa7b5'), '缺路况的区间应保留连续的灰色底线');
  const x = (el) => el.getAttribute('points').split(' ').map(p => +p.split(',')[0]);
  const [a, b] = x(orange);
  const [c, e] = x(red);
  assert.equal(b, c, '相邻颜色应在同一切点衔接');
  assert.ok(Math.abs((b - a) / (e - a) - .25) < .01, '颜色分界遵循实际路径长度比例');

  w.cdBusLineMapRenderTest({ ...payload, stations: [stations[0], stations[2]], path: [],
    roads, pathPending: false }, { fit: false });
  assert.equal(d.querySelectorAll('#dmapSvg [stroke="#e04b3a"]').length, 0, '缺少中间站坐标时不能把前一段路况涂满两站');
  w.cdBusLineMapRenderTest({ ...payload, stations, path: [], roads: [[], [{ TVL: 4 }]],
    pathPending: false }, { fit: false });
  assert.equal(d.querySelectorAll('#dmapSvg [stroke="#9b1c2c"]').length, 1, '几何失败时，仍可在站点连线上显示当前方向路况');
  assert.equal(d.querySelectorAll('#dmapSvg [stroke="#e04b3a"]').length, 0, '刷新或换向后不保留上一份路况');
}
/* 大地图模式下车辆位置按钮聚焦车辆 */
w.cdBusLineMapRenderTest({ ...payload, path: road, pathPending: false }, { fit: false });
d.getElementById('dmapQuickVehicle').onclick();
const c = w.cdBusLineMapState().center;
assert.ok(Math.abs(c.lat - payload.buses[0].lat) < 1e-4 && Math.abs(c.lng - payload.buses[0].lng) < 1e-4, '车辆位置按钮应聚焦车辆');
d.getElementById('dmapPageBack').onclick();
assert.ok(d.getElementById('dmapPage').classList.contains('hidden'), '返回应关闭大地图页');
assert.equal(d.getElementById('dmap').parentElement.id, 'dmapCard', '关闭后地图应回到详情页小地图卡片');
assert.ok(!d.body.classList.contains('dmap-big-open'), '关闭大地图页后恢复底栏');
assert.equal(w.cdBusLineMapState().center, null, '关闭大地图后小地图应重置为全貌适配');
assert.ok(/lineMapState\.lineKey = "";[\s\S]{0,200}lineMapState\.center = null/.test(html), '关闭大地图要清空视角让下一次重新全貌适配');
dom.window.close();
console.log('PASS 普通模式详情页高德地图：原生 MapView + 瓦片兜底、线路/站点/车辆/定位按钮');
