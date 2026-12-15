import fs from 'node:fs';
import assert from 'node:assert/strict';
import vm from 'node:vm';

const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const app = read('app/assets/index.html');
const www = 'ios/ChengduBus/ChengduBus/www/';
assert.equal(read(www + 'index.html'), app, 'iOS 内置 index.html 必须与最新 Android 页面一致');
for (const f of ['tabbar-motion.js', 'yibin-art.js']) {
  assert.equal(read(www + f), read('app/assets/' + f), `iOS 内置 ${f} 必须同步最新版本`);
}
for (const f of ['mplus-rounded-title.ttf', 'OFL-mplus-rounded.txt']) {
  assert.ok(fs.existsSync(new URL('../' + www + 'fonts/' + f, import.meta.url)), '缺少字体文件 ' + f);
}

const pbx = read('ios/ChengduBus/ChengduBus.xcodeproj/project.pbxproj');
for (const f of ['index.html', 'ios-bridge.js', 'yibin-art.js', 'tabbar-motion.js', 'fonts', 'guide']) {
  assert.ok(pbx.includes(f + ' in Resources'), 'Xcode Resources 没打包 ' + f);
}
const scheme = read('ios/ChengduBus/ChengduBus.xcodeproj/xcshareddata/xcschemes/ChengduBus.xcscheme');
assert.ok(scheme.includes('BlueprintIdentifier = "B1F000050000000000000001"'), '共享 scheme 目标 ID 不对');

const plist = read('ios/ChengduBus/Info.plist');
const manifest = read('app/AndroidManifest.xml');
const ver = /android:versionName="([^"]+)"/.exec(manifest)[1];
const code = /android:versionCode="(\d+)"/.exec(manifest)[1];
assert.ok(plist.includes('<key>CFBundleShortVersionString</key><string>' + ver + '</string>'), 'iOS 版本号未同步 Android');
assert.ok(plist.includes('<key>CFBundleVersion</key><string>' + code + '</string>'), 'iOS 构建号未同步 Android');
assert.ok(pbx.includes('MARKETING_VERSION = ' + ver + ';') && pbx.includes('CURRENT_PROJECT_VERSION = ' + code + ';'),
  'Xcode 工程的版本设置未同步');

/* ios-bridge：更新轮询要能结束，导航要同步返回可解析结果 */
let posted = [];
const sandbox = { window: {}, console };
sandbox.window.window = sandbox.window;
sandbox.window.__IOS_SYNC__ = {};
sandbox.window.webkit = { messageHandlers: { cdBus: { postMessage(s) { posted.push(JSON.parse(s)); } } } };
vm.createContext(sandbox);
vm.runInContext(read(www + 'ios-bridge.js'), sandbox);
const bridge = sandbox.window.AndroidBus;
const poll = JSON.parse(bridge.updatePoll());
assert.equal(poll.state, 'checked');
assert.equal(poll.data.hasUpdate, false);
const nav = JSON.parse(bridge.navigate('', 30.6, 104.1, '宽窄巷子', null, null));
assert.equal(nav.ok, true);
assert.equal(nav.mode, 'walk');
const last = posted[posted.length - 1];
assert.equal(last.method, 'navigate');
assert.equal(last.args.lat, 30.6);
assert.equal(last.args.lng, 104.1);

console.log('PASS iOS 内置页面/脚本/字体已同步最新版，版本号、资源打包与桥接兼容');
