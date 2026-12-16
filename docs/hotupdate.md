# 加密热更新（下版本入口）

UI 全在 `assets/index.html` 里，过去改一行 JS 都要发整包 APK/ipa。这个版本加了一条加密热更新通道：
App 启动时静默检查远端清单，有新版就下载 → 验签 → 解密 → 注入 WebView 执行；页面也能主动触发。

Android（`app/src/com/chengdu/bus/HotUpdate.java`）和 iOS（`ios/ChengduBus/ChengduBus/HotUpdate.m`）
使用**同一份 `hotupdate/manifest.json`、同一个 bundle、同一对密钥**，协议完全一致：

- Android 的 `versionCode` 与 iOS 的 `CFBundleVersion` 都受 `minCode` 约束（当前 274，iOS 构建号 304）。
- 密钥注入：Android 由 `build-apk.sh` 把 `keystore/hotupdate.key` 放到 `assets/hotupdate.key`；
  iOS 本地 Xcode 构建放到 `ios/ChengduBus/ChengduBus/hotupdate.key`，Codemagic 用环境变量
  `HOTUPDATE_KEY_BASE64` 注入，均不进仓库。
- iOS 启动时在 `ViewController` 中静默应用，页面加载完成后注入缓存；
  三个桥接方法 `hotUpdateCheck` / `hotUpdatePoll` / `hotUpdateVersion` 与 Android 同接口。

> 说明：热更只能改 **JS/页面行为**，改不了 Java 层（新增桥方法、权限、原生逻辑仍需发版）。
> 老用户要能用上这个入口，需要先装一次带这个功能的版本（本次就是那个版本）。

## 一、密钥（最重要，务必保管好）

密钥**不写在源码、不进 git**，只放在两个地方：

| 位置 | 用途 |
|---|---|
| `keystore/hotupdate.key`（已 gitignore） | 本地打包时注入 assets、打包工具读取 |
| 下载目录 `公交来了-热更新密钥.key` | 给你离线保存的备份 |

文件格式（两行，各 32 字符）：

```
第一行：AES_KEY   （AES-256 密钥）
第二行：HMAC_KEY  （清单签名密钥）
```

- 丢了这份密钥 = 再也无法生成被 App 接受的热更包（已有用户手里的 App 也无法换密钥，除非发新版）。
- 泄露了 = 别人能伪造热更 JS。谁拿到都能给你的用户下发任意 JS，**等同于代码执行权**，当密码保管。
- `build-apk.sh` 打包时把密钥拷进 `assets/hotupdate.key`，打完立即删除，所以源码树和仓库里都搜不到明文。

## 二、生成热更包

准备一段 JS（只能改页面行为，例如打个补丁函数）：

```sh
# version 必须是递增整数，比已发布的大；minCode 是接受该热更的最低宿主 versionCode
python3 tools/make_hotupdate.py 2 patch.js \
  --out hotupdate/ \
  --url "https://你的域名/hotupdate/bundle-2.bin" \
  --min-code 273
```

产物：

- `hotupdate/bundle-2.bin` —— 加密后的 JS（`[16字节IV][AES-CBC密文]`）
- `hotupdate/manifest.json` —— 清单（版本号、直链、SHA-256、HMAC 签名）

把 `bundle-2.bin` 上传到 `--url` 指定的位置，把 `manifest.json` 放到 App 内的 `MANIFEST_URL`（在 `HotUpdate.java` 顶部，当前指向 Gitee 仓库的 `hotupdate/manifest.json`）。

## 三、安全模型（三层验证）

1. **清单 HMAC-SHA256 签名**：对 `version|minCode|url|sha256` 签名，没有密钥伪造不了清单。
2. **bundle SHA-256 校验**：哈希写在已签名的清单里，下载后比对，防传输替换。
3. **AES-256-CBC 内容加密**：bundle 是密文，拿走也读不懂、改不动。
4. **版本号单调递增**：只接受比本地新的版本，防回滚攻击。
5. **minCode 下限**：太老的宿主版本不接受，避免新 JS 调用老宿主不存在的能力。

四层里任何一层失败都放弃热更，绝不影响 App 正常运行。

## 四、页面主动触发（可选）

桥方法（都在 `window.AndroidBus` 上）：

| 方法 | 说明 |
|---|---|
| `hotUpdateCheck()` | 触发一次检查+下载+应用（异步） |
| `hotUpdatePoll()` | 拉结果：`{state, data}`，state 为 `checking/applied/idle/error` |
| `hotUpdateVersion()` | 本地已应用的热更版本号，0 表示没应用过 |

页面里可以这样：

```js
var bus = window.AndroidBus;
if (bus && bus.hotUpdateCheck) {
  bus.hotUpdateCheck();
  var t = setInterval(function () {
    var r = JSON.parse(bus.hotUpdatePoll());
    if (r.state === 'applied' || r.state === 'idle' || r.state === 'error') {
      clearInterval(t);
    }
  }, 500);
}
```

应用成功后新 JS 会被立刻注入执行；App 下次启动/页面重建时也会从本地缓存重新注入，所以是持久的。

## 五、验证过的链路

- Python 打包 → Python 复刻解密：验签、SHA-256、AES 解密全通过。
- Python 打包 → Java 复刻解密（`HotUpdate.java` 同款算法）：HMAC、AES 全通过。
- 打包产物：APK 内 `assets/hotupdate.key` 存在（运行时读），3 个热更桥方法都在 dex 里，签名指纹不变。
- 源码树 / git：`git grep` 搜不到明文密钥。
