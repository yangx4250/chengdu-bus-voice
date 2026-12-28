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

## 详情页地图（2026-12-28 已接入）

- 使用 Android 平台 key + 高德 2D 地图 SDK `map2d-6.0.0.jar`（Maven `com.amap.api:map2d:6.0.0`，纯 Java，无 so）。
- jar 放到 `sdk/amap/map2d-6.0.0.jar`；构建脚本会把 jar 内 `assets/*` 解到 APK 的 assets 根（`ap2d.data` 等）。
- `DetailMap.java` 在 WebView 上层盖一个原生 `MapView`，JS 传 `#dmap` 占位矩形（随 `#dscroll` 滚动更新）和线路/站点/车辆数据；页面没有原生桥或地图 7 秒没加载出来时，前端自动退回高德栅格瓦片绘制。
- 原生地图遇到页面弹层会暂时隐藏，弹层关闭后恢复。
