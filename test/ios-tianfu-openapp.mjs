import fs from 'node:fs';
import assert from 'node:assert/strict';
import vm from 'node:vm';

const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const bridgeSrc = read('ios/ChengduBus/ChengduBus/www/ios-bridge.js');
const native = read('ios/ChengduBus/ChengduBus/ViewController.m');
const page = read('app/assets/index.html');
const www = read('ios/ChengduBus/ChengduBus/www/index.html');
const plist = read('ios/ChengduBus/Info.plist');

/* --- 桥接层：openApp 必须是同步返回值，且不在 void 列表 --- */
let posted = [];
const sandbox = { window: {}, console };
sandbox.window.window = sandbox.window;
sandbox.window.__IOS_SYNC__ = {};
sandbox.window.webkit = { messageHandlers: { cdBus: { postMessage(s) { posted.push(JSON.parse(s)); } } } };
vm.createContext(sandbox);
vm.runInContext(bridgeSrc, sandbox);
const bridge = sandbox.window.AndroidBus;

assert.equal(typeof bridge.openApp('com.chinarainbow.tft'), 'string',
  'openApp 必须同步返回 JSON 字符串（页面会 JSON.parse）');
const tft = JSON.parse(bridge.openApp('com.chinarainbow.tft'));
assert.equal(tft.ok, true);
assert.equal(tft.pending, true, 'iOS 打开是异步的，应先回 pending');
const sent = posted[posted.length - 1];
assert.equal(sent.method, 'openApp', '要真的把 openApp 发给原生');
assert.equal(sent.args, 'com.chinarainbow.tft', '安卓包名要透传给原生做映射');

assert.equal(JSON.parse(bridge.openApp('')).ok, false, '空包名要报错');

/* 其它 void 方法仍保持无返回 */
assert.equal(bridge.speak('x'), undefined, 'speak 仍是无返回值动作');

/* --- 页面：支持原生回调更新提示 --- */
assert.ok(/cdBusAppOpenResult/.test(page), '页面要有原生回调入口');
assert.ok(/cdBusAppOpenResult/.test(www), 'iOS 内置页面要同步这份回调');
assert.ok(/pending/.test(page), '页面要识别 pending 状态');

/* --- 原生：实现天府通映射、scheme 尝试与 App Store 兜底 --- */
assert.ok(/com\.chinarainbow\.tft/.test(native), '原生要把安卓包名映射到 iOS 天府通');
assert.ok(/apps\.apple\.com\/cn\/app\/id1358566958/.test(native), '未安装时要跳天府通 App Store 页');
assert.ok(/cdBusAppOpenResult/.test(native), '原生打开后要回调页面');
assert.ok(/openURL:u options:@\{\} completionHandler:/.test(native),
  '必须用 openURL 的 completion 判断是否真的打开（canOpenURL 受白名单限制会误判）');
assert.ok(/itms-apps:\/\//.test(native), '未安装时优先用 itms-apps 直接进 App Store');
for (const s of ['tftApp://', 'tianfutong://', 'cdtft://cdtft.cn/Tft/TFTQR']) {
  assert.ok(native.includes(s), '原生要尝试 scheme ' + s);
}

/* --- Info.plist：声明查询白名单 --- */
for (const s of ['tftApp', 'cdtft', 'tianfutong']) {
  assert.ok(new RegExp('<string>' + s + '</string>').test(plist), 'LSApplicationQueriesSchemes 缺少 ' + s);
}

console.log('PASS iOS 天府通乘车码：openApp 同步返回、原生三档跳转、未安装跳 App Store');
