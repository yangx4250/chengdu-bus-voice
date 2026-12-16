import fs from 'node:fs';
import assert from 'node:assert/strict';
import vm from 'node:vm';

const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const bridgeSrc = read('ios/ChengduBus/ChengduBus/www/ios-bridge.js');
const native = read('ios/ChengduBus/ChengduBus/ViewController.m');
const plist = read('ios/ChengduBus/Info.plist');

/* 模拟 iOS 注入：系统地图（geo）+ 高德地图已安装 */
const sync = {
  navApps: JSON.stringify({
    apps: [
      { id: 'geo', label: '系统地图', pkg: 'com.apple.Maps' },
      { id: 'amap', label: '高德地图', pkg: 'com.autonavi.amap' },
    ],
    fallback: false,
  }),
};
let posted = [];
const sandbox = { window: {}, console };
sandbox.window.window = sandbox.window;
sandbox.window.__IOS_SYNC__ = sync;
sandbox.window.webkit = { messageHandlers: { cdBus: { postMessage(s) { posted.push(JSON.parse(s)); } } } };
vm.createContext(sandbox);
vm.runInContext(bridgeSrc, sandbox);
const bridge = sandbox.window.AndroidBus;

const appList = JSON.parse(bridge.navApps());
assert.ok(Array.isArray(appList.apps) && appList.apps.length >= 2, 'navApps 要返回已安装地图列表');
assert.ok(appList.apps.some(a => a.id === 'geo'), '系统地图必须始终可用');

/* 选定高德：同步返回结果里要有正确的 label / app / 步行模式 / 距离 */
const r1 = JSON.parse(bridge.navigateTarget(JSON.stringify({
  appId: 'amap', lat: 30.672, lng: 104.071, name: '宽窄巷子',
  coordType: 'wgs84', fromLat: 30.65, fromLng: 104.06,
})));
assert.equal(r1.ok, true);
assert.equal(r1.app, 'amap');
assert.equal(r1.label, '高德地图');
assert.equal(r1.mode, 'walk');
assert.ok(r1.distance >= 0, '有起点时应返回距离');
let last = posted[posted.length - 1];
assert.equal(last.method, 'navigate');
assert.equal(last.args.appId, 'amap');
assert.equal(last.args.lat, 30.672);
assert.equal(last.args.lng, 104.071);
assert.equal(last.args.coordType, 'wgs84');

/* 系统地图：页面传 appId=""（geo 按钮会把 id 转成空）要回退到 geo */
const r2 = JSON.parse(bridge.navigateTarget(JSON.stringify({
  appId: '', lat: 30.672, lng: 104.071, name: '站',
})));
assert.equal(r2.ok, true);
assert.equal(r2.app, 'geo');
assert.equal(r2.label, '系统地图');
assert.equal(posted[posted.length - 1].args.appId, 'geo');

/* 选了一个没装/未知的 App：回退系统地图，不能卡死 */
const r3 = JSON.parse(bridge.navigateTarget(JSON.stringify({
  appId: 'baidu', lat: 30.672, lng: 104.071, name: '站',
})));
assert.equal(r3.ok, true);
assert.equal(r3.app, 'geo');

/* 无坐标只搜索：mode=search，交给系统地图按名字搜索 */
const r4 = JSON.parse(bridge.navigateTarget(JSON.stringify({
  appId: 'amap', searchOnly: true, query: '宽窄巷子',
})));
assert.equal(r4.ok, true);
assert.equal(r4.mode, 'search');
assert.equal(r4.label, '系统地图');
last = posted[posted.length - 1];
assert.equal(last.args.searchOnly, true);
assert.equal(last.args.query, '宽窄巷子');

/* 非法坐标要报错，不能打开错地方 */
for (const p of [{ lat: 0, lng: 0 }, { lat: 999, lng: 104 }, { lat: 30 }]) {
  const r = JSON.parse(bridge.navigateTarget(JSON.stringify(p)));
  assert.equal(r.ok, false, JSON.stringify(p));
}

/* 旧 navigate 入口仍然可用 */
const r5 = JSON.parse(bridge.navigate('amap', 30.672, 104.071, '站', 30.65, 104.06));
assert.equal(r5.ok, true);
assert.equal(r5.label, '高德地图');
assert.ok(r5.distance >= 0);

/* 原生必须实现各家 scheme，且按坐标系换算 */
for (const scheme of ['iosamap://route/plan', 'baidumap://map/direction', 'qqmap://map/routeplan',
                      'comgooglemaps://', 'petalmaps://navigation', 'maps.apple.com/?daddr']) {
  assert.ok(native.includes(scheme), '原生缺少导航地址 ' + scheme);
}
assert.ok(/CDGcjToWgs/.test(native), '要支持 GCJ-02 输入转回 WGS84');
assert.ok(/CDWgsToBd/.test(native), '百度要用 BD-09');
assert.ok(/handleNavigateAction/.test(native), '原生要处理 navigate 动作');
assert.ok(/openNavigationURL/.test(native), '第三方 App 打不开要能退回系统地图');
assert.ok(/navAppsJSON/.test(native) && /navApps:'%@'/.test(native), '预注入的 navApps 要来自真实探测');

/* Info.plist 要有地图 App 的查询白名单，否则 canOpenURL 永远 false */
for (const s of ['iosamap', 'baidumap', 'qqmap', 'comgooglemaps', 'petalmaps']) {
  assert.ok(plist.includes('<string>' + s + '</string>'), 'LSApplicationQueriesSchemes 缺少 ' + s);
}

console.log('PASS iOS 导航：已装地图列表、多 App 跳转、坐标系转换、无坐标搜索与失败兜底');
