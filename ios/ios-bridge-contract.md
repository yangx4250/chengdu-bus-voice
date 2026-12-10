# iOS 版 WKWebView JS 桥接契约（基于 Android 版反推）

> 适用范围：把 `app/assets/index.html`（单文件 WebView UI）搬到 iOS WKWebView 时，原生层必须实现的 JS 桥接。
> 参考实现：`app/src/com/chengdu/bus/BusBridge.java`（Android `@JavascriptInterface`）、`MainActivity.java`（原生→JS 回调）。
> 约定：JS 侧固定读 `var bridge = window.AndroidBus || null;`（index.html:2262）。
> **iOS 实现要点：在 WKWebView 中注入一个名为 `AndroidBus` 的对象（通过 `WKUserScript` + `window.AndroidBus = window.webkit.messageHandlers...` 的适配层，或自定义 `WKScriptMessageHandler` 包装成同步可调用的 JS 对象）。JS 侧不区分平台，只认 `window.AndroidBus` 这个全局对象；所有方法均为 JS 同步调用并期望同步返回字符串/数字/布尔（除 rpc 的轮询模式外）。**

---

## 0. 全局约定

- 注入对象名：`window.AndroidBus`。JS 对不存在的方法会做 `bridge && bridge.xxx` 的防御判断，**但核心方法缺失时功能直接不可用**（如 `speak`/`setView`/`start`/`poll`）。
- 字符串 JSON：绝大多数同步方法返回 **JSON 字符串**（JS 端 `JSON.parse`），少数返回纯字符串（如 `location()` 返回 `"lat,lng"`、`backend()` 返回后端名）或布尔。
- 城市注入：`rpc()` 统一给非白名单方法补 `cityId`（当前 `cityId()`）和 `city`（显示名）两个字段（index.html:2323-2329, 2411-2438）。iOS 端后端路由按 `cityId`（形如 `007`/`mg-xxx`/`xc-xxx`）分流，与 Android 一致。
- 坐标：外部地图导航相关接口使用 WGS84；车来了/掌上公交的业务坐标沿用其接口原值。

---

## 1. rpc() 异步轮询协议（必须首先实现）

### 1.1 JS 侧实现（index.html:2419-2438）

```js
function rpc(method, payload) {
  return new Promise(function (resolve, reject) {
    if (!bridge) { reject(new Error("仅支持在 App 内使用")); return; }
    var args = payload || {};
    if (!CITY_FREE_METHODS[method] && !args.cityId) args = withCity(args); // 补 cityId/city
    var id;
    try { id = bridge.start(method, JSON.stringify(args)); } catch (e) { reject(e); return; }
    (function tick() {
      var res;
      try { res = JSON.parse(bridge.poll(id)); } catch (e) { reject(e); return; }
      if (res.state === "running") { setTimeout(tick, 120); return; }
      if (res.state === "error") { reject(new Error(res.error || "查询失败")); return; }
      resolve(res.data);
    })();
  });
}
```

### 1.2 协议语义（BusBridge.java:119-168）

| 方法 | 签名 | 返回 |
|---|---|---|
| `start` | `String start(String method, String payload)` | 任务 id 字符串（形如 `"t1"`、`"t2"`，自增）。创建任务并在后台线程执行 `dispatch(method, args)`；payload 为 JSON 字符串，空/null 按 `{}` 处理。参数解析失败时任务直接进入 error 态但仍返回 id。 |
| `poll` | `String poll(String id)` | JSON 字符串，见下表。 |

`poll` 返回形（state 取值及语义）：

- 运行中：`{"state":"running"}` —— JS 每 120ms 轮询一次。
- 成功：`{"state":"ok","data":<payload>}` —— `<payload>` 为 dispatch 返回值的原始 JSON 文本（JSONArray/JSONObject 直接嵌入，字符串/数字作为 JSON 值），JS 端 `resolve(res.data)`。
- 任务不存在：`{"state":"error","error":"任务不存在"}`。
- 执行失败：`{"state":"error","error":"<异常 message>"}`（异常 message 为空时用异常 toString）。
- 序列化失败：`{"state":"error","error":"结果序列化失败"}`。
- **任务在第一次返回非 running（ok 或 error）后即从任务表删除**，重复 poll 会返回「任务不存在」。iOS 需同样一次性交付。
- async 语义：`start` 立即返回 id，真正查询在 4 线程池异步执行；UI 线程不被阻塞。iOS 端用 GCD/OperationQueue 实现，`poll` 线程安全读取任务状态。

### 1.3 白名单：不注入 cityId/city 的 rpc 方法（index.html:2411-2417）

`synth, synthwav, location, permissions, city, citytable, appInfo, backend, navApps, metroLimits, metroNotices, metroTrains, metroNearby, metroDistances, metroStationNames, nearbyPhysical`

> 注意：`appInfo`、`backend`、`navApps` 虽在白名单里，但前端实际上走 `bridge.xxx()` 直调（见第 2 节），并非 rpc 调用；白名单是历史遗留。

### 1.4 dispatch(method, args) 支持的方法全集（BusBridge.java:941-1137）

`lines, stations, pois, transit, detail, stationStatus, arrivals, synth, synthwav, matrix, nearbyPhysical, nearby, metroLimits, metroNotices, metroTrains, metroNearby, metroDistances, metroStationNames, location, permissions, city, citytable`

未知方法抛 `IllegalArgumentException("未知方法 <method>")`。西昌（`xc-`）城市只允许 `transit/nearby/detail/arrivals/stationStatus/matrix/city/citytable/location/permissions/synth/synthwav/appInfo/backend/navApps`，其余方法抛「西昌只支持附近实时车辆、线路详情和换乘规划」，**不能返回空数组冒充没车**。

---

## 2. 所有 rpc("方法名", payload) 调用清单与数据结构

按用户重点逐项列出。参数字段来自调用点，返回结构来自 JS 使用方式与 Java dispatch 实现。

### 2.1 `synth` / `synthwav`（语音合成，CITY_FREE）
- 调用：`rpc("synth", { text: text })`（2599/2625 行），`rpc("synthwav", { text: text })`。
- 参数：`text`（字符串，待合成文本）。
- Java：`speech.synthesizeBase64(text)` / `synthesizeWavBase64(text)`。
- 返回：`{"base64":"<音频 base64>","bytes":<base64字符串长度>}`。
- JS 用途：base64 交给 `<audio>` 播放（synth=`audio/mpeg`，synthwav=`audio/wav`），缓存 2 分钟。

### 2.2 `lines`（线路搜索）
- 调用：`rpc("lines", { key: q })`（2820, 3214, 3225, 3231, 3243, 13221 行）。
- 参数：`key`（线路名关键字）+ 自动注入 `cityId`/`city`。
- Java：`searchLines(key)`（mg 城市走 MyGolbsClient）。
- 返回：JSON 数组，元素形如 `{lineId, name, direction, ...}`；前端按 `name` 去重、优先 `direction === "0"`。
- 注意：`name` 可能带/不带「路」后缀（P36 vs P36路），需两种写法都能匹配。

### 2.3 `stations`（站点搜索）
- 调用：`rpc("stations", { key: q })`（3305, 3315, 13222 行）。
- 参数：`key` + cityId/city。
- 返回：数组，元素 `{stationId, name, distance, lat, lng}`；`stationId` 用于去重，`distance` 米用于排序。

### 2.4 `pois`（POI 搜索，去哪儿）
- 调用：`rpc("pois", { key: q })`（12703, 12723, 12799, 12826 行）。mg 城市返回空数组。
- 参数：`key` + cityId/city。
- 返回：数组，元素 `{name, lat, lng, ...}`。

### 2.5 `detail`（线路详情）
- 调用：`rpc("detail", { lineId: lineId })`（3463, 3998, 4248 行），换向时 `rpc("detail", { lineId: routeDirId || lineId })`（5879, 6137 行），搜索进详情 `rpc("detail", { lineId: line.lineId })`（6981 行）。
- 参数：`lineId`（线路/方向 id，西昌为数字 `routeDirId`）+ cityId/city。
- 返回（getDetail 缓存时保留的字段，3464-3478 行）：
  ```json
  {
    "lineId": "007-1234", "name": "P36", "startSn": "起点站", "endSn": "终点站",
    "firstTime": "06:30", "lastTime": "21:00",
    "departLeft": "...", "departRight": "...", "depIntervalM": "...",
    "intervalLeft": "...", "intervalRight": "...", "preArrivalTime": "...",
    "stations": [
      {"stationId":"028-4519","name":"招呼站","order":3,"lat":30.6,"lng":104.0,"loop":false}
    ]
  }
  ```
- 关键：`stations[].order` 是线路内唯一位置标识（多个招呼站共用 `stationId`，只能靠 `order` 区分）；`loop=true` 表示环线。

### 2.6 `matrix`（车辆矩阵，详情页主数据）
- 调用：`rpc("matrix", { lineId: view.routeDirId || view.lineId, fromOrder: view.fromOrder, window: 80 })`（6183 行，Java 默认 window=10，前端显式传 80）。
- 参数：`lineId`, `fromOrder`（整数站序）, `window`（整数，切片窗口）+ cityId/city。
- 返回（6188-6338 行使用）：
  ```json
  {
    "line": {"lineId":"...","name":"P36","startSn":"...","endSn":"...","firstTime":"...","lastTime":"..."},
    "stations": [{"stationId":"...","name":"...","order":3,"lat":30.6,"lng":104.0,"loop":false}],
    "buses": [
      {"busId":"...","plate":"川A...","order":12,"distanceMeters":450,
       "etaSeconds":120,"lat":30.61,"lng":104.01,"stationsAway":3}
    ]
  }
  ```
- 车按 `order` 升序使用；`busId` 是车辆稳定标识，用于高亮/盯站对齐。

### 2.7 `arrivals`（到站查询）
- 调用点：4665 行 `{lineId: lv.lineId, station: terminus}`；8277 行 `{lineId: state.detail.lineId, station: state.station}`；9004/9020 行盯站 `{lineId, station:{stationId, order, name, lat, lng}}`。
- 参数：`lineId`（字符串）, `station`（对象，含 `stationId`, `order`, `name`, `lat`, `lng`）+ cityId/city。Java 对 chelaile 用 `args.getJSONObject("station")`（必填），xc/mg 用 optJSONObject。
- 返回：车辆数组（按到站顺序），元素字段（4666-4679, 9011, 9051-9056, 9071-9084 行）：
  ```json
  {"busId":"...","plate":"川A...","order":12,"distanceMeters":450,
   "etaSeconds":120,"stationsAway":3,"lat":30.61,"lng":104.01,
   "arrived":false,"passed":false,"remainingMeters":450}
  ```
- `etaSeconds` 可能 `null`（数站模式），前端保留 null 不能转 0。`arrived/passed` 为前端/数据层的到站判定标记。

### 2.8 `stationStatus`（站点完整状态）
- 调用：`rpc("stationStatus", { lineId: view.routeDirId || view.lineId, station: { order, stationId, name, lat, lng } })`（7390-7393 行）。
- 参数：`lineId`, `station`（对象，同上）+ cityId/city。
- 返回：`{"depDesc":"上一班 N 分钟前过站","preArrivalTime":"...","buses":[/*同 arrivals*/]}`。xc/mg 数据源 `depDesc` 返回空串（前端自行计算）。前端缓存 60 秒。

### 2.9 `nearby`（附近站点首页数据）
- 调用：`rpc("nearby", { lat, lng, limit })`（6766 limit=6, 6804 limit=6, 8027 limit=8, 8403 limit=8, 12592 limit=3, 13263 limit=8）。
- 参数：`lat`（number）, `lng`（number）, `limit`（int，默认 5）+ cityId/city。
- 返回（8420-8421, 8451-8487 行）：
  ```json
  {"stops":[
    {"stationId":"...","name":"...","lat":30.6,"lng":104.0,"distanceMeters":320,
     "lineNames":"线路1、线路2","lineNameList":["线路1","线路2"],
     "arrivals":[{"lineId":"...","lineName":"P36","busId":"...","etaSeconds":120,"stationsAway":3,...}]},
    ...
  ]}
  ```
- `lineNameList` 缺失时前端从 `lineNames`（顿号分隔）拆分。

### 2.10 `nearbyPhysical`（附近物理站台，CITY_FREE）
- 调用：`rpc("nearbyPhysical", { lat: lat, lng: lng })`（8405 行，后台校验同名站）。仅 chelaile 数据实现。
- 参数：`lat`, `lng`（number）。
- 返回（8406, 8438-8487 行）：
  ```json
  {"stops":[{"physicalStId":"...","stationId":"...","name":"...",
             "lat":30.6,"lng":104.0,"distanceMeters":320}]}
  ```
- `physicalStId` 区分同名「招呼站」，前端用「最近物理站台」规则把到站数据只给最近的一个。

### 2.11 `location`（定位，CITY_FREE）
- 调用：`rpc("location", { timeout: timeout || 12000 })`（8347 行）。
- 参数：`timeout`（毫秒，默认 12000）。
- 返回（`Locator.toJson(fix)`，8361-8374 行使用）：
  ```json
  {"lat":30.657,"lng":104.065,"accuracy":15,"stale":false,"provider":"gps","elapsedMs":1234}
  ```
- 关键字段：`lat/lng` 必须是 number；`accuracy`（米）；`stale=true` 表示缓存位置，前端在已有新鲜位置时拒绝用 stale 覆盖。另有同步直调 `bridge.location()` 返回 `"lat,lng"` 字符串（见第 2 节直调）。

### 2.12 `city`（城市识别，CITY_FREE）
- 调用：`rpc("city", { lat: lat, lng: lng })`（8564 行）。
- 参数：`lat`, `lng`（number，无 cityId）。
- 返回（8570-8599 行 + Java 1059-1095 行）：
  ```json
  {"cityId":"007","city":"成都","covered":true,"source":"chelaile"}
  // 未覆盖地区：
  {"cityId":"mg-deyang","city":"德阳","covered":true,"source":"mygolbs"}
  {"cityId":"xc-","city":"西昌","covered":true,"source":"xichang","transitOnly":true}
  // 车来了未覆盖且无替代：
  {"cityId":"...","city":"...","covered":false,"fallback":[{"name":"..."}]}
  ```
- `covered:false` 时前端只提示不切换城市；`cityId`/`city` 有值即切换。

### 2.13 `citytable`（城市选择表，CITY_FREE）
- 调用：`rpc("citytable", {})`（8622 行）。
- 参数：无（空对象）。
- 返回（数组，8677-8713 行 + Java 1096-1133 行）：
  ```json
  [{"cityId":"007","name":"成都","covered":true,"group":"...","level":"city"},
   {"cityId":"xc-","name":"凉山","covered":true,"source":"xichang",
    "level":"city","transitOnly":true,"note":"州府西昌 · 有实时车辆 · 无线路搜索"},
   {"name":"德阳","covered":false,"note":"暂无实时数据","fallbackName":"..."}]
  ```
- 字段：`cityId`, `name`, `covered`, `group`（搜索用）, `level`（`city`/`county`）, `note`, `transitOnly`, `fallbackName`。iOS 端按 Java 逻辑合并车来了表 + 掌上公交补充表 + 西昌表，并剔除已被掌上公交覆盖的旧占位。

### 2.14 `transit`（换乘规划）
- 调用：`rpc("transit", { from:{lat,lng,name}, dest:{lat,lng,name}, strategy: routeState.strategy })`（12963-12967 行）。
- 参数：`from`/`dest`（对象：lat, lng, name）, `strategy`（字符串，默认 "0"）+ cityId/city。xc 城市也支持（唯一可用规划接口）。
- 返回（12968-13021, 13035-13121 行）：
  ```json
  {"transits":[
    {"duration":1800,"transferCount":1,"walkingDistance":650,"tag":"最快",
     "segments":[
       {"mode":"walk","walkDistance":300},
       {"mode":"bus"|"metro","lineId":"...","name":"P36","from":"上车站","to":"下车站",
        "viaNum":5,"fromLat":30.6,"fromLng":104.0,"toLat":30.7,"toLng":104.1},
       {"mode":"walk","walkDistance":200}
     ]}
  ]}
  ```
- `mode` 取 `walk`/`bus`/`metro`；`duration` 秒；`walkingDistance` 米；`viaNum` 站数。

### 2.15 `metroLimits`（地铁限流，CITY_FREE）
- 调用：`rpc("metroLimits", {})`（10907 行）。
- 参数：无。
- 返回（10912-10945 行）：
  ```json
  {"stations":[{"station":"文殊院","line":"1号线","time":"09:00 起","desc":"限流中"}]}
  ```
- 最多显示 6 条；字段 `station`/`line`/`time`/`desc` 均可能缺失（前端容错）。

### 2.16 `metroTrains`（地铁在途列车，CITY_FREE）
- 调用：`rpc("metroTrains", { lineNo: lineNo })`（12038 行）。`lineNo` 为官方线路号：数字线补前导零（`1`→`01`），蓉2 为 `101`/`102`（`METRO_LINE_NO_OVERRIDE`），S3 直接透传。
- 参数：`lineNo`（字符串，默认 "01"）。
- 返回（12040, 11685-11832 行）：
  ```json
  {"trains":[
    {"trainNo":"0101","stationName":"文殊院","nextStationName":"骡马市",
     "direction":"01","updateTime":1733820000000}
  ]}
  ```
- `nextStationName` 空串表示终点；`trainNo` 用于动画去重；前端按站名→站号映射估算车在两站间的位置。

### 2.17 `metroNearby`（地铁某站某方向到站预测，CITY_FREE）
- 调用：`rpc("metroNearby", { lineNo, direction, stationNo })`（12332, 12428 行），`direction` 为 "01"/"02"，`stationNo` 为 4 位站号（如 "0120"）。
- 参数：`lineNo`, `direction`, `stationNo`（均字符串）。
- 返回（12335-12359, 12431-12439, 12258-12265 行）：
  ```json
  {"groups":[
    {"direction":"01","endStationName":"五根松,科学城",
     "cars":[{"trainNo":"0101","duration":120,"nextStation":"人民北路","status":1}, ...]}
  ]}
  ```
- `duration` 秒（到查询站，可能到下一站）；`status` 不代表已进站；前端取前 3 辆显示「第一/二/三辆车」。

### 2.18 `metroDistances`（站间距离，CITY_FREE）
- 调用：`rpc("metroDistances", { lineNo: lineNo })`（11219 行）。
- 参数：`lineNo`（字符串）。
- 返回（11208, 11220-11235 行）：
  ```json
  {"segments":[{"from":"0120","endStation":"0121","to":"0121","distance":1514}, ...]}
  ```
  （注释里原接口字段为 `startStation`/`endStation`/`distance`，Java 归一化后前端用 `from`/`to`/`distance`；`from`/`to` 为站号字符串，`distance` 米）。前端把首尾接成站号链，再与 `line.stations` 对位。

### 2.19 `metroStationNames`（站号→站名映射，CITY_FREE）
- 调用：`rpc("metroStationNames", { lineNo: lineNo })`（11239 行）。
- 参数：`lineNo`（字符串）。
- 返回：对象，`{ "站名": "站号", ... }`（如 `{"韦家碾":"0101","升仙湖":"0102"}`）；前端用 `cache.byName[name]` 取站号，避免站号链跳站导致下标错位。

### 2.20 其它 dispatch 支持但前端未调用的方法

| 方法 | 参数 | 返回 | 说明 |
|---|---|---|---|
| `permissions` | 无（CITY_FREE） | `{"location":true/false}` | Java 1057-1058 行；前端只用直调 `bridge.location()` 的空串判断权限，未走 rpc。 |
| `metroNotices` | 无（CITY_FREE） | 公告数组/对象（Java `metro.stationNotices()`） | 仅出现在 CITY_FREE_METHODS 白名单（2414 行），前端无实际调用。 |
| `synthwav` | 见 2.1 | 见 2.1 | 已在 2.1 列出。 |

用户重点列表中的 `buses`、`search`、`metroLimitsStations`：**前端没有对应的 rpc 调用点**（全文件检索无 `rpc("buses"...)`/`rpc("search"...)`/`rpc("metroLimitsStations"...)`），它们分别对应 `arrivals`/`lines`+`stations`+`pois`/`metroLimits` 的能力。iOS 层按 Java dispatch 的方法集实现即可，无需为这些名字单独提供 rpc 入口。

---

## 3. 直接通过 `bridge.xxx(...)` 调用的方法（签名与用途）

所有直接调用点均来自对 `bridge` 的防御式判断（`if (bridge && bridge.xxx)`）。返回值若为 JSON 字符串，JS 用 `JSON.parse`。

| 方法（JS 调用形式） | 返回值类型 | 用途与关键上下文 |
|---|---|---|
| `start(method, payload)` | String（任务 id） | rpc 协议入口，见第 1 节。 |
| `poll(id)` | String（JSON） | rpc 协议轮询，见第 1 节。 |
| `speak(text)` | void | 系统 TTS/在线合成播报（2795 行）；`webAudioOn()` 为 false 时使用。 |
| `status()` | String（JSON） | 语音环境自检，2799 行读 `info.lastResult`。字段：`{ttsReady, backend, lastResult, engines, mediaVolume, mediaMax, ringerMode, musicActive, bluetoothA2dp, wiredHeadset, ...}`（Speech.java:139-169）。 |
| `note(text)` | void | 把播放阶段文案写入「最近结果」供自检（2523 行，截断 200 字）。 |
| `setView(name)` | void | 告诉原生当前视图（home/detail 等），供返回键判断（4169 行）。 |
| `exitApp()` | void | 页面栈到底时退回桌面但不杀进程（4229, 13702 行）。 |
| `backend()` | String | 返回当前 TTS 后端名，仅用于状态栏显示（14618 行）。 |
| `navApps()` | String（JSON） | 已安装地图 App 列表，`{apps:[{id,label,pkg}], fallback:bool}`（4314-4322 行），结果缓存。 |
| `navigate(appId, lat, lng, name, fromLat, fromLng)` | String（JSON） | 6 个参数：appId（amap/baidu/tencent/google/...，空则自动选），目标 lat/lng（number），目标 name（string），起点 fromLat/fromLng（NaN 表示无）。返回 `{ok:true,label,mode:"walk"|"drive",distance:<米>}` 或 `{ok:false,error}`（4350-4369 行）。 |
| `location()` | String | 同步取最后一次已知位置，返回 `"lat,lng"` 字符串；无权限/无位置返回空串（Java 920-939 行；前端未调用直调版本，但需实现以兼容）。 |
| `appInfo()` | String（JSON） | `{version, code, pkg, android, sdk, device}`，关于页版本显示（9683, 9694 行）。 |
| `setUiMode(mode)` | void | 页面明暗模式通知，`mode="dark"` 时原生用暗色系统栏（10170 行）。 |
| `watchStatus()` | String（JSON） | 盯站服务状态：`{running, lastMessage, lastTickAt, lastSpeakAt, wakeHeld, diag, spokeBusId, spoke10m, spoke5m, spoke2s, spokeArrived, spokeDepart}`（7092, 8976-8978 行；WatchService.java:105-124）。 |
| `startWatchService(payload)` | void | payload JSON 字符串：`{lineId, lineName, stationId, stationName, toward, order, lat, lng, cityId?, city?}`（8896-8897 行；Java 358-384 行）。启动前台盯站服务。 |
| `stopWatchService()` | void | 停止盯站服务（8901-8902 行）。 |
| `toggleWatchDiag()` | boolean | 切换盯站诊断播报模式，返回新状态（13922-13927 行）。 |
| `startAlightService(payload)` | void | payload JSON：`{lineName, toward, destName, destOrder, destLat, destLng, arriveMeters, stations}`（9257, 9609 行；Java 536-555 行）。启动下车提醒。 |
| `stopAlightService()` | void | 停止下车提醒（9291, 9398 行）。 |
| `alightStatus()` | String（JSON） | `{running, destName, lineName, toward, remaining, distance, arrived, event, eventText, message, etaEpochMs, fresh}`（9313-9315, 9506-9508 行；AlightService.java:410-421）。 |
| `updateAlightEta(etaEpochMs)` | void | long 毫秒时间戳，0/负数表示无 ETA（7820-7825 行）。 |
| `setLockNotify(on)` | void | 锁屏通知开关（13868-13873 行）。 |
| `lockNotifyOn()` | boolean | 当前是否开启（默认 true，13854 行）。 |
| `testLockNotify()` | void | 发一条测试锁屏通知（13878-13882 行）。 |
| `lockNotifyDiag()` | String（JSON 字符串） | 锁屏通知自检（开关/权限/通道重要度/锁屏可见性），13859-13895 行。 |
| `askNotificationPermission()` | void | 补申请通知权限（13899-13900 行）。 |
| `primeNotificationChannels()` | void | 预热前台服务通知渠道（MainActivity.java:263 调用；页面不直调但需实现）。 |
| `openWatchChannelSettings()` / `openAlightChannelSettings()` | void | 打开盯站/下车通知渠道系统设置（13907-13918 行）。 |
| `requestIgnoreBatteryOptimization()` | void | 申请电池优化白名单（13819-13823 行）。 |
| `startHeartbeat()` | String（JSON） | 启动/停止心跳测试并返回 `{running,...}` 状态（13832-13837 行）。 |
| `heartbeatStatus()` | String（JSON） | 心跳服务状态（13940 行）。 |
| `ignoringBatteryOptimizations()` | boolean | 是否已在电池优化白名单（Java 523-533 行；页面未调用，需实现以兼容）。 |
| `openApp(pkg)` | String（JSON） | 打开外部 App，当前用于天府通乘车码（14043-14055 行）。返回 `{ok:true,codepage:true/false,via:"route"|"root"|"exported"|"home",uri?,activity?,root?}` 或 `{ok:false,error}`。iOS 无 root/深链降级链，实现时至少保证 `ok` + `via` 字段。 |
| `updateCheck(silent)` | void | 检查更新（13632-13642 行）；结果走 `updatePoll()` 拉。 |
| `updateDownload()` | void | 兼容旧调用，默认 gitee 源（13651-13661 行）。 |
| `updateDownloadFrom(source)` | void | 指定源 `"gitee"`/`"github"`（13658-13659 行）；Java 特意用不同方法名避免重载。 |
| `updateCancel()` | void | 取消下载（Java 289-292 行；页面未调用）。 |
| `updateCanInstall()` | boolean | 是否已授予「未知来源」安装权限（13462 行）。 |
| `updateOpenInstallPermission()` | void | 打开安装权限设置页（13466 行）。 |
| `updateInstall()` | boolean | 发起安装（13471 行）。 |
| `updatePoll()` | String（JSON） | `{state, data}`，轮询更新进度（13609-13630 行）。state 取值：`checking, checked, downloading, ready, error, idle`；`ready/error/idle` 为终态，只交付一次后清空。`data` 对象如 `{"hasUpdate":true,"current":"2.1.25","latest":"2.1.26","percent":45,"message":"..."}`。 |
| `updateDownloaded()` | String（JSON） | 已下载安装包信息，无则空串（Java 332-337 行；页面未调用）。 |
| `updateVersion()` | String（JSON） | `{name, code}` 当前版本（13374-13375, 13599-13600 行）。 |
| `testTone()` / `testPcm()` / `testSysTone()` / `testSpeak()` / `setVolume(percent)` | void | 自检面板音频测试（Java 190-198, 611-644 行；页面未直调但需实现兼容）。 |

### 3.1 BusBridge.java 中 `@JavascriptInterface` 的全部 public 方法（按功能分组）

> 以上 3 节的 JS 直调方法对应 Java 里的 public 注入方法。以下是 Java 文件里全部 50 处 `@JavascriptInterface` 的签名清单（含页面未调用的），iOS 端建议按此完整实现：

**A. rpc 核心**
- `String start(String method, String payload)` (119)
- `String poll(String id)` (152)

**B. 语音/诊断**
- `void speak(String text)` (170)
- `String status()` (181)
- `void testTone()` (190)
- `void note(String text)` (606)
- `void setVolume(int percent)` (611)
- `void testPcm()` (616)
- `void testSysTone()` (626)
- `void testSpeak()` (636)
- `String backend()` (666)

**C. 应用信息/UI**
- `String appInfo()` (200)
- `void setUiMode(String mode)` (647)
- `void setView(String name)` (657)
- `void exitApp()` (596)

**D. 在线更新**
- `void updateCheck(boolean silent)` (232)
- `void updateDownload()` (255)
- `void updateDownloadFrom(String source)` (271)
- `void updateCancel()` (289)
- `boolean updateCanInstall()` (295)
- `void updateOpenInstallPermission()` (300)
- `boolean updateInstall()` (306)
- `String updatePoll()` (312)
- `String updateDownloaded()` (332)
- `String updateVersion()` (340)

**E. 盯站服务**
- `void startWatchService(String payload)` (358)
- `void stopWatchService()` (386)
- `String watchStatus()` (399)
- `boolean toggleWatchDiag()` (405)

**F. 锁屏通知/权限**
- `void setLockNotify(boolean on)` (411)
- `boolean lockNotifyOn()` (417)
- `void testLockNotify()` (423)
- `String lockNotifyDiag()` (429)
- `void askNotificationPermission()` (435)
- `void primeNotificationChannels()` (451)
- `void openWatchChannelSettings()` (472)
- `void openAlightChannelSettings()` (479)

**G. 后台心跳/电池优化**
- `void requestIgnoreBatteryOptimization()` (486)
- `String startHeartbeat()` (496)
- `String heartbeatStatus()` (517)
- `boolean ignoringBatteryOptimizations()` (523)

**H. 下车提醒**
- `void startAlightService(String payload)` (536)
- `void stopAlightService()` (558)
- `String alightStatus()` (571)
- `void updateAlightEta(long etaEpochMs)` (578)

**I. 外部 App/导航**
- `String openApp(String pkg)` (795)
- `String navApps()` (883)
- `String navigate(String appId, double lat, double lng, String name, double fromLat, double fromLng)` (903)
- `String location()` (920)

> 注：`BusBridge.java` 里 `dispatch()` 走的 22 个业务方法（lines/stations/pois/transit/detail/...）**不是** `@JavascriptInterface`，它们只通过 `start("方法名", payload)` 间接调用。iOS 端同样应把它们放在异步 dispatch 表里，而不要暴露成 WKScriptMessageHandler 的直接消息。

---

## 4. `window.cdBus*` 全局函数：原生 → JS 回调

index.html 定义了大量 `window.cdBus*`（约 80 处），绝大多数是 UI 冒烟测试钩子（供 test/ 目录下的 Playwright 断言用），**原生真正需要调用的只有 3 个**。以 `MainActivity.java` 的 `evaluateJavascript` 为准：

| 全局函数 | 调用来源 | 签名 | 行为 |
|---|---|---|---|
| `window.cdBusPermission(granted)` | `MainActivity.notifyPermission(boolean)`（定位权限回调，MainActivity.java:272-273） | `(boolean granted) => void` | 未授权时设置定位提示；总是调用 `startAuto(true)` 启动首页自动加载（8798-8801 行）。 |
| `window.cdBusBackView()` | `MainActivity.onBackPressed()`（MainActivity.java:307） | `() => boolean`（返回 backHandler 结果） | 返回键：页面栈回退，栈底时调 `bridge.exitApp()` 退回桌面（8238-8239, 8236 行）。 |
| `window.cdBusResume()` | `MainActivity.onResume()` → `notifyResume()`（MainActivity.java:332-333） | `() => true` | 回前台立即刷新：detail 页刷车辆/矩阵，home 页重新定位并刷附近站点（8241-8265 行）。 |

调用方式（iOS WKWebView 对应 `evaluateJavaScript:completionHandler:`）：

```js
window.cdBusPermission && window.cdBusPermission(true/false)
window.cdBusBackView && window.cdBusBackView()
window.cdBusResume && window.cdBusResume()
```

### 4.1 其余 `window.cdBus*` —— 测试/调试钩子（原生无需调用，但页面定义供测试注入）

按用途分组（均为 JS 内部函数赋值，原生不需要主动调用）：

- 状态注入：`cdBusSetFix(fix)`, `cdBusSetLineView(lv)`, `cdBusSetStation(st)`, `cdBusGetFix()`, `cdBusState()`, `cdBusCityTable()`, `cdBusCityIdOf()`, `cdBusRouteState()`, `cdBusResetRouteState()`, `cdBusOpenTianfuRideCode()`。
- 流程触发：`cdBusBack()`, `cdBusSearchLines()`, `cdBusNaturalCompare()`, `cdBusOpenDetail()`, `cdBusHomePageInfo()`, `cdBusLoadOthers()`, `cdBusWatchStation()`, `cdBusStartWatch()`, `cdBusStopWatch()`, `cdBusWatchTick()`, `cdBusStartAlight()`, `cdBusStopAlight()`, `cdBusAlightPoll()`, `cdBusPlanRoute()`, `cdBusNavToStation()`, `cdBusOpenRoute()`。
- 显示计算：`cdBusNearbyText`, `cdBusBuildGroups`, `cdBusShouldAutoRefresh`, `cdBusAwayWords`, `cdBusScrollTargetFor`, `cdBusCenterChipNow`, `cdBusScrollLchipsToBus`, `cdBusSearchLines`, `cdBusLineSpeech`, `cdBusSpeakDigits`, `cdBusStationDepartureText`, `cdBusSelectedBusLeftText`, `cdBusStationDepDesc`, `cdBusRefreshStationStatus`, `cdBusMinutesSinceLastDeparture`, `cdBusIsReallyArrived`, `cdBusBusAwayFromSelected`, `cdBusNearestBusForSelected`, `cdBusUpdateBusChipsText`, `cdBusChipPlacement`, `cdBusChipWhenSegments`, `cdBusLayoutTrack`, `cdBusPassJudge`, `cdBusFinishedLine`, `cdBusResetBusStopState`, `cdBusLastTimes`, `cdBusMetroIdsNear`, `cdBusMetroTagsFor`, `cdBusMetroShowStation`, `cdBusStartMetroAlight`, `cdBusStopMetroAlight`, `cdBusMetroAlightRunning`, `cdBusOpenGuideModal`, `cdBusScrollIntent`, `cdBusReloadMatrix`, `cdBusRefreshHome`, `cdBusLineView`, `cdBusIsLastBusInTransit`, `cdBusLastPick`, `cdBusPickStation`, `cdBusOutsideService`, `cdBusSwitchCity`, `cdBusOpenOtherNoRealtime`, `cdBusIsOriginStation`, `cdBusHasBusComingTo`, `cdBusLastScrollTarget`, `cdBusRouteState`（重复定义，两处）等。
- 这些钩子的存在要求 iOS 端测试脚本能注入 JS；**与桥接契约无关**，仅列出避免误认为原生回调。

---

## 5. iOS 实现检查清单

1. 注入 `window.AndroidBus` 对象，至少实现第 1 节 `start/poll` 与第 3 节全部直接调用方法（建议按 3.1 的 50 个 `@JavascriptInterface` 方法 1:1 覆盖）。
2. rpc 任务表：线程安全、按 id 索引、`running → ok/error` 一次性交付；`poll` 在终态后删除任务。
3. 业务 dispatch 表实现 1.4 节 22 个方法；按 `cityId` 前缀分流（数字=`chelaile`、`mg-`=掌上公交、`xc-`=西昌）；西昌方法白名单严格报错。
4. 所有 JSON 返回必须是合法 JSON 字符串；`data` 字段必须与 2.x 各节的字段形状一致（尤其 `order` 为数字、`etaSeconds` 可为 null、`stations[].order` 唯一）。
5. `navigate` 的 fromLat/fromLng 可能收到 `NaN`（JS 传的原生 number），解析时容错。
6. `startWatchService`/`startAlightService` 的 payload 为 JSON 字符串；iOS 用 UserNotifications/本地通知替代 Android 前台服务。
7. 原生 → JS 调用只用 3 个 `cdBus*`：`cdBusPermission(boolean)`、`cdBusBackView()`、`cdBusResume()`，用 `evaluateJavaScript` 并确保在页面加载完成后调用。
8. WKWebView 中 `window.webkit.messageHandlers.xxx.postMessage` 是异步无返回值的，无法满足同步 `bridge.status()`/`bridge.poll(id)` 语义；推荐方案：用 `WKUserScript` 在文档开始时注入一段 JS 适配层，把同步方法实现为对 `window.__iosBridgeSync(method, argsJSON)` 的调用，该同步钩子通过 `WKWebView` 的 `evaluateJavaScript` 无法直接同步回调 OC/Swift——因此更稳妥的做法是：
   - **方案 A（推荐）**：在 iOS 端预先把需要同步返回的数据（如 `appInfo`、`status`、`navApps`、`backend`、`updateVersion`、`location`）在页面加载前通过 `WKUserScript` 以 JS 变量/函数直接注入；`start/poll` 的数据也由用户脚本内的 JS 任务表管理，真正的网络请求由原生 `WKScriptMessageHandler` 异步执行后调用注入的 `window.__cdBusResolve(taskId, json)` 回填。
   - **方案 B**：用私有 `WKWebView` + `JavaScriptCore` 的 `JSContext`（UIWebView 时代做法，iOS  modern 已不推荐）。
   - 无论方案，页面 JS 完全不改，仍只认 `window.AndroidBus`。

---

## 附：关键源码定位索引

- bridge 定义：`app/assets/index.html:2262`
- rpc 实现与城市注入：`index.html:2323-2329, 2411-2438`
- 各 rpc 调用点：`index.html:2599, 2625, 2820, 3214-3243, 3305-3315, 3463, 3998, 4248, 4665, 5879, 6137, 6183, 6766, 6804, 6981, 7390, 8027, 8277, 8347, 8403-8405, 8564, 8622, 9004, 9020, 10907, 11219, 11239, 12038, 12332, 12428, 12592, 12703-12826, 12963, 13221-13222, 13263`
- Java 桥：`app/src/com/chengdu/bus/BusBridge.java:119-168`（start/poll），`:941-1137`（dispatch）
- 原生→JS 回调：`app/src/com/chengdu/bus/MainActivity.java:272-273, 307, 332-333`
- 状态结构：`WatchService.java:105-124`，`AlightService.java:410-421`，`Speech.java:139-169`
