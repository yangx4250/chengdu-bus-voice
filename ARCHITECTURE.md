# 架构约束（后续修改必须保持）

## 1. 统一调用规则

- **原生地图唯一入口**：前端所有地图能力（详情小地图 / 大地图 / 步行导航 / 以后新增地图页面）必须经由 `MapService`（`window.cdBusMapService`）调用，不得在业务代码直接调用 `bridge.detailMap*` / `bridge.navMap*`。
- **原生端唯一分发**：`BusBridge.mapCall(action, payload)` → `MainActivity.mapCall(action, payload)` → `DetailMap`。新增地图能力只能在 `mapCall` 的 action 表里扩展；旧桥方法只保留兼容并转调 `mapCall`。
- **地图事件回传**：原生到前端的地图事件统一走 `MainActivity.postMapEvent(script)`。
- **路线/POI/逆地理等服务**：统一走 `BusBridge.rpc(method, args)` 分派，前端用 `rpc()` / `rpcWithTimeout()`。
- **2D 瓦片地图已完全剔除**：详情小地图/大地图/步行导航/去哪儿页全部使用原生高德 3D 矢量地图（经 `MapService`），不得再引入 `appmaptile` 瓦片 URL、页面瓦片 DOM 或页面自绘地图兜底；只有 `lineMapProject` / `lineMapUnproject` / `lineMapGcj` 这类坐标换算保留。

## 2. UI 材质统一

- 渐变、模糊、`box-shadow`、数字 px 圆角、颜色全部只定义在 `app/assets/index.html` 的「液态玻璃统一架构（唯一真源）」token 块中。
- 组件只写 `var(--glass-*)` / `var(--g-*)` / `var(--shadow-*)` / `var(--radius-*)` / `var(--c-*)`。
- 核心玻璃元素同时挂 `g-glass` / `g-surface` / `g-panel` 等工具类。
- **顶部导航/标题栏不加蓝色玻璃背景**：大地图、更多车辆、去哪儿搜索页/地图选点页等页面顶部使用透明头部，标题文字和返回按钮直接浮在页面/地图上；新页面一律沿用，门禁会检查。

## 4. 导航返回统一架构

- 全局只有一套返回入口 `backHandler()`：优先使用 `AppNav` 统一子页栈（后进先出），根视图（首页/轨道/去哪儿）继续由 `viewStack` 管。
- 任何新的子页面或全屏覆盖层（搜索页、地图选点、方案详情、线路详情、导航页、弹窗、常用地点页等）打开时都必须 `AppNav.register(id, onBack)`，关闭函数里 `AppNav.close(id)`；返回时通过 onBack 回到跳转前的页面，不销毁上一页状态。
- 子页面跳转不得在打开新页面前清空/关闭上一页；若新页是独立根视图（如线路详情），用 `body.route-under-detail` 等层级类暂时隐藏上一页，返回时恢复原有 DOM、滚动位置和地图。
- 门禁：`test/nav-stack-architecture.mjs` 检查所有页面登记、`AppNav.back()` 优先级与线路详情恢复逻辑，新增页面必须同步接入。

## 3. 构建门禁

`./build-apk.sh` 第 0 步会强制运行：

- `test/liquid-glass-architecture.mjs`：UI token / 工具类 / 裸渐变、模糊、阴影、圆角、颜色检查
- `test/map-call-unified.mjs`：地图调用是否仍只有一个出口

任一失败终止打包。新增相关能力时请同步扩展这两个护栏测试。
