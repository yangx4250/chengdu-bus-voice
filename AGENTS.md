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
- 给用户的安装包复制到 `/sdcard/Download/DSH-Go/公交来了-2.1.25-测试.apk`
  和 `/sdcard/Download/DSH-Go/cdbus.apk`（后者是纯 ASCII 名，某些 shell 通道更稳）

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