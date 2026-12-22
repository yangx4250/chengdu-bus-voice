# 项目约定（给 AI 助手看）

## 提交与推送

**默认只提交到本地，不推送。** 要不要推、什么时候推，由用户明确说了才算。

```sh
git add -A
git commit -m "<类型>：<一句话说清改了什么>"
# 推送仅在用户明确要求时执行，两个远程都要推：
#   git push origin HEAD    # GitHub：yangx4250/chengdu-bus-voice
#   git push gitee HEAD     # Gitee：yangxiao436426/chengdu-bus-voice
```

有多个逻辑改动就分多次提交，别攒成一个巨型 commit。

提交信息用中文，前缀照现有历史：`feat：` / `fix：` / `docs：` / `refactor：`。
第一行写结论，正文写清**为什么改**（尤其是反直觉的发现，比如某个 Activity
是 exported=false、某个接口必须带特定字段），方便以后回看。

## 打包与分发

- 打包：`./build-apk.sh`（javac → r8 → aapt → zipalign → apksigner，不需要 Gradle）
- 产物：`build/公交来了.apk`，签名固定用 `keystore/cdbus.jks`，签名指纹必须保持不变，
  否则覆盖安装会失败
- 发版上传资产名统一为 `gongjiao_laile.apk`，iOS 统一为 `gongjiao_laile.ipa`；
  不再上传 `chengdu-bus-latest.apk` / `cdbus.apk` 等重复副本
- 给用户的安装包只保留一个：`/sdcard/Download/DSH-Go/gongjiao_laile.apk`，
  不再复制 cdbus.apk（删旧包时一并清掉）

## 发布节奏

- 能走加密热更新的页面 / JS 修改，先把源码改好并准备好补丁，**等用户明确确认后再发布热更新**，不要自动生成/推送新的 bundle 与 manifest。
- 安卓 APK 攒一批改动再发版；发不发、什么时候发，由用户明确说，不自动跑发版脚本。
- 原生 Java / 权限 / 构建配置等无法热更的改动先提交，等一起出 APK；紧急情况先问用户是否需要单独发版。
- 热更新发布（生成新 bundle、更新清单并推送到远程）也必须等用户确认；发布时保持版本单调递增。

## iOS 维护策略

- **默认只改安卓，不动 iOS。** 除非用户明确要求修改 iOS 或重新出 iOS 包，
  不要修改 `ios/` 下的文件、不要把 `app/assets/index.html` 同步到 iOS，
  也不要自动构建/上传 IPA。
- iOS 当前发布版本冻结在 `3.1.0`（build 304）；用户说需要改 iOS 时再处理。
- 因此 iOS 的 `www/index.html` 允许落后于安卓页面；未要求同步 iOS 时，
  `ios-www-sync` 的同步检查不作为发版阻塞。

## 城市覆盖

- 用户要求：以后新增/发现可支持的城市都要接入，不要只加本次城市。
- 新城市接入需同步：`ChelaileClient.CITY_TABLE` 与 `provinceOf`、`lib/cities.mjs`、前端 `CITY_INITIAL` / `provinceOf` / `PROVINCE_ORDER`、许可协议/设置/README 文案与测试。
- 当前非四川城市：珠海(242)、呼和浩特(049)、包头(067)、武汉(000)；城市选择器按省份分组且支持展开/收起。

## 环境注意

- proot 里没有 bubblewrap/Landlock，bash 必须用 `danger-full-access` 跑
- `mcp__phone__android_shell` 只接受 `command` 和 `timeout_ms` 两个参数，
  **多传 `description` 或 `justification` 会被判 `invalidArguments`**，
  命令根本不会执行；`pm install` 这类词也会被拦，装包走
  `am start -a android.intent.action.VIEW -d file://...` 交给系统安装器

## 天府通（com.chinarainbow.tft）笔记

- 有梆梆加固，classes.dex 头部只暴露 15 个壳类，baksmali/androguard 反编译不出来
- `TftQrcodeActivity` 是 `exported=false`，普通 App 直接 `startActivity` 必被拒
- 正路是官方路由深链 `cdtft://cdtft.cn/Tft/TFTQR`，由导出的 `WakeUpActivity` 接收
  再内部跳转；路由表在 APK 的 `assets/config/config_default_app_layout.json`
### LibXposed 模块格式已打通，但 App 反调试挡住注入（2026-12-08 上午）

**模块本身是成功的**，日志能证明：

```
[com.dsh.unpin2,dsh-unpin,...] 进入 cderg.cocc.cocc_cdids
[com.dsh.unpin2,dsh-unpin,...] CertificatePinner 已 hook N 个 check
[com.dsh.unpin2,dsh-unpin,...] SSLContext.init 已 hook N 个重载
[com.dsh.unpin2,dsh-unpin,...] HostnameVerifier 已 hook N 个 verify
```

#### 新 API 模块的正确打包方式（这次踩了三个坑）

1. **入口不是 `assets/xposed_init`**，而是 `META-INF/xposed/java_init.list`
   （一行一个类名）。旧写法在 LSPosed 2.x 下会"加载失败但原因不明"。
2. 还需要 `META-INF/xposed/module.prop`：
   ```
   minApiVersion=102
   targetApiVersion=102
   staticScope=true
   autoHotReload=true
   ```
   和 `META-INF/xposed/scope.list`（一行一个目标包名）。
3. 清单里要注册 `io.github.libxposed.service.XposedProvider`，
   authority 用 `<包名>.XposedService`；**不要**再写 `xposedmodule` meta-data。
4. `aapt -A` 只会把目录放进 `assets/`，META-INF 得用 zipfile 手动塞。

#### D8 会把模块类名混淆（坑）

用 `--release` 打包后类名变成 `KIT.okV.unuQAqMqWifvEBF.XposedModule`，LSPosed
报 `ClassNotFoundException: Didn't find class "com.dsh.unpin2.Module"`。
**转 dex 时绝对不要加 `--release`**，或加 keep 规则。

#### 致命结论：LSPosed 注入本身就崩

- 只打日志、零 hook 的版本 → App 照样 `SIGSEGV`
- 空作用域（模块装着但不注入）→ 无法验证（daemon 缓存作用域，需重启）
- 模块卸载后 → App 正常（pid 稳定）

tombstone 显示 `SIGSEGV, fault addr 0x97c, null pointer dereference`，
只有 2 帧、符号未知（JIT/动态代码），崩溃瞬间内存里是 **WebSocket 握手**：

```
GET /ws HTTP/1.1
Upgrade: websocket
Connection: Upgrade
Sec-WebSocket-Accept
```

**重要发现：实时数据可能走 WebSocket `/ws`，不是普通 HTTP 轮询。**

所以三条路都堵死：Frida（ptrace 检测）、LSPosed（注入检测）、
系统证书（pinning 不认）。

#### 还没试的方向

- 直接改 APK：dex 被 DexHelper 加固，真 dex 运行时解密，静态改不了
- 抓成功解密的连接：PCAPdroid 开解密后，观察哪些连接能解密、哪些失败，
  也许 `/ws` 走的是另一个 host、没做 pinning
- 换设备：找一个没装这类加固的机型/模拟器抓一次，拿到接口结构

## 后台统计保密（2026-12-21）

- 后台统计相关代码（统计看板、Worker / 云函数 / 密码门、统计热更与相关测试等）
  只保留在本地，**不得推送到 GitHub 和 Gitee 任何远程**，也不要打进 APK 分发。
- 统计后台的密码、哈希不得以明文、注释、提交信息、测试、文档等任何形式写入仓库或公开渠道。
- `.gitignore` 已忽略 `tools/stats-public/`、`tools/stats-worker/`、`tools/tcb-stats/`、
  `tools/stats-dashboard.html`、`tools/stats-snippet-v3.html` 等统计文件；提交前先看 `git status`。
- 发布或推送前如发现统计文件被跟踪，立即停止并移除，不要继续推送。
- 统计看板/统计页不得部署到 GitHub Pages、Gitee Pages 或其他公网托管；发布页 gh-pages 只保留下载页。
- 如果已部署过统计页，立即从部署分支和公开仓库移除并确认公网 URL 返回 404。
