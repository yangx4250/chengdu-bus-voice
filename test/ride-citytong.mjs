import fs from 'node:fs';
import assert from 'node:assert/strict';

/* 乘车码「城市通」（微信小程序，同程 17u.cn）：
   用微信明文 URL Scheme 拉起（小程序方在 MP 平台声明后，第三方可自行拼
   weixin://dl/business/?appid=..&path=..&env_version=release）。
   appId wx624dc2cce62f7008，首页 pages/index/index（用户 HAR 里 pageview 确认）。 */

const bridge = fs.readFileSync(new URL('../app/src/com/chengdu/bus/BusBridge.java', import.meta.url), 'utf8');
const manifest = fs.readFileSync(new URL('../app/AndroidManifest.xml', import.meta.url), 'utf8');
const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');

assert.ok(/wx624dc2cce62f7008/.test(bridge), 'BusBridge 缺城市通 appId');
assert.ok(/weixin:\/\/dl\/business\/\?appid=wx624dc2cce62f7008&path=pages\/index\/index&env_version=release/.test(bridge),
  '城市通明文 URL Scheme 不对');
assert.ok(/WECHAT_PKG\.equals\(target\)/.test(bridge), 'openApp 没有微信分支');
assert.ok(/viewUri\(CITYTONG_URI, WECHAT_PKG\)/.test(bridge), '微信分支没用 viewUri 拉起小程序');
assert.ok(/城市通小程序深链失败/.test(bridge), '微信分支缺失败兜底');
assert.ok(/未安装微信/.test(bridge), '微信分支缺「未安装微信」提示');

assert.ok(/<package android:name="com\.tencent\.mm" \/>/.test(manifest), 'Manifest queries 缺微信包名');
assert.ok(/<data android:scheme="weixin" \/>/.test(manifest), 'Manifest queries 缺 weixin scheme');

assert.ok(/id: "cst",\s*label: "城市通乘车码"/.test(html), 'RIDE_OPTS 缺城市通');
assert.ok(/pkg: "com\.tencent\.mm"/.test(html), '城市通 pkg 不对');
assert.ok(/<option value="cst">城市通（微信）<\/option>/.test(html), '设置里缺城市通选项');
assert.ok(/\.ride-opt \.b-cst/.test(html), '缺城市通徽标样式');

console.log('PASS 城市通乘车码：微信明文 URL Scheme 跳转（appId wx624dc2cce62f7008 / pages/index/index）');
