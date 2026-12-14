# 高德地图接入说明（未完成）

## 现状

- 当前 key `b280…4ba6` 是 **Android 平台 key**（绑定包名 `com.chengdu.bus` + SHA1 `DC:1A:D7:A3:15:72:38:75:DE:12:D4:3C:AA:85:A2:C7:7C:1A:94:8A`）。
- 实测该 key 调 Web 服务 API 返回 `USERKEY_PLAT_NOMATCH`（infocode 10009），**不能用于 HTTP 调用**。
- 项目构建是手写 javac/R8，无 Gradle，无法直接引入高德 AAR/so，SDK 文件需手工下载后放入。

## 两条可行路线

1. **Android SDK**（推荐安全）：从高德控制台下载“搜索 SDK”jar（2D 搜索无需 so），放到 `sdk/amap/`，再用 Android key 接入。key 绑定签名，别人拿到也用不了。
2. **Web 服务 API**（接入快）：另建一个“Web 服务”类型 key，放在 `keystore/amap-web.key`（已被 gitignore），由 Java 发起 HTTPS 请求。key 会随 APK 分发，有被提取刷额度风险。

## 待办

- [ ] 确定路线
- [ ] 放入 SDK jar 或 Web 服务 key
- [ ] 实现 Java 桥 poiSearch / transit
- [ ] 前端优先高德、失败回退车来了
