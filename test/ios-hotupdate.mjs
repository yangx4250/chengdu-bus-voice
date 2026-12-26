import fs from 'node:fs';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import vm from 'node:vm';

const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const native = read('ios/ChengduBus/ChengduBus/HotUpdate.m');
const vc = read('ios/ChengduBus/ChengduBus/ViewController.m');
const bridgeSrc = read('ios/ChengduBus/ChengduBus/www/ios-bridge.js');
const pbx = read('ios/ChengduBus/ChengduBus.xcodeproj/project.pbxproj');
const codemagic = read('codemagic.yaml');
const gitignore = read('.gitignore');
const plist = read('ios/ChengduBus/Info.plist');

/* 原生：协议与安卓同源（同一清单地址、HMAC 验签、SHA-256、AES-256-CBC、版本单调） */
assert.ok(native.includes('https://gitee.com/yangxiao436426/chengdu-bus-voice/raw/main/hotupdate/manifest.json'),
  'iOS 清单地址要和安卓一致');
assert.ok(/CCHmac\(kCCHmacAlgSHA256/.test(native), '缺少清单 HMAC-SHA256 验签');
assert.ok(/CC_SHA256\(/.test(native), '缺少 bundle SHA-256 校验');
assert.ok(/CCCrypt\(kCCDecrypt, kCCAlgorithmAES, kCCOptionPKCS7Padding/.test(native), '缺少 AES-256-CBC 解密');
assert.ok(/version <= local/.test(native), '缺少版本单调递增校验');
assert.ok(/minCode/.test(native) && /CFBundleVersion/.test(native), '缺少 minCode 与 CFBundleVersion 处理');
assert.ok(/pathForResource:@"hotupdate" ofType:@"key"/.test(native), '要从 app bundle 读取 hotupdate.key');
assert.ok(!/aesKey\s*=\s*@"/.test(native), '密钥不能硬编码在源码里');

/* ViewController：启动静默应用、页面加载注入、页面主动触发 */
assert.ok(/#import "HotUpdate\.h"/.test(vc), 'ViewController 要引入 HotUpdate');
assert.ok(/autoApplyWithInjector:/.test(vc), '启动要静默检查热更新');
assert.ok(/injectLocalHotUpdate/.test(vc) && /didFinishNavigation[\s\S]{0,300}injectLocalHotUpdate/.test(vc),
  '页面加载完成后要注入缓存的热更 JS');
assert.ok(/hotUpdateCheck/.test(vc) && /applySyncResultWithInjector:/.test(vc), '缺少页面主动触发热更新的原生处理');
assert.ok(/hotUpdateVersion:%d/.test(vc), '预热脚本要注入本地热更版本号');

/* Xcode 工程与构建：HotUpdate.m 参与编译，hotupdate.key 打进 bundle 且不进 git */
assert.ok(pbx.includes('HotUpdate.m in Sources'), 'HotUpdate.m 没加入 Sources');
assert.ok(pbx.includes('hotupdate.key in Resources'), 'hotupdate.key 没加入 Resources');
assert.ok(gitignore.includes('ios/**/hotupdate.key'), '.gitignore 要排除 iOS 热更新密钥');
assert.ok(codemagic.includes('HOTUPDATE_KEY_BASE64'), 'Codemagic 需要从环境变量注入热更新密钥');
assert.ok(!fs.existsSync(new URL('../ios/ChengduBus/ChengduBus/hotupdate.key', import.meta.url)),
  '仓库里不能存在明文 hotupdate.key');

/* 桥接：与安卓同名方法，并保持相同的轮询语义 */
const window = {
  __IOS_SYNC__: { hotUpdateVersion: 9 },
  webkit: { messageHandlers: { cdBus: { postMessage(msg) { posted.push(JSON.parse(msg)); } } } },
};
const posted = [];
window.window = window;
const sandbox = { window, console };
vm.createContext(sandbox);
vm.runInContext(bridgeSrc, sandbox);
const bridge = sandbox.window.AndroidBus;
assert.equal(bridge.hotUpdateVersion(), 9, '桥接要读预注入的热更版本号');
bridge.hotUpdateCheck();
assert.equal(posted.at(-1).method, 'hotUpdateCheck', 'hotUpdateCheck 要通知原生');
assert.equal(JSON.parse(bridge.hotUpdatePoll()).state, 'checking', '调用后应处于 checking');
sandbox.window.__cdBusHotUpdateResult('applied', { version: 10, size: 123 });
assert.deepEqual(JSON.parse(bridge.hotUpdatePoll()), { state: 'applied', data: { version: 10, size: 123 } });
assert.equal(JSON.parse(bridge.hotUpdatePoll()).state, '', '终态只交付一次');
sandbox.window.__cdBusHotUpdateVersion(10);
assert.equal(bridge.hotUpdateVersion(), 10, '应用后版本号要能更新');

/* 用真实线上 bundle 跑一遍与 iOS 原生相同的验证/解密算法 */
const keyLines = fs.readFileSync(new URL('../keystore/hotupdate.key', import.meta.url), 'utf8')
  .split(/\r?\n/).map(s => s.trim()).filter(Boolean);
assert.equal(keyLines.length >= 2, true);
const manifest = JSON.parse(read('hotupdate/manifest.json'));
const bundle = fs.readFileSync(new URL('../hotupdate/bundle-' + manifest.version + '.bin', import.meta.url));
assert.equal(crypto.createHash('sha256').update(bundle).digest('hex'), manifest.sha256, 'bundle SHA-256 应与清单一致');
const payload = `${manifest.version}|${manifest.minCode}|${manifest.url}|${manifest.sha256}`;
const sig = crypto.createHmac('sha256', Buffer.from(keyLines[1], 'utf8')).update(payload).digest('base64');
assert.equal(sig, manifest.signature, '清单 HMAC 签名应能用同一把 HMAC 密钥验证');
const decipher = crypto.createDecipheriv('aes-256-cbc', Buffer.from(keyLines[0], 'utf8'), bundle.subarray(0, 16));
const plain = Buffer.concat([decipher.update(bundle.subarray(16)), decipher.final()]).toString('utf8');
assert.ok(plain.includes('__cdBusLightThemeV8'), 'AES-256-CBC 应能用同一把 AES 密钥解出旧补丁');
assert.ok(plain.includes('__cdBusBusTimesV12'), 'v12 取消小字体时间补丁应包含在 bundle 里');
assert.ok(plain.includes('__cdBusHomeNearbyHotfixV13'), 'v13 首页 nearby 重试补丁应包含在 bundle 里');
assert.ok(plain.includes('__cdBusTransferTagsV14'), 'v14 换乘标签补丁应包含在 bundle 里');
assert.ok(plain.includes('__cdBusSelectedBusTimesHotfixV15'), 'v15 选中车辆时间补丁应包含在 bundle 里');
assert.ok(plain.includes('__cdBusV16Hotfix'), 'v16 车标/最近徽标补丁应包含在 bundle 里');
assert.ok(plain.includes('__cdBusSearchExpandHotfixV17'), 'v17 搜索展开补丁应包含在 bundle 里');
assert.ok(plain.includes('__cdBusNavModalShadowHotfixV18'), 'v18 导航弹窗去阴影补丁应包含在 bundle 里');
assert.ok(plain.includes('__cdBusHomeTopFadeHotfixV19'), 'v19 首页渐变留白补丁应包含在 bundle 里');
assert.ok(plain.includes('__cdBusHomeSpacingHotfixV20'), 'v20 首页留白补丁应包含在 bundle 里');
assert.ok(plain.includes('__cdBusFontFlatHotfixV20'), 'v20 字体/浮雕补丁应包含在 bundle 里');
assert.ok(plain.includes('__cdBusFontShadowNoneHotfixV21'), '最新的 v21 彻底去字体阴影补丁应包含在 bundle 里');
assert.ok(plain.includes('__cdBusUpdateNotesScrollHotfixV23'), 'v23 更新日志完整显示并可滚动补丁应包含在 bundle 里');
assert.ok(plain.includes('__cdBusUpdateNotesScrollLockHotfixV24'), 'v24 更新弹窗滚动锁补丁应包含在 bundle 里');
assert.ok(plain.includes('__cdBusUpdateNotesIndependentScrollHotfixV25'), 'v25 更新弹窗手势隔离补丁应包含在 bundle 里');
assert.ok(!plain.includes('__cdBusBusTimesV10'), '已取消的 v10 多车时间补丁不应再包含在最新 bundle 里');
assert.ok(!plain.includes('__cdBusBusTimesV11'), '已取消的 v11 样式补丁不应再包含在最新 bundle 里');

/* iOS 构建号要高于线上 manifest 的 minCode，热更才能被接受 */
const build = Number((/<key>CFBundleVersion<\/key><string>(\d+)<\/string>/.exec(plist) || [])[1]);
assert.ok(build >= manifest.minCode, 'iOS 构建号必须 >= manifest.minCode');

console.log('PASS iOS 加密热更新：同清单/同密钥/同协议，原生注入、桥接接口与真实 bundle 解密校验通过');
