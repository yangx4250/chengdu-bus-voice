# 公交来了

四川全省公交 / 地铁实时到站查询与语音播报，Android App + 命令行工具。

包名 `com.chengdu.bus`（保持不变，方便旧版覆盖升级）。

## 功能

- 查公交实时到站：还有几站、约几分钟，并中文语音播报。
- 盯站 / 下车提醒：前台与锁屏后台播报，可加入系统应用设置放行后台运行。
- 去哪儿：地点搜索、公交 / 地铁换乘规划，含地铁优先、站内换乘、同站换乘提示。
- 成都地铁 / 有轨电车：官方列车位置、首末班、出入口、限流。
- 宜宾智轨：分支实时车辆位置与预计到站。
- 液态玻璃界面，深浅色跟随系统，字号可调。

## 覆盖情况

覆盖四川 21 个市州：14 个市本级有完整实时数据，凉山州（西昌）有实时数据，德阳 / 眉山 / 广安 / 甘孜可退到区县节点；广元 / 阿坝暂无实时数据，App 会如实提示。宜宾智轨另有分支实时车辆与预计到站。

## 下载

- [GitHub Releases](https://github.com/yangx4250/chengdu-bus-voice/releases/latest)
- [Gitee Releases](https://gitee.com/yangxiao436426/chengdu-bus-voice/releases)
- [网页下载](https://yangx4250.github.io/chengdu-bus-voice/)

Android 7.0+，覆盖安装即可；首次安装需允许「安装未知应用」。

## 命令行

```bash
npm install
node bin/cd-bus.mjs near --city 绵阳
node bin/cd-bus.mjs line 16路 --city 成都 --stop 天府广场南
node bin/cd-bus.mjs watch 16路 --stop 天府广场南
```

命令：`cities` 覆盖表、`health` 节点探活、`near` 附近站点、`line` 线路到站、`stations` 站点列表、`watch` 盯站播报、`say` 语音测试。

## 构建与测试

```bash
bash build-apk.sh        # 打包到 build/公交来了.apk
node test/smoke.mjs      # 冒烟测试
npm test                 # 完整测试
```

构建为手写 javac → R8 → aapt → zipalign → apksigner，不依赖 Gradle。

## 数据

实时到站来自车来了 / 掌上公交 / 月城公交等公开接口；地铁站点来自 OpenStreetMap（ODbL），首末班来自成都轨道集团官网；地点搜索与路径规划使用高德地图 SDK。到站时间为算法预测，仅供参考。

## 许可

个人出行查询用途，请勿商用或高频抓取。数据版权归各数据源所有。
