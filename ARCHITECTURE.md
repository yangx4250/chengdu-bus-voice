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

## 5. 统一基础架构模块

- `LocationHub`：全局唯一定位源，页面用 `LocationHub.subscribe(cb)` 订阅、`LocationHub.refresh(ms)` 刷新；详情页蓝点、搜索目的地定位、全局定时刷新均走这里。
- `MapViewport`：统一地图视口/触控避让矩形构造，`routeMapVisibleRect()` 与导航 `navNativeSync()` 都通过 `MapViewport.full/build` 生成。
- `BottomSheet`：统一底部卡片手势，`attach()` 供方案详情卡片拖拽吸附，`swipe()` 供首页卡片下滑收起，新卡片不再手写 touch 事件。
- `ModalManager`：弹窗统一登记与显隐，自动接入 AppNav 返回；出发时间、乘车车次等弹窗已迁移。
- `PlacePicker`：地点选择统一出口（二级搜索/我的位置/历史），页面只调用 `PlacePicker.pick(place, opts)`。
- `AppStorage`：本地 JSON/文本统一容错读写；常用地点、搜索历史已迁移，新存储不再各写 try/catch。
- `MapEventBus`：原生地图回调统一 `emit`，页面模块订阅事件（center/tapped/bus/dragging/loaded/failed）。
- `IconSet`：图标统一用 `--icon-*` CSS token + `.icon-mask` 公共遮罩类（底栏、详情时间轴共用）。
- `Feedback`：提示/状态/导航提示统一服务。
- 门禁：`test/unified-architecture.mjs` 检查以上模块与调用点的存在，新增能力必须复用对应模块。

## 6. 性能、内存与稳定性

- 删除旧第三方导航选择页 `#dnavpick`、26 个无引用函数与 3 个未引用图片资源；关闭页面的同时释放详情/搜索/地铁/常用地点的大块 DOM。
- 详情页定位点用签名缓存 `routeDetailLive.sig`，只有最近站点/高亮状态变化时才重建节点；进入线路详情时暂停下层定位刷新，返回恢复。
- 所有高频定时器（地铁、路线首段、导航引导、诊断、地图覆盖检测）加 `document.hidden`/当前页判断；地图覆盖检测由 AppNav/ModalManager 事件触发，后台不再空转。
- 赞赏码二维码改为打开弹窗时才设置 `src`；地铁/线路详情等大页面退出时释放内容 DOM。
- 门禁：`test/unified-architecture.mjs` 同时检查定位缓存、后台定时器保护、关闭释放 DOM 与旧弹层删除。

## 3. 构建门禁

`./build-apk.sh` 第 0 步会强制运行：

- `test/liquid-glass-architecture.mjs`：UI token / 工具类 / 裸渐变、模糊、阴影、圆角、颜色检查
- `test/map-call-unified.mjs`：地图调用是否仍只有一个出口

任一失败终止打包。新增相关能力时请同步扩展这两个护栏测试。
