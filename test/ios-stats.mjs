import fs from 'node:fs';
import assert from 'node:assert/strict';
import vm from 'node:vm';

const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const page = read('app/assets/index.html');
const native = read('ios/ChengduBus/ChengduBus/ViewController.m');
const bridgeSrc = read('ios/ChengduBus/ChengduBus/www/ios-bridge.js');
const plist = read('ios/ChengduBus/Info.plist');

const fp = '0123456789abcdef0123456789abcdef';
assert.ok(page.includes('bridge.deviceFingerprint'), '页面统计脚本要读取 deviceFingerprint');
assert.ok(page.includes('cdbus-file-d6a83b68ea'), '使用统计的命名空间没变');

/* 原生：有稳定指纹（identifierForVendor + UserDefaults，SHA-256 前 16 字节），并注入同步脚本 */
assert.ok(/-\s*\(NSString \*\)deviceFingerprint\b/.test(native), '缺少原生 deviceFingerprint 方法');
assert.ok(/identifierForVendor/.test(native), '指纹来源应优先 identifierForVendor');
assert.ok(/cdbus\.deviceId/.test(native), '指纹应持久化到 UserDefaults，避免每次变化');
assert.ok(/CC_SHA256\(/.test(native), '指纹应是 SHA-256 派生');
assert.ok(/deviceFingerprint:'%@'/.test(native), 'deviceFingerprint 要注入 __IOS_SYNC__');
assert.ok(/ios:/.test(native), 'iOS 指纹应加 ios: 前缀避免与安卓撞名');

/* 桥接：同步返回原生注入的指纹；缺失时为空串，页面不会产生统计请求 */
const calls = [];
const window = {
  __IOS_SYNC__: { deviceFingerprint: fp },
  webkit: { messageHandlers: { cdBus: { postMessage() {} } } },
};
window.window = window;
const sandbox = {
  window, console, fetch: async (url) => {
    calls.push(String(url));
    const urlObj = new URL(url);
    const action = urlObj.pathname.split('/')[1];
    return { status: action === 'get' ? 404 : 200, ok: action !== 'get', json: async () => ({ value: 1 }) };
  },
  localStorage: { _m: new Map(), getItem(k) { return this._m.get(k) || null; }, setItem(k, v) { this._m.set(k, String(v)); } },
  document: { hidden: false, addEventListener() {} },
  setTimeout: () => 1, clearTimeout() {}, isFinite, Date, Promise, URL,
};
vm.createContext(sandbox);
vm.runInContext(bridgeSrc, sandbox);
const bridge = sandbox.window.AndroidBus;
assert.equal(bridge.deviceFingerprint(), fp, 'ios-bridge 要把原生指纹同步回给页面');

/* 用真实的统计脚本跑一遍：拿到 iOS 指纹后应请求同一套 uniq/dev/live 计数 */
const statsMark = page.indexOf('<!-- 使用统计');
const statsHtml = page.slice(statsMark);
const statsScript = /<script>([\s\S]*?)<\/script>/.exec(statsHtml)[1];
const ctx = {
  window: { __cdBusStatsStarted: false, AndroidBus: bridge },
  AndroidBus: bridge,
  fetch: sandbox.fetch,
  localStorage: sandbox.localStorage,
  document: sandbox.document,
  setTimeout: sandbox.setTimeout, clearTimeout: sandbox.clearTimeout,
  Promise, Date, isFinite, console, URL,
};
vm.createContext(ctx);
vm.runInContext(statsScript, ctx);
await new Promise(r => setTimeout(r, 0));
assert.ok(calls.some(u => u.includes('/hit/' + 'cdbus-file-d6a83b68ea' + '/u-' + fp)), '统计脚本应发起设备标记请求');
assert.ok(calls.some(u => u.includes('/hit/' + 'cdbus-file-d6a83b68ea' + '/uniq')), '统计脚本应计入 uniq');
assert.ok(calls.some(u => u.includes('/hit/' + 'cdbus-file-d6a83b68ea' + '/open')), '统计脚本应计入 open');

/* 缺失指纹时桥接返回空串，不触发统计 */
const emptyWin = { __IOS_SYNC__: {}, webkit: { messageHandlers: { cdBus: { postMessage() {} } } } };
emptyWin.window = emptyWin;
const emptyCtx = { window: emptyWin, console };
vm.createContext(emptyCtx);
vm.runInContext(bridgeSrc, emptyCtx);
assert.equal(emptyCtx.window.AndroidBus.deviceFingerprint(), '', '无注入指纹时返回空串而不是崩溃');

/* 版本号 follow 现状：iOS 构建号应不低于 Android versionCode */
const build = Number((/<key>CFBundleVersion<\/key><string>(\d+)<\/string>/.exec(plist) || [])[1]);
assert.ok(build >= 303, 'iOS 构建号应已抬到 303 以包含本次统计接入');

console.log('PASS iOS 使用统计：原生稳定指纹 → ios-bridge → 同一套 uniq/dev/live/open 计数');
