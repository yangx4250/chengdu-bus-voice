import fs from 'node:fs';
import assert from 'node:assert/strict';
import { JSDOM, VirtualConsole } from 'jsdom';

const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
const calls = [];
const bridge = {
  start() { return 't0'; },
  poll() { return '{"state":"error","error":"offline"}'; },
  status() { return '{}'; },
  backend() { return 'none'; },
  setView() {},
  note() {},
  speak() {},
  detailMapRect(j) { calls.push(['rect', j]); },
  detailMapUpdate(j) { calls.push(['update', j]); },
  detailMapHide() { calls.push(['hide']); },
  detailMapBackdrop(v) { calls.push(['backdrop', v]); },
  detailMapZoom(d) { calls.push(['zoom', d]); },
  detailMapFocusPoint(j) { calls.push(['focus', j]); },
  detailMapFocusVehicle() { calls.push(['vehicle']); },
};
const dom = new JSDOM(html, {
  runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://local/',
  virtualConsole: new VirtualConsole(),
  beforeParse(w) { w.AndroidBus = bridge; },
});
try {
  await new Promise((r) => setTimeout(r, 300));
  const w = dom.window, d = w.document;
  const box = (l, t, rr, b) => ({ left: l, top: t, right: rr, bottom: b, width: rr - l, height: b - t });
  d.getElementById('dmap').getBoundingClientRect = () => box(0, 0, 390, 844);
  d.getElementById('dmapBigWrap').getBoundingClientRect = () => box(0, 0, 390, 844);
  d.querySelector('#dmapPage .dmap-page-head').getBoundingClientRect = () => box(0, 0, 390, 120);
  d.getElementById('dmapBusCard').getBoundingClientRect = () => box(0, 560, 390, 844);
  d.getElementById('dmapQuick').getBoundingClientRect = () => box(330, 300, 378, 530);
  const sts = [
    { order: 1, name: '起点', lat: 30.57, lng: 114.00, stationId: '1' },
    { order: 2, name: '终点', lat: 30.58, lng: 114.01, stationId: '2' },
  ];
  w.cdBusSetLineView({ lineId: 'L1', routeDirId: 'L1', name: '测试线', startSn: '起点', endSn: '终点', stations: sts });
  w.cdBusSetStation(sts[0]);
  w.cdBusSetFix({ lat: 30.57, lng: 114.00 });
  w.cdBusDetailMapTapped();
  await new Promise((r) => setTimeout(r, 30));
  const rectCall = calls.find((c) => c[0] === 'rect');
  assert.ok(rectCall, '打开大地图应传原生地图矩形');
  const rect = JSON.parse(rectCall[1]);
  assert.equal(rect.fullscreen, true, '原生大地图要铺满全屏');
  assert.equal(rect.touchTop, 120, '触控区应避开顶部标题栏');
  assert.equal(rect.touchBottom, 560, '触控区应避开底部车辆信息卡');
  assert.equal(rect.quickLeft, 330, '触控区应避开右侧快捷按钮');
  assert.ok(calls.some((c) => c[0] === 'update'), '打开大地图应把线路/车辆数据传给原生地图');
  assert.equal(d.body.classList.contains('dmap-big-open'), true, '大地图页应打开');
  assert.equal(d.getElementById('dmapBusCard').classList.contains('hidden'), false, '车辆信息卡不能被去掉');
  w.cdBusDetailMapLoaded();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(d.documentElement.classList.contains('dmap-native'), true, '地图加载后应透明页面露出原生矢量底图');
  assert.ok(calls.some((c) => c[0] === 'backdrop' && c[1] === true), '应通知原生 WebView 透明');
  assert.ok(calls.some((c) => c[0] === 'update' && String(c[1]).includes('起点')), '原生地图数据要包含线路站点');
  const zoomCall = calls.length;
  d.getElementById('dmapQuickZoomIn').onclick();
  assert.ok(calls.slice(zoomCall).some((c) => c[0] === 'zoom' && c[1] === 1), '放大按钮应调用原生地图缩放');
  d.getElementById('dmapPageBack').onclick();
  assert.equal(d.documentElement.classList.contains('dmap-native'), false, '退出大地图应恢复页面背景');
  assert.ok(calls.some((c) => c[0] === 'backdrop' && c[1] === false), '退出大地图应恢复 WebView 背景');
  assert.ok(calls.some((c) => c[0] === 'hide'), '退出大地图应隐藏原生地图');
  console.log('PASS 大地图原生矢量底图：全屏铺底、触控避开标题/车辆卡/按钮、WebView 透明可恢复');
} finally {
  dom.window.close();
}
