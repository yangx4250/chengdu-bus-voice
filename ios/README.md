# 公交来了 · iOS 版工程

这是 iOS 版 Xcode 工程源码。当前环境（Android 手机上的 Linux proot）**没有 Xcode / Swift 工具链**，无法在这里编译出 IPA。请在 Mac 上按下面步骤操作。

## 一、编译 IPA

1. 把整个 `ios/ChengduBus` 目录拷到 Mac。
2. 用 Xcode 打开 `ChengduBus.xcodeproj`。
3. 选中 target `ChengduBus` → Signing & Capabilities：
   - Team 选你的 Apple ID（个人免费账号即可，签名有效期 7 天）
   - Bundle Identifier 如被占用，改成唯一的，例如 `com.yourname.chengdubus`
4. 连接 iPhone，选设备，点 ▶ 运行；或直接 `Product → Archive` → Distribute → Save as Ad Hoc / Development IPA。

要求：Xcode 15+、iOS 15+、iPhone 真机（模拟器无法真正确认定位/推送行为，但界面可预览）。

## 二、工程结构

```
ChengduBus/
├── ChengduBus.xcodeproj/   Xcode 工程
├── Info.plist              应用配置（名称、定位权限、ATS）
└── ChengduBus/
    ├── AppDelegate.{h,m}   应用生命周期
    ├── SceneDelegate.{h,m} 场景生命周期
    ├── ViewController.{h,m} 核心：WKWebView + JS 桥接 + 网络请求
    ├── www/
    │   ├── index.html      主界面（直接复用 Android 版单文件 UI）
    │   ├── ios-bridge.js   iOS JS 桥接适配层
    │   └── guide/          使用说明配图
    └── Assets.xcassets/     AppIcon
```

## 三、JS 桥接原理

页面 JS 只认 `window.AndroidBus`，且同步调用（Android `addJavascriptInterface` 的能力）。WKWebView 没有同步桥接，所以：

1. `WKUserScript` 在页面加载前注入 `ios-bridge.js`；
2. 同步方法（`appInfo`/`status`/`location`…）从预注入的 `window.__IOS_SYNC__` 读；
3. `rpc` 走 `start/poll` 任务表：`start` 建任务并 `postMessage` 给原生，原生异步请求完成后调用 `window.__cdBusResolve(taskId, json)` 回填，`poll` 读出后一次性交付；
4. 无返回值动作（`speak`/`setView`/`openApp`…）直接 `postMessage`。

详见 `ios-bridge-contract.md`（桥接契约完整清单）。

## 四、网络接口

与 Android 版一致：

- 车来了：`https://web.chelaile.net.cn/api/bus/`、`/api/transfer/`
  - 签名 `MD5(按序拼接 "k"="v" + SALT)`，`SALT=qwihrnbtmj`
  - 部分响应有 `**YGKJ` 广告前缀 + AES-256-ECB 加密（`encryptResult`）
- 成都地铁：`https://app.cdmetro.chengdurail.cn/op/`，明文 JSON

## 五、已知限制

- iOS 没有 Android 的前台服务/锁屏常驻能力：盯站、下车提醒、后台心跳只在前台生效；本地通知可在后续版本补上。
- 语音合成用系统 `AVSpeechSynthesizer`，与 Android 音色不同。
- 应用内更新（下载安装 APK）在 iOS 不适用，相关按钮无动作。
