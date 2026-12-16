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
    │   ├── index.html      主界面（直接复用 Android 版单文件 UI，当前同步到 3.1.0）
    │   ├── ios-bridge.js   iOS JS 桥接适配层
    │   ├── tabbar-motion.js 底栏气泡动效（与 Android 版同一份）
    │   ├── yibin-art.js     宜宾智轨线路/车辆处理（与 Android 版同一份）
    │   ├── fonts/           页面标题字体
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

## 六、Codemagic 云端构建（没有 Mac 时）

仓库根目录的 `codemagic.yaml` 已提供 **iOS 无签名 IPA** 工作流：

> 构建前需要在 Codemagic 的 Environment variables 里创建变量组 `hotupdate`，
> 并在组里添加 Secret `HOTUPDATE_KEY_BASE64`（内容为 `keystore/hotupdate.key` 的 base64 单行）。
> codemagic.yaml 已用 `environment.groups: [hotupdate]` 引入该组。构建会把它写到 app bundle 的
> `hotupdate.key`，供 iOS 加密热更新使用；不要把密钥提交到仓库。
> 本地 Xcode 构建则手动复制到 `ios/ChengduBus/ChengduBus/hotupdate.key`（已 gitignore）。

1. 在 Codemagic 里打开本项目，选择 `main` 分支，点「检查配置文件」。
2. 工作流选「iOS 无签名 IPA」，点开始构建。
3. 构建完成后在 Artifacts 下载 `gongjiao_laile.ipa`。

注意：
- 无签名 IPA **不能直接安装到 iPhone**，需要 Sideloadly / AltStore / 爱思助手等工具用 Apple ID 或证书再签名。
- iOS 已接入与安卓同一份加密热更新清单和密钥：启动时静默检查 `hotupdate/manifest.json`，验签、解密、注入 WKWebView；
  页面也可通过 `hotUpdateCheck()/hotUpdatePoll()/hotUpdateVersion()` 主动触发。
- 想直接得到可安装的签名 IPA，需要付费的 Apple Developer Program 账号：在 Codemagic 配置 App Store Connect API Key、证书和描述文件后再加签名工作流。
- 免费 Apple ID 只能用 Mac + Xcode 连真机运行（签名 7 天有效），Codemagic 不能替免费账号自动签名。
