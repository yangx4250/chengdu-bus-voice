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

用户说「压缩成一条推送」时，合并后的提交说明里**不要写**「按用户要求，把 vX 之后的 N 条提交合并成这一条」这类说明，只写正常的改动摘要。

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

- **全国双源接入（2026-12-25）**：城市选择器 = 车来了全国表（`citylist?type=all`，500 城，`ChelaileClient.allCities()` 缓存 1 天）+ 掌上公交全国表（CMD=101，579 城，`MyGolbsClient.allCities()` 缓存 1 天）合并去重，共 767 城。
  - 两边都有（313 城）→ 车来了主源，线路级缺实时回退掌上公交（`MG_FALLBACK_CITIES` 机制）。
  - 只有掌上公交（265 城）→ `mg-城市名`（城市名直接编码在 id 里）直连掌上公交，`cityNameOfId` 拆名做 CITYNAME。
  - `normalizeCityId` / `cityNameOf` / `assertCity` 都查全国动态表：定位（GPS）落在全国任意车来了城市即 covered；车来了不覆盖但掌上公交有 → mg- 兜底（凉山除外，走西昌 xc-）。
  - 分组：精选节点保留省份；车来了动态城市按拼音首字母（A-Z）；掌上公交独有城市单独一组「掌上公交补充城市」——两个接口都不返回省份。
  - 旧「暂无数据」灰条（德阳/广元/广安/甘孜/阿坝/眉山…）被双源覆盖后自动消失；眉山现在车来了全国表里有节点。
- 城市提示行重算 + 设置页底栏收起（2026-12-25 晚 5）：`resolveCityForPosition` 自动跟随定位 `saveCity` 后原来没再调 `updateCityHint()`，提示行按切市前旧城市算，会一直挂「您似乎在成都，点击切回」（重新进入时最明显）→ 现在 `saveCity` 后再调一次 `updateCityHint()`。设置页 `#diag` 是独立滚动容器（overflow-y:auto），window scroll 收不到，底栏上滑不收起 → 给 `#diag` 单独绑了一份 scroll 收起/露出逻辑（`openDiag` 里重置滚动与 lastY）。
- 城市误判「车来了没数据」重查 + 回退时段守卫（2026-12-26 凌晨 2）：重查两份城市表（车来了 500 / 掌上公交 579）发现三类误判：① `BusBridge.isCountyLevelName` 的县级后缀把地级市「新乡 / 萍乡（乡结尾）/ 景德镇（镇结尾）」和「和田地区 / 喀什地区 / 塔城地区（地区是地级行政区）」过滤掉 → 新乡/萍乡/景德镇在选城面板变成 mg-新乡市 等掌上公交城市（车来了有数据），和田地区从面板消失，喀什/塔城地区也不显示。② 掌上公交城市名带运营名或自治州全称（临沂市(公交)、保定市(保运)、宿州市(公交)、湘西土家族苗族自治州、文山壮族苗族自治州、文山州、昌吉回族自治州、大理白族自治州、黔东南苗族侗族自治州），与车来了简称（临沂/保定/宿州/湘西/文山/昌吉/大理/黔东南）比不相等 → 同一座城多出一张掌上公交卡。③ `fallbackMatchFor` 把车来了首末班之外的 `state<0`（line.desc=「不在运营时间」）当成「线路没有实时数据」 → 晚上 MG_FALLBACK_CITIES 的 33 个 cityId 只要掌上公交 hasReal=1 就可能整城换源（呼和浩特 18 路 23:04 就是这样切到掌上公交 GCJ 站表）。修复：地区/三地级市不按县级过滤；城市名去括号+脱「市」+自治州/地区前缀查重（用 chelaileNames，不含灰色占位；甘孜例外 —— 车来了甘孜节点 0 线路）；回退前用首末班判断（口径同前端 pastLastTime，跨零点处理），非运营时段不算无实时，且不写 fallbackNoReal 缓存（否则第二天白天不再回退）。测试：`test/city-fallback-audit.mjs`（编译运行生产 isCountyLevelName + 源码守卫）。
- 城市按钮 reveal 后下拉刷新提示条卡住（2026-12-26 中午）：用户反馈「等城市切换按钮出来，刷新动画会卡住」。原因：下拉提示条的纵坐标 `--pull-hint-y` 用的是 `beginPull` 时缓存的 `baseTop`（首页 = `#homeBar` 下沿）；按住下拉满 1 秒后城市按钮 reveal 会把 `#homeTop` 的高度恢复，`#homeBar` 被顶下去，而手指没动 → 没有 touchmove → 不重画，提示条留在旧位置叠在去哪儿栏上。修复：`paint()` 里每帧现量 `#homeBar` 下沿更新 `baseTop`；`initPullRefresh` 暴露 `window.__cdbusPullRepaint = updateBar`，`scheduleCityBtnReveal` 的 1 秒回调里 reveal 完立即调一次。ui-smoke 加源码守卫。
- 「我的位置」自动替换成地址 + 收藏按钮调整（2026-12-27 下午 4）：高德 SDK 只有 `GeocodeSearch.getFromLocation(RegeocodeQuery)` 同步接口（没有 `search()`，写错编译报 cannot find symbol），`AmapBridge.reverseGeocode(lat,lng)` 返回 `{name,address,street}`，`BusBridge` 加 `regeo` 分派、前端 `CITY_FREE_METHODS` 加 `regeo: 1`；前端 `myLocationName()` 先 `wgs84ToGcj02` 再 `rpcWithTimeout("regeo",…,4000)`、按坐标缓存。`planRoute`/`resolveStart` 起始地为当前位置时用地址替换「我的位置」并回填起始地输入框；旧收藏里 origin.name==="我的位置" 的异步替换后回写。收藏按钮原来 `position:absolute; right:10px; top:10px` 会盖住「步行 1.7 公里 / 直达」，改为放进 `.planhead` 末尾、`margin-left:auto` 靠右、`.plan` 去掉 `padding-right:86px`。
- 收藏方案卡片改紧凑行（2026-12-27 下午 3）：用户截图收藏卡直接铺完整方案太占地。改为一行「起点 → 终点」（`savedPlanRouteText`：origin.name → dest.name，旧数据退回首段 from/末段 to）+ `›` 箭头，容器 `.savedplan/.sp-head/.sp-route/.sp-chev`；点开才在 `.sp-detail` 里渲染完整 `renderPlan`，再点收起。测试 `test/route-tab-fav.mjs` 加断言。
- 去哪儿页固定视口 + 内部滚动（2026-12-27 下午 2）：用户反馈「去哪儿页滑动时页面会动」。原来 #route 用 window 滚动 + #rtop sticky，整页会被手指拖着走。改为与 #detail 同款：#route position:fixed 占满视口、flex column、overflow:hidden，顶部输入区 flex:0 0 auto 固定，下面新增 `#routeScroll` flex:1 min-height:0 overflow-y:auto 内部滚动（savedPlans + routeBox 都包在里面）；showView 切到 route 时把 window 和 #routeScroll 滚动归零。测试 `test/route-tab-fav.mjs` 加断言。
- 去哪儿移到底栏 + 方案收藏（2026-12-27 下午）：底栏从 3 tab 改 4 tab（公交 / 轨道交通 / 去哪儿 / 设置），`#tabRoute` 接 `openRoutePlanner`；`route` 加入 `ROOT_VIEWS`、进入时清 viewStack，取消去哪儿页 `#rback` 和首页 `#routeEntry`。每个方案卡加 `☆ 收藏` 按钮，独立存 `cdbus.planFavorites`（不进首页 `cdbus.favorites`），去哪儿页顶部 `#savedPlans` 展示已收藏方案并可取消。底栏气泡拖动 `cands` 更新为 4 tab。测试 `test/route-tab-fav.mjs`，ui-smoke/dom-smoke 同步更新旧入口断言。
- 首页运营状态细化（2026-12-27 凌晨）：末班车驶过本站（过了 lastTime 且当前站无在途车/无预测）显示「不在运营时段（首班 … · 末班 …）」并带 ended 灰态，不再显示「暂无到站时间」；首班车发车前 30 分钟（含跨夜线路）显示「预计 HH:MM 首班发车」。`ChelaileClient.stationStatus` 补带 line.firstTime/lastTime；前端 `beforeFirstWindow()` / `firstDepartureText()` / `noServiceText()` + `appendArrivalCell` 的 `ended` 判定（有车/首班前窗口不判收班）。ui-smoke 同步放宽收班表达式并改旧「首页不该变灰」断言。测试 `test/home-service-status.mjs`。
- 全返回场景页面滑动预览动画（2026-12-27 凌晨）：系统级 Predictive Back 在单 Activity + WebView 页面栈上画不出「JS 切页」预览，所以在页面侧补 `playBackPreview(fromEl,toEl,sheet)`：clone 当前页/覆盖层作为 ghost 往右滑出淡出（`back-out-right` / `back-sheet-out`），下一页从左侧跟进（`back-in-left`），300ms 后清理。`goBack()` 3 条路径与 `backHandler()` 全部弹层/详情历史/设置层级分支都接入。ui-smoke 的协议弹窗头部窗口从 800 放到 1400 字符。测试 `test/back-preview-animation.mjs`。
- 返回逻辑改为「从哪来回哪去，除了三个平级」（2026-12-27 晚）：用户要求所有返回逻辑按进入来源回退，只有三个平级主页面（公交首页 `home`、轨道线路选择页 `metroPick`、去哪儿 `route`）例外。改动：`ROOT_VIEWS` 去掉 `metro`，只剩三个平级；地铁详情页（`metro`）改为压栈的子页，`goBack()` 删除「metro 固定回 metroPick」硬编码、统一按 `viewStack` 回来源；`closeDetail()` 与 `#back` 兜底从固定 `showView("home")` 改为 `goBack()`，从首页/搜索结果/去哪儿方案进入的详情页返回时各回各的来源；`#mback`（地铁详情页返回）从固定 `openMetroPick()` 改为 `backHandler()`，标签改「← 返回」；`closeDiag()`、`exitSearchView()` 兜底同样走 `goBack()`；`showView` 里离开去哪儿只在切到平级（home/metroPick）时清空路线状态，进子页（详情/搜索/设置）再返回保留方案。`goBack` 剩两条返回路径（栈回来源 + 栈底兜底回首页），同步更新 `test/back-preview-animation.mjs`、`test/restore-last-location.mjs`、`test/ui-smoke.mjs`（地铁返回断言：地铁详情页回线路选择页、再点公交 tab 回首页）。
- 去哪儿待选区滑不动 + 底栏自动收起（2026-12-27 晚 2）：用户反馈「待选区滑不动」，根因是 `renderPoiCandidates` 里把 `box.className` 写成空串，CSS `#poiBox.suggestfloat` 的绝对定位/`max-height:60vh`/`overflow-y:auto`/`touch-action:pan-y` 全失效，候选退化成铺在 `#rtop` 里的普通 div，越界被 `#route` 的 `overflow:hidden` 裁掉。修复：两处分支都改成 `box.className = "suggestfloat"`；height 按「输入框以下到屏幕底部」算（`window.innerHeight - input.bottom - gap`，下限 180px），避免 60vh 在输入框偏下时顶出屏幕；CSS 加 `overscroll-behavior: contain` 防手势穿透。底栏自动收起：新增 `poiBoxOpen` + `setPoiBoxOpen()`，候选浮层展开时 `tuckTabbar(true)` 收起悬浮底栏（此时 maxHeight 不再留 96px），`hidePoiCandidates`/`resetRouteState` 里恢复；`bindTabbarScrollHide` 里给 `#routeScroll` 补了独立滚动监听（去哪儿是固定视口内滚，window scroll 收不到），待选区展开时回滚不露出底栏。测试 `test/route-tab-fav.mjs` 补断言。
- 首页附近站点串线修复（2026-12-27 晚 3）：用户截图指出「都江堰201A」显示在「龙溪村委会」卡片上、应该在下面的「龙溪村村委会」。实测 `stop!encryptedHomePage.action` 的 `nearSts[].lines[]` 会把同名/近似名站的线路混在一起：都江堰201A 的真实站点 sId 是 `028-23801`（龙溪村村委会），却被挂到 `028-23590`（龙溪村委会，同 physicalStId 的另一个 sId 站台）；旧接口 `homePageInfo` 的 `lineNameList` 归到的是 028-23801。修复：`ChelaileClient.nearbyFromHomePage`（`lib/chelaile.mjs` 同步）解析完后，按线路自己的站表（`line!encryptedLineDetail.action`）核对 `targetStation.order` 对应的 sId，与卡片 sId 对不上就剔除该线路（同时重算 `lineNameList`/`lineNames`/`allArrivals`）；站表拿不到或站序对不上时保留原样（宁可多显示）。站序→sId 表在 Java 用静态 `LINE_STATION_CACHE`（6 小时 TTL，首次并行 6 线程拉取）缓存，lib 用模块级 Map。实测龙溪村委会卡变 716/P36，龙溪村村委会保留 201A→李冰广场。`physicalStId` 不能用来过滤（天府广场/春熙路大量同 sId 不同 physical 的正常站会被误删）。测试 `test/home-line-attribution.mjs`（假 fetch 跑 lib nearby 验证）。
- 去哪儿候选框适配 + 底栏收起后留白（2026-12-27 晚 4）：用户反馈「待选词方框重新适配一下」和「隐藏底栏后有一截空白」。① 候选浮层 `#poiBox.suggestfloat` 由 `left/right:12px` 改为 `0`（与输入框同宽，之前比输入框窄还露出后面策略芯片边）；位置/高度计算从 `renderPoiCandidates` 内联 IIFE 抽成 `layoutPoiBox()`，用 `visualViewport.offsetTop+height`（无则 `innerHeight`）算可视区底部，`window resize` / `visualViewport resize+scroll` / `startInput`/`destInput` 的 `focusin`（延时 260/520ms）和 `focusout`（300ms）都会重算 —— 以前只在渲染时算一次，软键盘收起后浮层还停在小高度，下面空一大截。② `tuckTabbar()` 同步 `body.tabbar-tucked`，CSS 加 `body.tabbar-tucked #route { padding-bottom: calc(12px + env(safe-area-inset-bottom)) }`，底栏隐藏后 `#route` 不再留 96px 给底栏。测试 `test/route-tab-fav.mjs` 更新断言。
- 收藏方案「我的位置」没换地址（2026-12-27 晚 5）：用户截图收藏的方案仍显示「我的位置 → XX」。根因：高德搜索 SDK 9.7.1 的 `GeocodeSearch`（`PoiSearch`/`RouteSearch` 同理）构造时必须先调用 `ServiceSettings.updatePrivacyShow/updatePrivacyAgree`，否则 `bl` 构造器里的隐私校验直接抛 `AMapException`。App 从没调过 → 高德 POI 搜索一直失败（截图里候选地点与车来了 `query!nSearch` 完全一致，地址格式「郫都区-蜀贤路一段36号」），`regeo` 永远返回空 → `myLocationName` 返回空 → 显示「我的位置」。修复：① `AmapBridge` 构造器里补隐私合规声明；② `BusBridge` regeo 增加 Android `Geocoder` 兜底（`systemReverseGeocode`）；③ `pois`/`transit` 改回车来了优先、高德兜底（高德可用后方案段没有 lineId、`BusRouteQuery` 城市写死「成都」，外地会算错；候选多轮模糊搜索是按车来了单次 3 条调的）；④ 前端 `myLocationName` 不再缓存空结果；⑤ `renderSavedPlans` 起点名为空时也尝试逆地理替换。测试 `test/route-tab-fav.mjs` 补断言。
- 去哪儿候选精准匹配 + 地址并到公里数后 + 底栏留白按实测（2026-12-27 晚 6）：用户截图要求「候选词优先精准匹配，然后把地址放在公里数后面」，随后反馈「去哪儿页没有隐藏底栏时也有空白」。① `renderPoiCandidates` 排序从「纯按距离」改为四档：名字与关键词完全一致（0）> 前缀（1）> 包含（2）> 其它（3），同级再按距离（以前搜「武侯祠」会把 30 公里外地址在武侯区的学校排第一）；② 条目结构改为 `pname` + `.pmer`（`pdist` + `paddr` 同一行，地址跟在公里数后，过长 `text-overflow: ellipsis`）；③ `#route` 的底部留白原来写死 `96px + safe-area`，比浮空底栏（bottom 20 + 高约 66）高一截，底栏可见时底部也空一条 → 新增 `syncTabbarReserve()` 按 `#tabbar.getBoundingClientRect().top` 现算 `--tabbar-reserve` 写到 documentElement，`#route` 用 `padding-bottom: var(--tabbar-reserve, calc(96px + env(...)))`，在 bindTabbar 初始化、showView、resize、首帧 rAF 里调用。测试 `test/poi-distance-sort.mjs`、`test/route-tab-fav.mjs` 补断言。
- 调出输入法时底栏不抬高（2026-12-27 晚 7）：用户截图首页搜索框聚焦、键盘弹出，底栏浮到键盘上方盖住列表，要求「调出输入法时底栏不抬高」。原因：键盘弹起后 WebView 视口被压矮，`position:fixed;bottom:20px` 的底栏自然抬到键盘上方。修复：`detectKeyboard()` 用 `window.innerHeight` 相对「无键盘基准」变矮 >120px 判断键盘弹出（宽度变化/高度回升时重记基准，防旋转误判），给 `body` 切 `kbd-open`；CSS `body.kbd-open #tabbar` 用和 `.tucked` 相同的 `translateY(78px)+opacity:0` 藏下去，键盘收起恢复；键盘弹出期间 `syncTabbarReserve()` 跳过（底栏是藏着的，量不准）。启动时调一次记基准，`resize` / `visualViewport resize` 监听。测试 `test/route-tab-fav.mjs` 补断言。
- 老人模式（2026-12-27 晚 8）：用户选择方案 2 + 3（「一屏一站大卡片」+「语音优先/常用地点」）。设置页新增 `setElder` / `elderToggle` 开关，存储键 `cdbus.elderMode`；开启时保存原字号并锁定超大 `1.6`，关闭恢复。首页新增 `#elderHome`：当前站点大卡片（上一站/下一站、线路号/方向/预计到站大字）、「听下一班」「我要坐这趟」按钮、前三个收藏方案作为常用地点一键入口；首次进入和切站调用现有 `speak(nearbyText(...), true)` 播报。老人模式首页隐藏普通站点列表、复杂卡片、乘车码浮钮和底栏，保留搜索栏/城市切换。测试 `test/route-tab-fav.mjs` 补老人模式断言。
- 设置页分组分类（2026-12-27 晚 9）：用户给了一张系统设置截图要求「设置页像图中一样分类」。把原来一个 `#setHome .setlist` 大卡片里的 11 项拆成 4 个 `setgroup`（标题在卡片上方灰色小字，组内一张圆角卡片）：显示＝老人模式/字体大小/外观模式；出行＝乘车码/乘车码按钮/首页自动刷新定位；播报＝盯站播报/下车提醒播报；其它＝使用说明/后台诊断/关于。新增 `#setHome .setgroup { padding: 0 var(--pad) }` 与 `.setgrouptitle`；`.setlist` 内边距改 0（原 padding 由 setlist 提供，改由 group 提供，避免双重缩进）。所有项 id/顺序（显示→出行→播报→其它内的相对顺序）保持兼容现有测试断言。
- 老人模式交互细节（2026-12-28）：① 首页附近站点卡片标题改为不可点击、去掉右箭头（`elder-card-head` 去 `cursor:pointer`/`onclick`/`.elder-card-arrow`），收藏卡片中「我常坐的车」的站点收藏恢复可点击（`station-clickable` + `openStationView`）；② 仅老人模式下 `speakCurrentStation` 播报带「开往 XX 方向」，普通模式文案不变；③ 老人详情页文案/布局与本 App 风格对齐（`elder-detail-kicker` 提示条、`播报当前站`/`选择站点`/`切换方向`/`收藏线路` 等），保持玻璃 UI；④ 老人模式下底栏隐藏范围从 `body.elder-home` 扩到 `body.elder`（设置页等所有页面都不显示底栏），并减小 `#diag` 底部留白。
- 老人模式收藏卡片与盯站玻璃（2026-12-28 凌晨）：① 老人首页「我常坐的车」收藏站点改成参考图卡片：线路号玻璃徽标 +「XX 上车」+「→ 方向」+ 大号状态（用附近实时到站匹配，匹配不到显示「暂无在途车辆」）+ 玻璃「读给我听」按钮，仍可点卡片进站点；② 详情页盯站开启态（「不用叫我了」）由纯白 `#fff` 改为浅色玻璃渐变 + 玻璃边框/阴影，深色模式用 `--glass-dark` 系列；③ 老人模式下底栏全局隐藏（含设置页），`#diag` 底部留白收小。
- 老人详情页独立 UI + 长线路名换行（2026-12-28 凌晨 2）：用户指出「不要和图二一样」要改 UI 不只是改字 → 重构 `#elderDetail`：顶部返回 + 「实时到站」kicker、线路 hero 卡（线路号 + 方向 + 运营时间）、上车站卡（标签「上车站」+ 站名 + 换站）、`elder-detail-grid` 2×2 操作网格（读给我听 / 车快到时叫我 / 换方向 / 收藏），不再沿用参考 App 的纵向堆叠。换站面板 `#elderStationPicker` 打开时，`backHandler` 先关闭面板（`elderStationPickerOpen` 布尔量）。老人首页长线路名、元信息、收藏线路徽标由省略号改为自动换行（`white-space:normal; overflow-wrap:anywhere`）。
- 老人详情页去图标改版（2026-12-28 凌晨 3）：用户嫌原布局「不好看，不用带图标」→ hero 改成上下两行 flex（上行线路号 + 方向、下行运营时间单独一行不再折成两截）；操作按钮去掉 🔊/🔔/⇄/☆ 图标，改成纯文字 2×2 网格（`white-space:nowrap`，按钮字号用 `--fs`），收藏按钮文案去掉星标只显示「收藏/已收藏」。
- 老人详情页回退 + 无车发车时间 + 字号锁死 + 返回保持滚动（2026-12-28 早）：① 详情页 UI 整体退回两个版本前（6ca25a1）的卡片+纵向按钮版本（`elderDetailCardService`、`播报当前站`/`车快到时叫我`/`切换方向`/`收藏线路`），不再用 hero+2×2 网格；② 老人首页与详情页没车时文案与普通模式一致：`elderEtaText` 使用 `preStartText` / `firstDepartureText` / `noServiceText` / `暂无到站时间`，并新增 `fillElderDeparture` 调 `stationStatus` 补拉 `preStartTime/preArrivalTime/departureText`；详情页无车时同样用 `stationDepartureText` / `view.departure` / `departureText`；③ 老人模式字号锁死 160%：`fontScale()` 与 `applyFontScale()` 在 `elderModeEnabled()` 时强制 1.6，`setFontScale` 被拦截并提示「老人模式已锁定超大字号」；④ 从详情页返回首页时恢复进入详情页前的 `window.scrollY`（`homeScrollMemory`），不再回到顶部。
- 老人详情页文案精简（2026-12-28 上午）：去掉「公交实时 · 当前方向」提示行（`elder-detail-kicker` 元素删除，CSS 保留兼容），返回按钮「← 回到线路」改为「← 返回」，收藏按钮去掉 ☆/★ 星标只显示「收藏/已收藏」。
- 老人详情页盯站按钮文案（2026-12-28）：「车快到时叫我」改为「车快到了叫我」（HTML 静态文案与 `renderElderDetail` 动态文案同步）。
- 全局按钮震动 + 详情页即时回显（2026-12-28）：① `AndroidManifest.xml` 加 `VIBRATE` 权限，`BusBridge.vibrate(int ms)` 原生震动；前端在 document 上 `pointerdown` 捕获阶段委托监听所有 `button`/`[role=button]`/带 onclick 元素/常用可点类（`tabbtn/chip/gcell/elder-line/...`），统一调 `hapticTick()`（新加按钮自动生效）；② 进入详情页首帧：`openDetail` 清空 `view.buses`/`view.departure` 并接收 `opts.preview`，老人首页点线路把当前位置的 toward/首末班/到站文案传进去，`renderElderDetail` 在 `view.data` 未回来前先用预览，避免先闪「方向信息加载中」或旧车；③ 切换方向即时回显：`optimisticDirectionSwitch` 先用方向列表的终点/首末班更新界面（并显示「正在切换方向…」），不等 detail/matrix 网络往返，`loadMatrix` 数据回来后再修正。
- 老人首页收藏区置顶（2026-12-28）：用户详情页收藏后回首页看不到「我常坐的车」——原 DOM 里 `.elder-fav-section` 排在 `#elderStops` 之后，被附近站点卡片挤到页面下方。把收藏区移到 `#elderStops` 之前（城市/设置头部下面紧跟收藏），并补测试断言顺序。
- 老人收藏卡片统一 + 详情页已过本站兜底（2026-12-28）：① `renderElderFavorites` 改成线路/站点收藏都用参考图同款卡片：线路号徽标 + 「站名 上车」+「→ 方向」+ 大号状态 + 玻璃「读给我听」按钮；新增 `elderFavoriteMatch`（先按 lineId、再按线路名匹配附近到站，找不到时按 group.lineNameSet 兜底），线路收藏卡片可点击进线路详情；② 老人详情页车辆状态不再显示「已过本站」：已过本站的车不算本站可用车，走下方「下一班发车时间」兜底（`stationDepartureText`/`view.departure`/`departureText`），和普通模式一致。
- 老人详情页长站名适配（2026-12-28）：`.elder-detail-route` 允许 `flex-wrap: wrap`，`.elder-detail-toward` 给 `flex: 1 1 150px; min-width: 0`，长线路名时方向整体换到下一行占满宽度，不再被挤成竖着一字一列；`.elder-detail-line` 加 `max-width:100%; overflow-wrap:anywhere`；`.elder-detail-board` 改 `flex-wrap: wrap` + 字号 `--fs`、`#elderDetailBoard` 加 `flex: 1 1 140px; min-width:0; overflow-wrap:anywhere`，`选择站点` 按钮减小 padding/字号（min-height 46、padding 0 12、无固定 min-width），长站名不再挤成三行。
- 老人首页“附近站点”分组标题（2026-12-28）：用户要求收藏与附近站点之间用“附近站点”隔开——在 `.elder-fav-section` 与 `#elderStops` 之间加 `<div class="elder-stops-title">附近站点</div>`，样式与 `.elder-fav-title` 一致（上边距 22px）。
- 老人详情页线路号移到返回后面（2026-12-28）：新增 `.elder-detail-top` flex 横排，把 `elderDetailBack` 与 `elderDetailLine` 放在同一行（线路号字号降到 `--fs-lg`、返回字号 `--fs`、padding 收紧以适配长线路名）；`.elder-detail-route` 只保留方向行。
- 招呼站按坐标拆分（2026-12-28）：用户反馈老人首页「招呼站」一张卡把 9 条线/27 个同名站台全归在一起。结果：接口 `encryptedHomePage` 的 nearSts 把共享 sId（028-4519）的招呼站按站名归成一张卡，各条线 `targetStation.order` 的坐标其实不同。Java `ChelaileClient.lineStationSids` 缓存扩展 `coordByOrder`（读 `wgsLat/wgsLng`，raw/specialOrder 双写）；`nearbyFromHomePage` 与 `nearbyLegacy` 调 `splitGenericStopsByCoord(stops, lat, lng)`：对通用站名（招呼站/临时上下客处/临时站/招呼）按各线 targetStation 坐标分组，同坐标同卡、不同坐标拆多卡，按用户坐标 haversine 重算距离并按距离排序，`namesakeStSize` 置 1；超过 `max(1000, 原距离+300)` 米的坐标组丢弃；查不到坐标的线路保留兜底卡。`lib/chelaile.mjs` 同步一份 `splitGenericStopsByCoord`。测试：`test/generic-stop-split.mjs`。
- 盯站 toast 文案（2026-12-28）：开启盯站后的 toast 改为「盯站中 · 往 <方向> · <当前站点>」（原来是 盯站中 · 线路 · 站点 · 往 方向 · 每 15 秒）。
- 老人首页到站补拉缓存修复（2026-12-28）：用户反馈详情页有下一班时间/首页却没有——`fillElderDeparture` 的 `etaFillCache` 命中分支以前只重画 `hit.pre`，不重画 `hit.eta/hit.arrived`，二次渲染（如切页/刷新）后带实时车的线路又变回「暂无到站时间」；现在拆出 `paintElderDepartureStatus`，缓存命中按 eta/已到站/pre 全部重画，并处理 pending 期间二次渲染（`elderFillWaiters` 等结果回来一起更新），调用条件放宽为 `status.cls === "none"`。缓存键加上 `stationOrder` 防止同 sId 不同站台串数据。
- 换向去掉占位并加速（2026-12-28）：用户反馈换向会闪「正在切换方向…」且慢。① 删除老人详情 `renderElderDetail` 里 `view._dirSwitching` 的占位状态文案及相关标记；② `switchDetailDirection` 改用 `getDetail`（命中 3 天缓存就瞬时返回，失败回退 rpc detail），并同时并行预取新方向 `matrix`（fromOrder=1、window=80），`loadMatrix` 支持 `options.data` 直接吃预取结果；若新站站序超出 `queriedTo` 则丢弃预取再走正常查询；③ `loadDetailDirections` 结束后后台预热各方向详情缓存，点换向时少一轮网络。
- 老人首页头部浮空 + 乘车码厚磨砂（2026-12-28）：① `.elder-head` 去掉 `border-bottom` 硬横线，`.elder-city` 改成与设置按钮一致的玻璃胶囊（高度 52、圆角 999、`--glass-surface`/`--glass-shadow`）；② `#elderRideFab` 背景改为更不透明的浅蓝渐变 + `backdrop-filter: blur(30px) saturate(175%)` + 更强内高光/投影，深色模式对应更实玻璃，修掉底下文字透出。
- 老人首页头部吸顶（2026-12-28）：`.elder-head` 改为 `position: sticky; top: 0; z-index: 30;`，`#elderHome` 的滚动内容从城市/设置按钮下层经过，头部保持透明无硬横线。
- 普通模式城市按钮统一（2026-12-28）：`.homecitybtn` 改为与 `.elder-city` 相同的浮空玻璃胶囊（height 52px、padding 0 18px、圆角 999、glass-surface/border/shadow、字号 `calc(var(--fs-xl) * 1.05)`、line-height 1），去掉原来的双箭头 SVG（隐藏 `.citysw`），用和老人模式一致的 `::after "▾"` 小三角。同步更新 `national-cities` / `ui-smoke` 的字号断言。
- 老人模式手动播报语序（2026-12-28）：`speakCurrentStation` 在老人模式改为「<线路名>，开往<方向>，<当前到站状态>到<站名>站。」；已过站/已到站会读成「已经过/已到 XX 站」，无预测读成「暂无到站时间到 XX 站」；普通模式仍为「线路名，站名站，状态。」。老人首页收藏卡「读给我听」同步为「线路名，开往方向，状态到站名站。」（已到站归一为「已到」）。
- 冷启动首页到站时间变慢优化（2026-12-28）：`stationStatus` 原先先拉一次 `line!encryptedBusDetail.action` 再调 `arrivals()` 把同一个请求又发一遍；另外 `rawTargetOrder/realBusOrder` 首次会 `ensureOrderMaps` 再拉一次线路详情。修复：抽出 `parseArrivals()` 复用已拿到的响应；`lineStationSids` 解析站表时顺手补 `rawToRealOrders/realToRawOrders`，首页各线 `stationStatus` 只剩一次 HTTP 请求；`BusBridge` 任务线程池 4→8，多条线路并发补拉更快。
- 普通模式城市按钮常显（2026-12-28）：用户要求普通模式城市切换不再随滚动隐藏——删除城市按钮滚动缩小/渐隐/折叠/1 秒 reveal 逻辑，`syncCityBtnCollapse` 仅清空 `#cityBtn` 的 transform/opacity/pointer-events；同步移除测试里的旧隐藏断言，改为断言常显。
- 普通模式城市按钮吸顶 + 搜索卡片跟随（2026-12-28）：`#homeTop` 改为 `position: sticky; top: 0; z-index: 21`，`#homeBar`（搜索卡片）`top: var(--homeTopH, 61px); z-index: 20`，始终贴在吸顶城市按钮下方；`syncHomeStickyTop()` 按 `#homeTop.offsetHeight` 更新 `--homeTopH`，在切页、resize、字体变化时同步。
- 搜索卡片层级修正（2026-12-28）：用户要「搜索卡片放在城市按钮后面」——`#homeBar` 改回 `top: 0`（`z-index: 20`），`#homeTop`（`z-index: 21`）吸顶城市按钮盖在上层，滚动时搜索卡片从城市按钮后面经过并藏在 `#homeTop` 背景后；不再用 `top: var(--homeTopH)` 把它钉在按钮下方。
- 搜索卡片移到城市按钮右侧（2026-12-28）：用户两次纠正后确认红框位置是顶部同一行右侧——把 `#homeBar` 整块 DOM 移进 `.topline`（`#homeTop` 内，紧跟在 `#cityBtn` 的 `h1.homecity` 后）；`#homeBar` 取消 sticky，改为 `flex: 1 1 auto; min-width: 0; margin-left: 8px`；`.homehead .topline h1` 改为 `flex: 0 0 auto; text-align: left`；搜索卡压成 `height: 52px; padding: 4px 6px; display:flex; align-items:center`，输入框 `padding: 9px 12px`；城市按钮与搜索卡片一起随 `#homeTop` 吸顶。同步更新 ui-smoke 的顶栏/吸顶断言。
- 搜索去卡片背景 + 城市/搜索透明吸顶（2026-12-28）：`#searchCard` 外层背景/边框/阴影/backdrop-filter/噪点层全部去掉，只留输入框与搜索按钮；`#homeTop` 背景改透明且 sticky，城市按钮和搜索卡片同处一行吸顶，滚动信息从它们下层经过；`#homeBar .card` padding 改 0。同步更新 ui-smoke / restore-last-location 断言。
- 方向前缀箭头改「往」（2026-12-28）：普通首页站点卡 `.sarrow` 文本 `→` 改 `往`；老人首页线路行、收藏卡方向和详情页方向标题同步改为「往 + 方向」。区间文案（起点 → 终点）和换乘段保持原样。同步更新 ui-smoke 首页方向断言。
- 老人详情去掉「实时到站状态」标题行（2026-12-28）：删除 `#elderDetail` 里的 `.elder-detail-status-label` 及其 CSS，状态数字直接接在上车站卡片下方。
- 老人换站面板自动滚到当前站（2026-12-28）：`openElderStationPicker` 记录 `.elder-station-item.current`，面板打开后按 `offsetTop - (clientHeight - offsetHeight)/2` 设置 `scrollTop` 让当前上车站居中（含 rAF 兜底）。
- 换站列表车辆快到站标绿（2026-12-28）：新增 `stationHasApproachingBus(st)`（列车未过站、到站或 ETA≤150 秒即算快到），`openElderStationPicker` 给对应条目加 `.approaching`；CSS 浅色 `#0a8f4c`、深色 `#5fd08a`。- 设置老人模式副标题精简（2026-12-28）：`#setElderSub` 去掉「+ 乘车码快捷入口」，静态与 `applyElderMode` 动态统一为「大字站点卡片」。
- 换站绿色标记口径修正（2026-12-28）：绿色改为车辆实际位置而不是 ETA 阈值快到的两站——`approachingOrders()` 用 `busChipPlacement`：在站标 `atOrder`，途中标 `between.to`（正在开往的下一站），每辆车只标一处；`openElderStationPicker` 一次算出 map 传给 `stationHasApproachingBus(st, map)`。
- 车辆过站后自动切下一辆（2026-12-28）：`loadMatrix` 里 `selectedBusId` 仍存在时不再无条件保留——若该车 `order > fromOrd` 或当前站 slice.passed，自动改用 `nearestIndex`（下一辆未过站车），并清掉旧的 `pickedBusId/highlightBusId`；未过站的车仍保持选中不跳。- 进入详情页/换向闪「暂无到站时间」修复（2026-12-28）：原因有两处——① 换向时 `optimisticDirectionSwitch` 清空 `view.buses` 后立即重绘，新 matrix 还没回来，状态回退成「暂无到站时间」；② 老人首页进详情时预览只用于首帧，部分入口（收藏卡 `openLineView`/`openStationView`）没带 preview，先画默认文案。修复：换向时记录当前 `#elderDetailStatus` 文案到 `view._holdElderStatus`，`_loadingDirection` 期间 `renderElderDetail` 沿用旧文案，matrix 到达后清掉；`openLineView`/`openStationView` 支持 `preview` 参数，老人收藏卡点击时用 `cardPreview()` 把当前状态/首末班传给详情页首帧；`openLineView` 改用 `getDetail` 缓存。
- 老人详情「在哪里下车」按钮（2026-12-28）：在操作按钮下方、乘车码上方新增 `#elderDetailAlight`，复用换站面板（标题改「在哪里下车」，模式 `elderStationPickerMode="alight"`，选中调用 `startAlight`）；按钮文本按当前线路的下车提醒状态显示，未设置「在哪里下车」，设置后显示「<站名>到了叫你」（`.active` 红/深色高亮），再点一次取消提醒；`updateAlightUI` 同步重画老人详情。测试断言已补。- 无车播报预计到站（2026-12-28）：`speakCurrentStation` 没车分支改为取 `stationDepartureText` / `view.departure` / `departureText(line)`，有预测时播报「预计 HH:MM」；因老人模式模板后面会接「到<站名>站」，去掉预测文本尾部的「到站」（避免「到站到 XX 站」）。收藏卡「读给我听」同样去掉尾部「到站」。
- 招呼站刷新不漂移（2026-12-28）：`loadMatrix` 记录 `matchedCurrentStation`（按站序+站名命中当前 `state.station`），命中后不再走「同名招呼站按定位坐标重挑」，用户手动选的招呼站刷新后保持在原站。
- 老人详情可纵向滚动（2026-12-28）：`#elderDetail` 由 `overflow:hidden` 改为 `overflow-x:hidden; overflow-y:auto; -webkit-overflow-scrolling:touch`，内容超出时按钮不再被乘车码挡住。
- 未到站不再误报已到站（2026-12-28）：`elderBusArrivalInfo` / `renderElderDetail` 不再用 `bus.order === fromOrder` 判到达，改用 `isReallyArrived(slice, fromOrder)`；未到站但 order 已到本站时按 `eta` 显示「N站 · 大约 X 分钟」或距离米数。
- 老人详情发车时刻表按钮（2026-12-28）：在方向/运营时间区域右侧（红框位置）加 `#elderDetailTimetable`，与线路详情 `#dtimetable` 复用 `openTimetableModal()`（首帧未加载完时用 `view.lineId/routeDirId` 兜底）；`updateTimetableButton` 同步控制两个按钮，西昌（xc-）不显示；`renderElderDetail` 按当前线路实时同步显隐。测试断言已补。
- 老人时刻表按钮两行居中（2026-12-28）：`#elderDetailTimetable` 文案改为 `发车<br>时刻表`，CSS `white-space:normal; text-align:center; line-height:1.3; font-size:var(--fs-sm); border-radius:18px`，两行居中显示。
- 老人时刻表按钮移到运营时间后（2026-12-28）：去掉 `.elder-detail-headrow`，方向站名恢复整行宽度（长方向不再被按钮挤换行）；新增 `.elder-detail-service-row` 把「运营时间」和两行发车时刻表按钮放同一行，按钮仍在运营时间后面。
- 换向遇自动刷新切不过去修复（2026-12-28）：详情页 5 秒自动刷新 `relocate().then(loadMatrix({auto:true}))` 与换向并发时，换向前发出的旧方向 matrix 晚到后把 view.data / station / lineView 全盖回旧方向（无请求版本校验）。新增 `detailMatrixEpoch`：`optimisticDirectionSwitch` 递增并置 `_loadingDirection=true`；`loadMatrix` 支持 `_epoch`，请求返回后 `reqEpoch !== detailMatrixEpoch` 直接丢弃，自动刷新且加载中跳过；换向二次点击/旧请求返回也不会再清掉新换向的 loading；`startDetailAutoRefresh` 在 `_loadingDirection` 期间跳过。测试 `test/switch-direction-station.mjs` 补断言。
- 盯站可换车盯（2026-12-28）：盯站不再固定最近一辆。详情页点「盯站」时把当前选中的车（`watchBusFromView()`，优先 `highlightBusId`）写入 `watch.target.busId/busPlate`；盯站中点击其他车辆芯片会调用 `switchWatchBus(hitBus)` 换盯该车并重启后台服务；车辆芯片加绿色「盯」徽标；`watchTick` 按 busId 选车，指定车不在列表时显示「盯的车暂无位置」不偷换最近车；`watchPayload`/`BusBridge.startWatchService` 透传 `busId`，`WatchService` 读取并持久化 `busId`，启动时 `currentBusId = targetBusId` 按指定车追踪。新增 `test/watch-bus-select.mjs`，并补 `watch-one-stop` 测试桩 `watchSpeak`。
- 已过本站不显示盯徽标（2026-12-28）：`busIsWatched` 增加 `busAwayFromSelected(bus).passed` 判断，已过本站的车辆芯片不再显示绿色「盯」徽标（截图里 P8265 已过本站却带盯标记）。
- 没车盯站继续等待（2026-12-28）：指定车辆已过本站后自动解除 busId（`watchTick` 检查 `view.buses` 中该车 order > 本站 order，`startBackgroundWatch` 重启为普通盯站），有下一辆就盯下一辆、没车就保持盯站显示「暂无车辆」等下一辆出现；`watchBusFromView`/`switchWatchBus` 忽略已过站车辆；`WatchService` 对从未出现过的指定车连续 2 轮后清空 targetBusId/持久化 busId 退回普通盯站。
- 老人首页有车不显示时间（2026-12-28）：`elderEtaText` 原先把「已过末班时间」放在有车无 ETA 判断之前，导致附近数据只有 stationsAway>0 而 etaSeconds=null 时（车来了 stnStates 只给 value 不给 travelTime）直接显示「不在运营时段」且 `fillElderDeparture` 不触发。现在 `stationsAway>0` 先返回「还有 N 站」cls none 触发补拉 stationStatus；preStart/preArrival/_fillPre 也排在收班判断前。
- 末班在途误报（2026-12-28）：`isLastBusInTransit` 原仅看 `now>=lastTime && buses.length`，末班车刚发车/尚未发车时会误标（19:31 lastTime 19:30 仍显示末班在途）。 ahora 增加 10 分钟宽限期（跨夜同理），并且 `view.data.line` 有未来 `departLeft`、`preArrivalTime`、`preStartTime` 或 `view.departure` 含「发车」时返回 false（还有一班未发车）。测试 `test/elder-home-eta.mjs`。
- 起始站3站内一有车立刻播报（2026-12-28）：前台 `watchTick` 和后台 `WatchService` 的起点提醒不再查起点站 arrivals（车驶离起点后会被过滤掉导致常常不播），改为盯的站 order 1~3 时，本站到站列表一出现车（away>=0）就立刻播一次「起点站已发车，还有X站到你这站/马上到你这站」，每辆车只播一次（busId 变化重置）。
- 更新检查状态卡正在检查（2026-12-28）：启动静默检查无新版时原生推 `idle`，前端 `updHandle("idle")` 原先直接 return 不停止轮询也不改文案，关于页状态一直停在「正在检查…」。现在 idle 停止轮询、隐藏操作按钮并显示「已是最新版本」；error 也停止轮询。新增 `test/update-idle-status.mjs`。
- 已收班线路不再整行变灰（2026-12-28）：用户反馈首页多条线路变灰——`.gcell.ended { opacity: .5 }` 把整行（线路号/方向）都淡化。现在保持 `ended` 类和「不在运营时段（首班·末班）」文案，但 `opacity:1` 正常显示，仅把该状态文字改为棕色（深色 #e6b26b）提示。
- 收班后仍显示过期预测时间 + 部分站线路暂无到站时间（2026-12-28）：新增 `predictionStillPending(pre)` 校验 HH:MM / HH:MM~HH:MM 预测是否还没过去（模 1440 跨夜，未来 12h 内算有效）；`appendArrivalCell`/`appendPreferredArrival`/`appendLineCell`/`appendGridCell`/`stationStatus` 补拉/老人 `fillElderDeparture`/`elderEtaText`/`departureText`/`stationDepartureText`/`isLastBusInTransit` 全部改用该判定，过期 preStart/preArrival（如 20:17 显示预计 12:17 发车）不再盖住「不在运营时段」。`stationStatus` 回调动态重算收班：ft/lt 有值、无车、无未来 departLeft/待发车预测且过了末班 → 显示不在运营时段并给 cell 加 ended 类（修复 nearby 未带首末班时 716 在招呼站/大林西显示「暂无到站时间」）；缓存命中 pre 含不在运营时段也补加 ended 类。测试 `test/elder-home-eta.mjs` 补过期/未来预测用例，更新 `test/route-tab-fav.mjs`、`test/home-next-departure.mjs` 源码断言。
- 统计口径加固（2026-12-28）：App 统计脚本（`tools/stats-snippet-v3.html` 与 `app/assets/index.html` 同步）改为标记键原子自增去重（`hit` 返回 `value===1` 才加 `uniq`/`dev-day`/`live-桶`，并发/弱一致不再重复计）；日期固定北京时间 UTC+8；前台每 2 分钟心跳刷新在线桶与跨天活跃；打开次数改为 30 分钟会话去重并使用新键 `open-session`/`day-session-YYYYMMDD`（旧 `open`/`day-` 不混用）。下载页 Gitee 计数改为浏览器每日去重 + 标记原子登记，新键 `gitee-start-unique-total`。看板（stats-public/stats-dashboard/tcb-stats）改读新键、显示“会话”口径、缓存失败不再标“实时”、7 天图与今日按北京时间。统计测试 `test/stats-dedupe.mjs`（13 项）、`test/download-page-count.mjs`（7 项）同步更新；剩余风险：abacus 公开接口仍可被脚本直接 hit，防刷需自有后端。
- 线路详情站名条加宽站间距（2026-12-28）：`.chips.vertical` 的 `--beat-gap` 从 14px 改为 24px（`gap: var(--beat-gap)`），圆点之间连线 `--beat-len` 由 `layoutLchipsTrack` 按实际 gap 计算会自动同步变长；方便后续在站间加内容。同步更新 `test/ui-smoke.mjs` 断言。
- 线路详情接入路况条（2026-12-28）：车来了 `line!encryptedLineDetail.action` 原生返回 `roads`（外层按站间分段，每段数组 `{TPC,TVL,mile,specialType}`，TVL 0无/1畅通/2缓行/3拥堵/4非常拥堵）。Java `ChelaileClient` 新增 `normalizeRoads` 并让 `lineDetail`/`stationMatrix` 透传 `roads`、`traffic`；`lib/chelaile.mjs` 同步。前端 `loadMatrix` 写入 `lineView.roads`，站名条每段连线 `paintLineTraffic` 按 TPC flex 占比渲染 `.ltraffic-seg.tvl-N`（1绿#2ea46e、2橙#f0a020、3红#e04b3a、4深红#9b1c2c），无路况段保留原灰线，自动刷新轻量路径也会更新。测试 `test/line-traffic.mjs`。
- 灰色路段加粗（2026-12-28）：站名条默认灰线 `.chips.vertical .chip::after` 从 `top: calc(var(--beat-top)+3px); height:1px` 改为 `top: calc(var(--beat-top)+1px); height:4px; border-radius:2px`，与彩色路况条同粗对齐；无路况/官方 `TVL=-99/0` 的灰色路段不再细一截。同步更新 `test/ui-smoke.mjs` 断言。
- 取消底栏点击白色雾气（2026-12-28）：用户反馈点击底栏出现类似白色雾气的东西——即 `tabbar-motion.js` 的 `.tabripple` 径向白色高光涟漪。删除 `ripple()` 函数及 pointerdown/触摸/click 全部调用、`.tabripple` 样式和 `@keyframes tabRipple`（reduced-motion 规则一并移除）；保留按压压扁、横拖拉伸、松手回弹。`test/tabbar-liquid.mjs` 改为断言无涟漪节点/样式；顺手补齐 `test/tabbar-hotpatch-coexist.mjs` 缺失的 `syncTabbarReserve`/`detectKeyboard` 桩与底栏按钮 DOM。
- 搜索历史重新适配（2026-12-28）：顶栏改成「城市按钮 + 搜索卡片」同一行后，`#searchCard` 固定 52px 且 flex 横排，留在卡片里的 `#history` 被挤成右侧竖列并溢出（截图右上角 37/1/清）。现在把 `#history` 移出 `#searchCard`，放到 `#homeBody` 顶部、`#elderHome` 之前；`#history` 改为单行 `flex-wrap:nowrap; overflow-x:auto` 横向滑动历史条，老人模式 `body.elder-home #history` 隐藏。新增 `test/search-history-layout.mjs`。
- 华为窄屏 UI 适配（2026-12-28）：用户反馈部分华为手机搜索放大镜掉到第二行、底栏左右被裁。原因：`.row { flex-wrap: wrap }`（窄屏媒体查询）让 `.row.searchrow` 在可用宽度不足时把 46px 放大镜换行；底栏四个 tab 固定 `padding: 8px 24px` 在窄视口/大字体下总宽超过屏幕。修复：`#homeBar .searchrow { flex-wrap:nowrap }`、`#homeBar .searchrow input { flex:1 1 0; min-width:0 }`、`#homeBar .searchgo { flex:0 0 46px }`；`#tabbar { max-width:calc(100vw - 16px); box-sizing:border-box }`，`.tabbtn padding:8px clamp(8px,3vw,24px); min-width:0`。新增 `test/narrow-layout.mjs`。
- 底栏气泡等宽（2026-12-28）：用户反馈切换 tab 后气泡大小不一样——因为四个 tab 宽度按文字长短自适应（轨道交通/设置）。现在 `#tabbar` 固定 `width: min(360px, calc(100vw - 16px))`（仍限屏幕内），`.tabbtn` 改 `flex: 1 1 0; width: 0; padding: 8px 2px; min-width: 0`，四个 tab 等宽，`moveTabPill` 取 btn 宽后气泡所有 tab 一样大。同步更新 `test/narrow-layout.mjs`。
- 首页下拉刷新卡住修复（2026-12-28）：原因：手动下拉调用 `refreshHome({locate:true})` 会 await 原生定位 8s + city 请求（无 JS 超时，最长 12+15s）+ nearby 两次 9s 重试，自动刷新每 5s 又叠一层定位任务；`stopRefreshAnim` 还会在 `refreshing=false` 时提前 return，可能留下 `holding/pulling`。修复：`rpcNearbyWithRetry` 支持传入 timeout/attempts；手动下拉改先 `locate:false, nearbyTimeout:7000, nearbyAttempts:1` 立即刷新，定位/城市识别改后台限时（relocate 3500ms）再决定是否补刷；`locate`/`resolveCityForPosition` 改用 `rpcWithTimeout`；新增 `homeRefreshBusy`/`homePullRefreshing` 防止自动刷新与手动刷新叠层；`stopRefreshAnim` 改为幂等，始终移除 `holding`/`pulling` 并清理 `--pull-y`；补 `pointercancel` 和退后台手势状态复位。新增 `test/pull-refresh-stuck.mjs`。
- 普通模式详情页高德地图（2026-12-28）：在 `#dscroll` 的 `#lnav` 后新增 `#dmapCard`（标题栏「车辆位置」+ `#dmap` 占位）。原生：新增 `DetailMap.java`，用已有 Android 高德 key + `sdk/amap/map2d-6.0.0.jar`（Maven `com.amap.api:map2d:6.0.0`，纯 Java 无 so）盖一层原生 `MapView`，随 `#dscroll` 滚动同步占位矩形并裁剪、弹层打开时自动隐藏；`BusBridge` 新增 `detailMapRect/detailMapUpdate/detailMapHide/detailMapFocusVehicle`，`MainActivity` 转发生命周期。地图画绿色线路折线、站点圆点、选中站气泡、起点/终点、车辆蓝色车标、我的位置；数据由 JS 传 GCJ-02 坐标。兜底：没有原生桥/高德地图 7 秒未加载/初始化失败时，JS 用同一份高德栅格瓦片（`wprd0{1-4}.is.autonavi.com/appmaptile?style=7`，失败回退 `webrd` style=8）在页面内绘制线路/站点/车辆，支持拖动、双指缩放、＋/－和车辆位置。构建脚本把 `map2d` jar 的 `assets/*`（`ap2d.data` 等）解到 `build/assets` 再打包；Manifest 补 `ACCESS_NETWORK_STATE`/`ACCESS_WIFI_STATE`。测试 `test/detail-map.mjs`。
- 详情页地图道路几何（2026-12-28）：用户反馈 P36 地图有一段不在路上——原来地图把相邻站点直线连起来，弯道/绕行路段会斜穿。车来了 `line!encryptedLineDetail.action` 返回 `jxPath`（`https://api.chelaile.net.cn/basesearch/client/ljx/<realCityId>/<lineId>/<版本>`，响应 `tra` 为 `lng,lat[,flag];...`、`gpsType=wgs`，P36 去程 402 个沿路点）；`ChelaileClient` 新增 `linePath(lineId)`（12h 缓存、raw 解析、http→https），`BusBridge` 加 `linePath`；无 `jxPath` 的掌上公交/西昌线和失败情况用高德搜索 SDK `BusLineSearch` 的 `directionsCoordinates` 兜底（`AmapBridge.busLineGeometry`，GCJ）；前端 `lineMapGetPath` 按 lineId 缓存，等待几何期间先不画站点直线，几何到后原生 `DetailMap` 和页面瓦片兜底都按沿路点串画线，失败才退回站点连线。抽查 32 条线（成都/绵阳/泸州/自贡/乐山/天津）全部有 `jxPath`，站点到路径最大偏差约 1m；P36/716/1/K1 双向也都有几何。测试 `test/detail-map.mjs` 更新。
- 小地图点击进大地图（2026-12-28）：用户要求详情页小地图不可拖动/缩放，点击跳新页大地图。原生 `DetailMap` 小地图模式禁用 scroll/zoom 手势并盖一层透明 `clickCatcher`，点击回调 `notifyDetailMapTapped` → 前端 `window.cdBusDetailMapTapped`；前端新增 `#dmapPage` 全屏页（返回栏 + `#dmapBigWrap`），打开时把 `#dmap` 移进大地图页铺满、body 加 `dmap-big-open`（隐藏底栏/乘车码浮钮）、通知 native 矩形 `interactive:true` 开启手势；返回按钮/系统返回键先 `closeDetailMapPage` 把地图移回详情页小卡片并 `interactive:false` 恢复点击层；兜底瓦片地图同样在小地图模式忽略拖动缩放、点击开大地图，大地图模式才允许拖动/双指缩放/＋－；开始下拉刷新在小地图/大地图打开时让路。`test/detail-map.mjs` 补点击跳转和返回测试。
- 详情页刷新/收藏按钮统一（2026-12-29）：`#drefresh` 原为 38×38 圆角 12px，`#dfav` 没写宽高、走 `.detail-head button` 的 6px 12px 内边距 + 基础 `button` 的 999px 圆角，两个按钮尺寸/形状不一致。现在 `#drefresh, #dfav` 共用 38×38、`border-radius:12px`、`padding:0`、`flex:0 0 38px`、图标字号 21px，刷新 SVG 21×21 与收藏星号一致；收藏点亮仍用金色。`test/detail-map.mjs` 加样式断言。
- 大地图自动放大最近站（2026-12-29）：打开 `#dmapPage` 时前端 `lineMapFocusNearestStation()` 用 `nearestStation(lv.stations)`（无定位时退回选中站/首站）算最近站，WGS→GCJ 后：原生 `DetailMap.focusPoint()`（新增 `BusBridge.detailMapFocusPoint` → `MainActivity.focusDetailMapPoint`）把相机动画放大到 zoom 17；`DetailMap` 增加 `pendingFocus`，地图尺寸未就绪时重试，且 `fitRouteOnUi` 遇到待聚焦请求时让位，避免全览覆盖最近站；兜底瓦片地图直接把 center 设为该站并 zoom=17 重绘。`test/detail-map.mjs` 断言打开大地图后 zoom=17 且有 center。
- 小地图静态全貌 + 仅点击进大地图（2026-12-29）：用户要求小地图不放大、显示线路全貌，滑动不能跳大地图。① `lineMapNativeAvailable()` 增加 `detailMapBigOpen` 条件——小地图不再盖原生 MapView，改用页面内高德瓦片全貌预览（`lineMapRenderPayload` 仅在大地图才按选中站聚焦；小地图始终 fit 整条线路）；大地图才启用原生 MapView 拖动/缩放。② 小地图 `#dmap` 改 `touch-action: pan-y`（大地图 `body.dmap-big-open #dmap { touch-action:none }`），兜底地图在小地图模式忽略拖动/缩放/滚轮，只有 click 才 `openDetailMapPage()`；下拉刷新也排除 `#dmap`；大地图页关闭时 `hideLineMapNative()` 并把 `lineKey/selectedKey/center/tileKey` 清空，下次按线路全貌重新适配。③ 小地图的「车辆位置」按钮改为进大地图并聚焦车辆（`openDetailMapPage("vehicle")`）；小地图点击进入大地图仍自动放大到最近站。`test/detail-map.mjs` 更新断言。
- 详情页取消方向芯片 + 换向按钮（2026-12-29）：用户要求取消两个换向方向芯片、发车时刻表下移、原时刻表位置放换向按钮。① `#detail #ddirs { display:none !important }` 把两个方向芯片隐藏（DOM/渲染保留，现有换向/高亮测试仍可点）；② 标题行 `.titles-row` 右侧原 `#dtimetable` 换成 `#dswitchDir`（「⇄ 换向」），`updateSwitchDirButton()` 在方向数 >1 时显示，点击按当前方向找下一个方向调用 `switchDetailDirection`（无其它方向隐藏）；③ `#dtimetable` 移到 `#ddirs` 下面的 `#dtimebar` 行（右对齐），`updateTimetableButton()` 同步显隐 `#dtimebar`；站点页 `#detail.station-mode` 隐藏 `#dtimebar`/`#dswitchDir`。新增 `test/detail-switch-layout.mjs`。
- 换向按钮放大 + 时刻表下移（2026-12-29）：`#dswitchDir` 从时刻表同款小号胶囊改为正常操作按钮尺寸（padding 9px 16px、min-height 42px、min-width 96px、圆角 14px、字号 `var(--fs)`、字重 700）；`#dtimebar` 从 `#ddirs` 下方继续移到 `#lvbuses` 运营状态行下方（仍右对齐）。`test/detail-switch-layout.mjs` 更新断言。
- 取消小地图卡片头部红框内容（2026-12-29）：用户截图中「点击查看大地图」提示与「车辆位置」按钮（详情页小地图卡片头部右侧）取消——删除 `#dmapHint`/`#dmapLocate` DOM 及 JS 引用（`bindLineMapControls` 小地图定位绑定、`lineMapEnsure` 的 hintEl），地图卡片头部只保留「线路地图」标题；大地图页 `#dmapPageLocate` 车辆位置按钮保留，小地图仍点击地图区域打开大地图。`test/detail-map.mjs` 更新断言。
- 详情页导航行双排图标按钮（2026-12-29）：用户提供四张图（导航/星标/上箭头/下箭头），要求导航、收藏、盯站、提醒改为双排（图标在上、文字在下），文案改为「站点收藏」「上车提醒」「下车提醒」。① 四张图裁剪去白底/去水印后生成 128×128 透明 RGBA PNG 放到 `app/assets/nav-icons/{nav,fav,board,alight}.png`；② 新增 `makeNavBtn(icon,label,extraClass)` 统一生成 `img.navico` + `span.navlabel`，导航按钮用 nav、站点收藏用 fav、上车提醒用 board、下车提醒用 alight；激活态文字分别为「已收藏」「已开启」「已开启」；③ `.navrow .navbtn` 改 `flex-direction:column`、min-height 66px、圆角 16px，图标统一 26×26 `object-fit:contain`，深色模式 `filter:invert(1)` 反白；④ 更新 `test/ui-smoke.mjs` 的导航行文案/`textOf` 断言（按钮改用子元素后不能直接读父节点 textContent）；新增 `test/nav-row-layout.mjs` 校验四张图标尺寸/RGBA、文案、CSS 双排与深色反白。
- 其他导航图标统一（2026-12-29）：把页面里剩余的 `🧭` 全部替换为同一张 `nav-icons/nav.png`：底栏「去哪儿」tab、导航弹层标题 `.gmicon`、地图选择列表按钮（删除 `navIcon` 表情映射）、地铁站面板 `#mnavBtn`、规划步行段 `.segwalknav`、使用说明对应图标；新增对应尺寸/深色反白样式（`.tbicon.navimg` 20px、`.gmicon.navimg` 30px、`.navico` 20/18/15px）。页面不再含 `🧭`。
- 详情页按钮液态玻璃（2026-12-29）：新增 `--liquid-btn-bg/--liquid-btn-border/--liquid-btn-shadow/--liquid-btn-pressed`（浅色多层高光渐变+blur(24px) saturate(190%)+白亮边+内缘反光；深色对应深蓝玻璃），覆盖 `#back/#drefresh/#dfav/#dswitchDir/#dtimetable/#alightStop/.navrow .navbtn/.others-toggle/.chip.vchip:not(.on)/.chip.otherline/.bus/.srow/.dmap-ctrl button/#dmapPageBack/#dmapPageLocate`；保留导航选中态、站行 current/nearest/picked 高亮，增加按压反馈与 reduced-motion 处理。新增 `test/detail-liquid-glass.mjs`、`test/nav-icon-unify.mjs`。
- 发车时刻表与运营状态同行（2026-12-29）：HTML 用 `.dstatusrow` 包住 `#lvbuses` 和 `#dtimebar`，CSS 状态左占满（`flex:1 1 auto; min-width:0; flex-wrap:nowrap; overflow:hidden`，子项不换行、长文本省略）、时刻表贴右（`flex:0 0 auto; margin-left:auto`）；站点页隐藏整个 `.dstatusrow`。更新 `test/detail-switch-layout.mjs`；顺手给 `test/route-plan-layout.mjs` 补 `isPlanSaved/togglePlanSaved` 桩（原测试因函数提取缺桩失败）。
- 详情页标题字体放大（2026-12-29）：红框里的线路名 `#dtitle` 从 `--fs-lg` 提到 `calc(var(--fs-xl) * 1.02)`，副标题 `#dsub` 从 `--fs-sm` 提到 `calc(var(--fs) * 1.02)`，行高分别 1.28/1.4；作用域限定 `#detail .detail-head .titles`，不影响其他页标题。`test/detail-liquid-glass.mjs` 加字号断言。
- 下车提醒图标放大 + 地图选择按钮适配（2026-12-29）：① `.navrow .navbtn.alightbtn .navico` 单独放大到 30×30（其它仍 26×26），解决下箭头图标视觉偏小；② 导航弹层的地图 App 按钮取消前面的导航图标，`#dnavpickList` 改 `repeat(auto-fit, minmax(100px,1fr))` 自适应列宽，按钮 `white-space:nowrap; word-break:keep-all; overflow:visible; text-overflow:clip`，高德地图/百度地图不再折成两行；更新 `test/nav-row-layout.mjs`、`test/nav-icon-unify.mjs`。
- 详情页车标/站点箭头改版（2026-12-29）：用户提供公交车图标，生成透明 `app/assets/nav-icons/bus.png`（128×96），替换站名条所有 🚌 车标（`.chip .busmark .onebus` 用 background image，深色反白，脉冲动画保留）；站点节拍点 `chip::before` 从圆点改为清晰右箭头 `›`（18×22、28px 粗体），已过站改灰色，连线继续连接箭头位置。更新 `test/detail-bus-arrow.mjs` 和 `test/ui-smoke.mjs` 相关断言。
- 车标镜像放大 + 箭头压线（2026-12-29）：① 公交车图标紧裁成 128×48 透明 PNG，`.chip .busmark .onebus` 改为 44×18（原 28×18 视觉偏小），并恢复 `transform: scaleX(-1)` 镜像（车头朝线路前进方向），`@keyframes busPulse` 继续带 `scaleX(-1)`；② 站点箭头不再用字符 `›`（字符基线会把箭头放到线下方）——改用 `::before` 空盒 `8×8`、`border-top/right: 2.5px solid currentColor`、`transform: rotate(45deg)` 的 `>`，`top: calc(var(--beat-top) - 1px)` 让箭头中心正好落在 4px 节拍线的中心（`beat-top+3px`）；③ 最近/选中/盯站/下车提醒/已过站的颜色改到 `color` 上（原来写 `background` 会把箭头底涂成方块）。更新 `test/detail-bus-arrow.mjs`、`test/ui-smoke.mjs`。
- 线路地图移到车辆芯片下方（2026-12-29）：把 `#dmapCard` 从 `#lnav` 后（车辆信息/芯片上方）移到 `#dbuses` 之后、`#depbar` 之前；地图的页面内渲染/原生地图覆盖层/滚动和点击逻辑都按矩形实时计算，不依赖 DOM 顺序。更新 `test/detail-map.mjs` 的顺序断言。
- 车辆芯片折叠按钮（2026-12-29）：在 `#dbuses` 后、线路地图前新增 `#dbusFold`/`#dbusFoldBtn`（复用 `.others-toggle` 玻璃胶囊），进入详情页默认展开全部车辆（`busChipsFolded=false`，`openDetail` 里 `resetBusChipsFold()`）；按钮在「收起 ▴ / 展开 ▾」间切换 `#dbuses.folded`，`syncBusFold()` 在 `renderBusChips` 增量/完整两条路径都同步按钮显隐（无车辆隐藏），`aria-expanded` 同步；折叠只在本次详情页内生效、不写 localStorage，跨方向/刷新仍保留当前折叠态。新增 `test/dbus-fold.mjs`。
- 折叠气泡整行化（2026-12-29）：车辆折叠按钮从独立小行移进车辆信息行 `#dbusinfo`（`#dbusInfoText` + `#dbusFoldBtn`），整行做成液态玻璃胶囊、点整行或按钮都能收起/展开；`renderTimes` 只写 `#dbusInfoText` 不再覆盖按钮；同站其它头部 `#dothers .others-label` 也改成整行液态玻璃气泡、整行可点（内部 `.others-toggle` 停止冒泡防重复触发），按钮文字样式降为行内文字；`ui-smoke` 读取车牌文本时兼容新结构。更新 `test/dbus-fold.mjs`。
- 小地图允许页面上下滚动（2026-12-29）：小地图触摸时不再阻止页面滚动（`#dmap` 保持 `touch-action: pan-y`，去掉 `overscroll-behavior: contain`；小地图 `touchstart/touchmove/touchend` 只记录是否滑动，不 `preventDefault`/不 `stopPropagation`）；滑动超过 8px 标记 `_suppressMapClick`，滑动结束浏览器若补发 `click` 就吞掉、不跳大地图；无滑动的单击仍进大地图。`test/detail-map.mjs` 增加触摸滑动后不跳转的断言。
- 运营状态行自动滚动（2026-12-29）：预计发车时间/在途信息超过可用宽度时自动横向滚动，避免被右侧「发车时刻表」挡住。`#lvbuses` 改 `overflow-x:auto; overflow-y:hidden` 并隐藏滚动条，`.lvb-empty` 不再用省略号截断；`renderLineBuses` 拆成 `renderLineBusesCore` + 包装 `renderLineBuses`（重画后 `startLvbMarquee`）；`startLvbMarquee` 用 rAF 来回滚动（40px/s、两端停 700ms），内容放得下不动，`prefers-reduced-motion` 下不自动滚，隐藏时自动停止；手动横向滑动仍可用。新增 `test/detail-status-marquee.mjs`。
- 仅蓝色预计发车时间滚动（2026-12-29）：运营状态行拆成固定前缀 `label`（🚌 N 辆在途 · 上一辆…）和可滚动尾段 `.lvb-scroll-tail`（蓝色 `.lvb-next` 预计发车/下一辆）；`#lvbuses` 恢复 `overflow:hidden`，只有尾段 `flex:1 1 auto; min-width:0; overflow-x:auto` 并在超宽时自动滚动，前缀不滚；无车/收班提示也包进尾段。`startLvbMarquee` 改为只操作 `.lvb-scroll-tail`。更新 `test/detail-status-marquee.mjs`。
- 取消预计前分隔点（2026-12-29）：运营状态行蓝色尾段的预计发车时间 `depEl` 由 `" · " + depTxt` 改成 `" " + depTxt`，去掉「上一辆… · 预计…」里的圆点；测试补断言。
- 放慢预计发车时间滚动（2026-12-29）：蓝色尾段自动滚动速度从约 40px/s（`0.04 * dt`）调到约 22px/s（`0.022 * dt`），两端停顿仍 700ms。
- 自动刷新地图站名不闪（2026-12-29）：大地图页（页面内高德瓦片模式）自动刷新时 `lineMapRenderOverlay` 原来 `marks.innerHTML=""` 重建所有标记，选中站圆点/站名标签会在一帧内消失（录屏 5.3s 处可见）。改为复用选中站 `.dmap-sel`（含 `.dmap-sel-label`）和「离我最近」`.dmap-near` 节点，只更新位置和文案；其余车标/起终点标记仍按需重建；给 `.dmap-sel`/`.dmap-near` 加 `z-index` 保证标签在上层。`test/detail-map.mjs` 增加重画后节点复用的断言。
- 大地图车标换彩色公交图并朝向行驶方向（2026-12-29）：从用户图二生成透明 `app/assets/nav-icons/bus-map.png`（192×64 RGBA，车头朝左）；`.dmap-bus` 去掉旧蓝色圆底/白 SVG，改为 64×22 背景图，选中态只加蓝色光晕；`lineMapRenderOverlay` 新增 `busHeading(sx,sy)`，优先取道路几何最近线段方向、无几何退回最近站→下一站，按方向旋转（向右行驶时水平镜像，向左/上下行驶保持车轮朝下并归一到 [-180,180] 度），车牌仍放在车标下方。`test/detail-map.mjs` 增加图片尺寸/RGBA、样式、旋转和镜像断言。
- 小地图车标保持旧圆标/大地图换彩色方向车标（2026-12-29）：按用户纠正，小地图（页面内瓦片预览）恢复蓝底圆标+白公交 SVG，不再换图；只有大地图（`detailMapBigOpen`）的页面内兜底标记用 `.dmap-bus.bigmap` 彩色公交图片并按方向旋转；原生高德大地图 `DetailMap.java` 从 assets 加载 `nav-icons/bus-map.png`，生成左/右朝向两张 Bitmap（按 `flip` 选），用车辆 `deg`（JS 由道路几何/站序计算）调用 `Marker.setRotateAngle`（归一到 0~360）使车头朝行驶方向。`lineMapBuildPayload` 为每辆车补充 `deg/flip`，`lineMapNativePayload` 透传给原生；`test/detail-map.mjs` 更新断言。
- 缩小大地图车标并修正车头朝向（2026-12-29）：大地图彩色公交图标从 64×22 缩到 44×15（页面内兜底 `.dmap-bus.bigmap` 与原生 `DetailMap.java` 同步，车牌下移偏移从 18 改 13）；实测原生高德 `Marker.setRotateAngle` 的旋转方向与 CSS 相反（传 -45 得到西北朝向），因此原生旋转角取负 `float deg = -(float) optDouble("deg")` 再归一到 0~360，保证车头朝行驶方向；兜底地图继续用 CSS 角度（向右镜像）。`test/detail-map.mjs` 补尺寸/取反断言。
- 到站车标不改方向（2026-12-29）：大地图车辆方向不再取最近道路几何线段（站点附近来回翻），改为按车辆当前站序取「上一站 → 本站」到达方向；到站/停站保持方向，离站后 order 变化才切换；`lineMapBusHeading(lat,lng,seq,order)` 接收站序，bus 数据补 `order`，测试断言同步更新。
- 大地图自动选最近车辆 + 底部车辆信息卡（2026-12-29）：进入 `#dmapPage` 时 `lineMapSelectNearestBus(true)` 按 `state.fix` 与每辆车的 `lat/lng` 用 `geoDistanceMeters` 找最近的 `view.buses` 车辆，不按是否过站过滤（过站车也算）；选中后同步 `view.index/selectedBusId/pickedBusId/highlightBusId` 并重画车辆芯片/站名条。`#dmapPage` 底部新增 `#dmapBusCard`（车辆信息卡），`flex:0 0 33.333vh` + `33.333dvh` 占屏三分之一，显示车牌、离我最近徽标、相对本站状态（已过/即将到/距 N 站、距终点 N 站）、当前第 N 站（站名）、全程 N 站及预计到本站时间；`renderLineMap` 自动刷新同步卡片，关闭大地图隐藏。新增 `test/bigmap-bus-card.mjs`。
- 大地图点选车辆 + 已驶过线路变灰（2026-12-29）：大地图车辆标记可点击切换查看（兜底 DOM 给 `.dmap-bus.bigmap` 加 `pointer-events:auto`、`data-bus-id`，`#dmapMarks` 委托 click 调 `lineMapSelectBusById`；原生 `DetailMap` 给车辆 Marker `setObject("bus:"+busId)` 并 `setOnMarkerClickListener`，经 `MainActivity.notifyDetailMapBusSelected` 回调 `window.cdBusDetailMapBusSelected`；切换后同步 `view.index/selectedBusId/pickedBusId/highlightBusId`、车辆芯片、底部信息卡与地图）。选中车辆已驶过的线路段变灰：兜底 SVG 把选中车辆投影到路线折线，拆成 passed（`#9aa7b5` 灰）/ remain（`#18a058` 绿）；原生 `DetailMap` 用 `nearestPointIndex` 取线路折线最近顶点拆段，同样灰/绿绘制；未选车或车在起点保持全绿。`test/detail-map.mjs`、`test/bigmap-bus-card.mjs` 补断言。
- 大地图车辆卡/站名/半透明/无车发班（2026-12-29）：① 自动选车不再选已过本站车辆（`lineMapBusPassedSelected`，全部过站则 `bigMapSelBusId=""` 不自动选），无车时车辆卡显示「等待发车」+ `lineMapDepartureInfo()` 发班时间/间隔（优先首班前/收班/本站发车预测/`view.departure`），并显示候车站与首末班；② 用户手动点选车辆（含过站车）后记 `bigMapSelManual`，自动刷新只按 `bigMapSelBusId` 重绘，不自动切回自动选中的车；③ 车辆卡按参考图重做：圆角白卡 + 公交头像/「车辆信息」标题 + 候车站/站名 + 右侧车牌/状态 + 选择下车站（复用 `openElderStationPicker("alight")`）+ 上车提醒/下车提醒按钮（复用 `watchStationByOrder`/`startAlight`/`stopAlight`，状态实时更新）；④ 选中车辆为实体，其他车辆半透明（兜底 `.dmap-marks.has-sel .dmap-bus.bigmap:not(.on){opacity:.42}`，原生生成 `busIconLeftDim/busIconRightDim`）；⑤ 已驶过的线路段和站点都变灰（兜底 SVG 按 `selBus.order` 给站点圆点/站名加 passed 灰；原生 `dotIconPassed` + `ptOrders`）；⑥ 大地图给每个站点标站名：兜底新增 `#dmapStNames` 复用 DOM 标签层（`lineMapRenderStationNames`），原生用 Canvas 生成文字位图 `stationLabelBitmap`/`stationLabelIcon` 缓存后加 Marker（anchor 0.5,0，顶部留白让文字在圆点下方）。测试 `test/detail-map.mjs`、`test/bigmap-bus-card.mjs` 更新。
- 站点选择面板置于上层（2026-12-29）：大地图原生 MapView 是独立原生 View，会盖住 WebView 的 `#elderStationPicker`。`lineMapOverlayOpen()` 增加 `body.elder-station-picker` 判定，`openElderStationPicker` 打开后立刻 `lineMapCheckOverlay()` 隐藏原生地图，`closeElderStationPicker` 关闭后调用 `lineMapCheckOverlay()` 恢复原生地图矩形；兜底地图仍靠 z-index 70 在上层。`test/bigmap-bus-card.mjs` 加断言。
- 下车站时间信息 + 手动开启下车提醒 + 站名随缩放显隐（2026-12-29）：① 车辆卡「选择下车站」改为两行结构（`dmapBusAlightLabel`/`dmapBusAlightRowText`/`dmapBusAlightTime`），选站后显示「下车站」+ 站名 + `lineMapDestinationTimeText(order)`（选中车按 `busSliceAt` 算 ETA/已过站/距离，无车按 `stationDepartureText`/`view.departure`/`departureText` 显示发班时间/等待发车）；② 新增 `setAlightDestination(order)` 只设置 `alightDest/alightLine`、把 `alightRunning` 置 false 并保存，不启动后台服务；`openElderStationPicker` 在大地图（`detailMapBigOpen`）选下车站时调用它而不是 `startAlight`，必须再点卡片「下车提醒」按钮才开始（其它场景保持原行为）；③ 大地图站名随缩放显隐：兜底 `lineMapRenderStationNames` 在 `st.zoom < 15` 时隐藏 `#dmapStNames`；原生 `STATION_LABEL_MIN_ZOOM = 15f` + `setOnCameraChangeListener` 调 `updateStationLabelsVisibility` 切换站名 Marker `setVisible`，缩小时不显示、放大到 15 级及以上才出现。测试 `test/bigmap-bus-card.mjs`、`test/detail-map.mjs` 更新。
- 车辆卡抬高并浮在全页地图上（2026-12-29）：① 车辆卡改为 `position:absolute; left/right:0; bottom:0` 浮在地图层上，`height:auto; min-height:33.333dvh; max-height:48dvh`，内容多时自动抬高露出底部上下车提醒按钮；卡片内容变化后调用 `scheduleLineMapNativeRect()` 同步原生地图矩形；② 大地图页改为全屏地图层：`.dmap-page` display:block，`.dmap-big-wrap` absolute inset 0 铺满全页，`.dmap-page-head` 绝对定位顶部半透明渐变，`.dmap-bus-card` z-index 5；③ 原生 MapView 在 WebView 上层，`lineMapVisibleRect()` 在大地图时把可见矩形裁到标题栏下沿到车辆卡上沿之间，并让 `mapTop/mapH` 等于可见区域；同时原生模式下仍调用 `lineMapRenderPayload` 渲染页面内瓦片地图铺满全页垫底，让标题栏/圆角卡片周围仍露出地图背景。测试 `test/bigmap-bus-card.mjs` 更新。
- 下车提醒按钮已开启 + 换站列表「车在这」（2026-12-29）：① `lineMapUpdateCardButtons` 的 `alightOn` 原来还要求 `alightDest.order === 当前站.order`，选别的下车站后点下车提醒永远不亮；改为 `Boolean(alightRunning && sameLineDest)`，点按钮后显示「已开启」并高亮；② 换站列表不再用绿色字体标有车临近的站（删除 `.elder-station-item.approaching` 绿色样式），改为在站名后追加灰色小字 `<span class="elder-station-here">车在这</span>`。测试 `test/bigmap-bus-card.mjs` 更新。
- 车在这右侧绿框、大地图下车站留空、车辆卡去圆角（2026-12-29）：① 换站列表条目改 flex，`车在这` 移到行最右（`margin-left:auto`），绿色字体 + 绿色圆角边框（深色 `#5fd08a`/`#3d8f68`），站名仍不染绿；② 进入大地图时若下车提醒未在运行，清空 `alightDest/alightLine` 并删除本地 `ALIGHT_KEY`，下车站默认显示「选择下车站」；换站面板 alight 模式在无运行提醒时不再默认高亮当前站；③ 车辆信息卡顶部 `border-radius: 0`，去掉浮层与地图交界处的圆角。测试 `test/bigmap-bus-card.mjs` 更新。
- 全屏地图去掉顶部静态条 + 卡片去掉重复「已过本站」（2026-12-29）：原生 MapView 在 WebView 上层，之前为了让标题/卡片显示，只把原生地图裁到标题栏和卡片之间，导致标题栏周围垫底的页面内地图像是静态条且与主地图不同步；现 `lineMapNativeAvailable()` 固定返回 false，大地图统一用页面内高德瓦片地图（支持拖动/双指缩放）铺满整页，标题栏、车辆卡都浮在同一张动态地图上。车辆卡 meta 行不再追加「已过本站」（右侧状态行已经显示），只保留「当前在第 N 站（站名） · 全程 N 站」等；测试断言同步更新。
- 大地图快捷按钮 + 返回/车辆位置 70% 透明 + 小地图显示所有车牌（2026-12-29）：① `#dmapPage` 右下方新增 `#dmapQuick` 两个悬浮按钮：`#dmapQuickVehicle`（刷新图标，调 `lineMapLocateVehicle()` 快速定位当前选中车辆）、`#dmapQuickMe`（十字定位图标，调新增 `lineMapFocusMyLocation()`，先用现有 `state.fix` 回中并 `relocate(3500)` 后修正；页面内地图，zoom≥16）；按钮 `bottom: calc(var(--dmap-card-h,0px) + 14px)`，`renderDmapBusCard` 更新 `--dmap-card-h`；② `#dmapPageBack`、`#dmapPageLocate` 透明度 0.7；③ 小地图车辆号标签条件由 `bp.on && bp.plate` 改为 `bp.plate && (!isBigMap || bp.on)`，小地图显示所有车辆号，大地图仍只显示选中车辆；`test/detail-map.mjs`、`test/bigmap-bus-card.mjs` 更新。
- 地图拖动防闪烁 + 取消车辆位置、缩放按钮移到刷新上方（2026-12-29）：① 拖动闪烁根因是 `lineMapRenderTiles` 每次视野跨瓦片边界就 `el.innerHTML=""` 整层重建；现在用 `st.tileEls` 按 `z:x:y` 复用瓦片，只补新进入视野的、移除离开的，并每帧更新已有瓦片 left/top，不再清空整层；② 删除大地图顶部「车辆位置」按钮 `#dmapPageLocate` 及旧 `.dmap-ctrl` 缩放控件；新增 `#dmapQuickZoomOut`/`#dmapQuickZoomIn` 两个快捷按钮，放在刷新按钮（`#dmapQuickVehicle`）上面，调用 `lineMapZoomBy(st,±1)`；保留 `#dmapQuickMe` 回到我的位置；返回按钮仍 70% 透明。测试更新。
- 取消「离我最近」站点标记 + 站名阈值降到 14 级（2026-12-29）：① 地图不再绘制 `.dmap-near` 最近站标记，选中站标签去掉「· 离我最近」后缀，只显示站名（`lineMapRenderOverlay` 删除 nearest 块、`wantLabel = st.selected.name`，CSS 删除 `.dmap-near/.dmap-near-label`；底图恢复 style=7/8 正常标注）；② 站名显示阈值从 15 级降到 14 级（兜底 `st.zoom >= 14`，原生 `STATION_LABEL_MIN_ZOOM = 14f`），缩小到 14 级也显示站名，更小级别仍隐藏。测试 `test/detail-map.mjs` 更新。
- 地图拖动界面闪烁修复（2026-12-29）：上一版瓦片复用虽不再清空整层，但每帧更新所有瓦片 left/top，造成整屏布局/重绘，拖动时卡片等界面部分也会闪；现在改为保留瓦片容器 `transform` 平移（`st.tileLeft` 为基准，只有缩放或拖出 >1024px 才 rebase 并更新瓦片坐标），新进入视野的瓦片按当前基准补入、离开的删除；`lineMapPanBy` 改用 `lineMapRequestRender` 按 rAF 合并重绘，避免一次 touchmove 触发多次整屏重绘。测试 `test/detail-map.mjs` 补断言。
- 全屏大地图改用页面瓦片地图 + 去掉重复已过站（2026-12-29）：① 原生 MapView 在 WebView 上层，无法让标题栏/卡片浮在全屏地图上；上一版原生地图下顶部只能看到静态垫底瓦片。`lineMapNativeAvailable()` 改为直接 `return false`，大地图改用页面内高德瓦片地图（支持拖动/双指缩放/站名/灰线/点选车辆），真正铺满全页，标题栏与信息卡浮在上层，顶部地图随拖动缩放实时变化；原生 Java 实现保留但暂不启用；② 车辆卡信息行去掉与状态行重复的「· 已过本站」，只保留状态区的「已过本站 · 距终点 N 站」。测试 `test/detail-map.mjs`、`test/bigmap-bus-card.mjs` 更新。
- 取消返回预览动画（2026-12-28）：用户要求取消返回动画——移除 `playBackPreview` 函数及 `goBack`/`backHandler` 全部调用、`.back-out-right`/`.back-in-left`/`.back-sheet-out` 样式与 `backOutRight`/`backInLeft`/`sheetOutDown` 关键帧；返回逻辑仍按栈直接切页/关闭覆盖层。`test/back-preview-animation.mjs` 改为守卫动画已移除。
- 去哪儿策略按钮改底栏同款玻璃（2026-12-28）：`#strategyRow .chip`（推荐/少换乘/少步行/公交优先/地铁优先）改为 `#tabPill` 同款白玻璃胶囊——亮白渐变 + blur(16px) + 白描边 + 同款阴影；未选中 `opacity:.72`，选中文字用底栏蓝 `#1c62a8`（深色模式 `#d8eeff`），覆盖此前浅蓝实底 `!important` 选中样式。
- 官网首页改版（2026-12-28）：参考 ReTrackr 官网结构重写 `docs/index.html`——顶部液态胶囊导航、首屏介绍 + 手机交互演示（追踪卡进入线路详情，`←` 返回；`#back` 锚点）、8 项功能卡、3 个使用场景、**实机界面预览横滑图**（`docs/shots/*.jpg`，取自相册截图并裁掉状态栏 120px，含老人详情页用户指定图）、FAQ、下载区（保留双端自动取最新版本、Gitee 计数、白名单校验、CSP 哈希）；`img-src` 加 `self` 以允许本地截图；修复手动下载链接计数监听。测试：`test/download-page-*.mjs` 通过。
- 官网首屏演示用普通模式真机图（2026-12-28）：`#back` 手机演示改用 `docs/shots/home.jpg`（普通首页）与 `docs/shots/detail.jpg`（普通线路详情）两张截图，点首页进详情、点左上角热区返回；版本状态行加系统标签（Android / iOS 徽标），避免两个版本号分不清是哪个端。
- 官网功能卡片加老人模式独立卡片（2026-12-28）：功能网格新增「老人模式」卡片（大字站点卡片 + 锁定超大字号 + 一屏看清线路/方向/到站状态），语音播报与深浅色·字号两张卡片文案去掉老人模式描述，避免重复。
- 官网加酷安链接（2026-12-28）：顶栏右侧和页脚加「酷安」链接到 https://www.coolapk.com/u/1220670（新窗口打开）；官网已推送上线：main 与 gh-pages（GitHub Pages 实际发布分支）均同步新版页面和 docs/shots 截图。
- 酷安链接直跳修复（2026-12-28）：顶栏「酷安」去掉 `target=_blank` 改为同页直跳（WebView 里新开标签页会被拦），并把 `.brand` 设为 `margin-right:auto`、`.topnav` 的 `margin-left:auto` 去掉，手机端隐藏 nav 后「酷安」仍固定在顶栏最右、与红框位置一致。页脚酷安链接同样直跳。
- 官网酷安链接改 App scheme（2026-12-28）：顶栏/页脚酷安链接改用酷安 Android 官方 scheme `coolmarket://www.coolapk.com/u/1220670`（来自酷安网页 openApp 脚本 `location.href.replace("https://","coolmarket://")`），点击直接唤醒酷安 App；保留 `data-web` 网页地址，1.2 秒未切后台/未失焦时回退网页版。CSP 哈希同步更新。
- 首页收藏卡到站补拉（2026-12-28）：`renderElderFavorites` 的 `status.cls === "none"` 且匹配到 arrival 时也调用 `fillElderDeparture`（用 arrival 的 group/stationOrder），并让 `paintElderDepartureStatus` 保留元素原有 class 前缀（`elder-fav-status`/`elder-line-status`）；「读给我听」实时读 `statusEl.textContent`。`fillElderDeparture` 回写 `a.etaSeconds/stationsAway/arrived` 或 `a._fillPre`，`elderEtaText` 识别 `_fillPre`，从首页点进详情首帧预览直接用真实时间，不再闪「暂无到站时间」。
- 换向矩阵缓存（2026-12-28）：新增 `dirMatrixCache`/`prefetchDirMatrix`（15 秒 TTL，按 cityId+lineId 存 `matrix fromOrder=1 window=80`），`loadDetailDirections` 结束后 900ms 后台预取另一方向 matrix；`switchDetailDirection` 优先用 `cachedDirMatrix`，换向不再每次重新查整条线到站。
- 老人详情卡片底部下一辆车（2026-12-28）：`#elderDetailCardService` 不再显示运营时间（顶部已有 `elderDetailService`），改为计算当前显示车之后的下一条可用车辆（`elderBusArrivalInfo`/`elderNextBusText`），显示「下一辆 · N 站 · 大约 X 分钟」；没有下一辆时 `display:none`（静态 HTML 默认隐藏）。
- 老人模式按参考图改版（2026-12-27 晚 10）：用户要求不再使用原来的「一站一屏 + 常用地点」布局，改为系统设置风格的大字附近站点列表。老人模式首页隐藏普通搜索栏/底栏，顶部显示当前城市与设置按钮；每个站点是一张白色圆角卡片，显示站名、距离、线路数、同名站台数，线路行使用蓝色线路号胶囊、`→ 方向` 和大号状态（实时到站/预计下一班/不在运营时间）；底部固定绿色「乘车码」按钮，沿用 `openTianfuRideCode()` 的默认乘车码选择逻辑。开启老人模式时不再自动播报：`setElderMode`、`renderElderHome` 均不调用 `speak`，`refreshHome` 的 announce 也排除老人模式；只保留原有详情页手动播报。`route-tab-fav` 断言同步改为新布局和禁止自动播报。
- 老人模式详情页与玻璃 UI（2026-12-27 晚 11）：用户提供详情页参考图后，新增 `#elderDetail` 专用大字详情视图：顶部「← 返回」、线路号胶囊/方向、运营时间、当前站上车卡片、到站状态、读给我听、车快到时叫我、换站、换方向、收藏；数据从现有 `view/state.lineView/state.station/view.buses` 同步，线路矩阵/车辆刷新后重画。老人首页顶部设置入口改成文字「设置」；底部绿色乘车码按钮改为玻璃材质并服从 `cdbus.rideFab` 开关。随后用户要求「卡片、按钮全部统一玻璃 UI」，老人首页站点卡、线路号、设置按钮、乘车码按钮、详情页返回/线路号/主卡片/所有操作按钮统一使用 `--glass-surface`、`--glass-panel`、`--glass-border`、`--glass-shadow`，不再使用纯蓝/纯绿色实色背景。
- 老人详情页单屏布局与换站列表（2026-12-27 晚 12）：用户要求压缩详情纵向间距，使信息一屏显示且无需上下滑动；`#elderDetail` 改 `overflow:hidden`，缩小顶部/线路区/主卡片/按钮的间距和高度，乘车码按钮在详情页仍服从 `cdbus.rideFab` 开关并固定在底部。用户随后要求换站列出所有站名、竖向排列：新增玻璃面板 `#elderStationPicker`，按站序纵向列出当前方向完整站名，当前站高亮，单独在面板内滚动，点选后复用 `pickStation` 更新详情。
- 老人模式盯站与收藏（2026-12-27 晚 12）：详情页「车快到时叫我」接现有盯站 `startWatch/stopWatch`，开启后文案变「不用叫我了」，再次点停止；按钮玻璃底色加深并配置浅/深色对比。老人首页「我常坐的车」读取本 App 原有 `cdbus.favorites`，按置顶优先显示线路/站点；详情页收藏/取消与该列表同步。详情页「读给我听」播报现在包含「开往 + 当前方向」。
- 增加预测性返回动画（2026-12-26 晚）：Manifest `<application android:enableOnBackInvokedCallback="true">` 打开 Android 13+ 预测性返回手势预览；启用后 `onBackPressed()` 不再被调用，`MainActivity` 在 onCreate 注册 `OnBackInvokedCallback` 到 `getOnBackInvokedDispatcher()`（PRIORITY_DEFAULT，API<33 守卫），回调与 onBackPressed 统一走 `runBackAction()` → `window.cdBusBackView()`（页面自己维护返回栈）。测试 `test/predictive-back.mjs`。
- 乘车码新增「城市通（微信小程序）」跳转（2026-12-26 下午 3）：用户要的不是接入城市通接口，而是跳转。城市通 = 微信小程序 appId `wx624dc2cce62f7008`（同程 17u.cn，首页 `pages/index/index`，抓包 pageview 确认）。用微信「明文 URL Scheme」：`weixin://dl/business/?appid=wx624dc2cce62f7008&path=pages/index/index&env_version=release`（微信开放文档《获取 URL Scheme》：小程序方在 MP 平台「隐私与安全 - 明文Scheme拉起此小程序」声明后第三方可自行拼，不需要 access_token；没声明会打不开）。实现：`BusBridge` 加 `WECHAT_PKG`/`CITYTONG_URI`，`openApp` 增加微信分支（viewUri 拉起，失败退回微信首页）；Manifest queries 加 `com.tencent.mm` + `weixin` scheme；前端 `RIDE_OPTS` 加 `cst`（`b-cst` 绿徽标），设置默认乘车码、`paintRideMenu`、`openOptSheet` 同步加「城市通（微信）」。测试 `test/ride-citytong.mjs`。抓包里的 qrpagetocbff/subwayapi 接口都要 sign + 微信 openId/unionId，App 里复刻不了，所以只做跳转。
- 桌面长按图标快捷方式「支付宝乘车码 / 天府通乘车码 / 城市通乘车码」（2026-12-26 下午 3，第三条 15:0x）：加 `ride_cst`（action `RIDE_CITYTONG` → MainActivity → `cdBusOpenRideShortcut("cst")`），圆形图标 `drawable-*/ic_shortcut_cst.png`（绿 #07c160 底 + 白字「城」，PIL NotoSansCJK 生成），文案 `shortcut_cst_short/long`。原两条：`app/res/xml/shortcuts.xml` 静态 shortcuts（`shortcutId=ride_alipay / ride_tft`，各带 action `com.chengdu.bus.action.RIDE_ALIPAY / RIDE_TFT` 指向 MainActivity，圆形图标 `drawable-*/ic_shortcut_alipay.png|ic_shortcut_tft.png`，文案在 `values/strings.xml`）；Manifest 里 MainActivity 挂 `meta-data android.app.shortcuts` 并改 `launchMode="singleTop"`（App 已在运行时点快捷方式走 onNewIntent 而不是新建实例）；MainActivity `rideShortcutOf(intent)` 识别 action → `pendingRideShortcut`，`onCreate` 读一次、`onNewIntent` 再读，页面就绪后 `openPendingRideShortcut()` 调 `window.cdBusOpenRideShortcut('alipay'|'tft')`；页面侧 `cdBusOpenRideShortcut` 直接 `openRideProvider(RIDE_OPTS[id])`，不走「每次询问」也不看默认乘车码设置。测试 `test/ride-shortcuts.mjs`。
- 无车行补拉改 stationStatus 拿发车预测（2026-12-26 下午 2）：用户截图都江堰 19/36/13 路仍「暂无到站时间」。查明 `encryptedHomePage` 只有「等待发车」（state=-1, desc=等待发车）的线路才带 preStartTime/preArrivalTime；state=0 但本站没车的线路 nearby 不带，得查 `stationStatus`（line!encryptedBusDetail，返回 preArrivalTime/preStartTime/departLeft/depIntervalM + buses）。修复：`appendGridCell` 无 eta 分支的补拉从 `rpc("arrivals")` 改 `rpc("stationStatus")`：有车照旧画分钟；没车但有 preArrivalTime/preStartTime 画「预计 … 发车」；再没有就用 `departureText(res)`（departLeft+间隔）；都没有才「暂无到站时间」。`etaFillCache` 同时缓存 `pre` 文本。测试 `test/home-next-departure.mjs` 补断言。
- 首页无到站车辆时显示「预计下一辆发车时间」（2026-12-26 下午）：用户截图都江堰 13/16 路「暂无到站时间」。车来了 `encryptedHomePage` 的 `lines[]` 在等待发车时本来就带 `preStartTime`（首站发车区间，如 13:55~14:05）和 `preArrivalTime`（本站到站区间）；Java `ChelaileClient.nearbyFromHomePage` 以前把这两个字段写死成空串 → 透传 entry 值（preArrivalTime 回退 line.preArrivalTime）；`lib/chelaile.mjs` nearby 同步带上；前端 `appendGridCell` 无 eta 时用 `preStartText(opts.preStart)` 显示「预计 13:55~14:05 发车」，两个字段都没有才退回「暂无到站时间」；`appendPreferredArrival` / `appendLineCell` 也带 detail.preArrivalTime 作为 preStart。测试 `test/home-next-departure.mjs`。
- 首页搜索框占位文案改「搜索xx公交线路或车站」（2026-12-26 中午）：`paintCityChrome()` 里拼 `cityName()`，西昌（只筛附近实时车、不能搜线路）保留「搜索xx附近正在跑的线路号」；`saveCity()` 末尾调 `paintCityChrome()`（定位跟随切换也算），保证左上角城市名和搜索框提示同步换；静态 placeholder 改「搜索成都公交线路或车站」。测试 ui-smoke：源码正则 + stage13 运行时断言（切到绵阳后 placeholder === 搜索绵阳公交线路或车站）。
- 首页方向被旧「方向偏好」钉死 + 改回 encrypted 为主（2026-12-26 上午 10）：用户反馈同一位置车来了方向对、我们的不对（图一 716→高新西区公交站 / P36→郫都区客运中心，我们 716→花园公交站 / P36→花园公交站）。查明真正原因：`cdbus.lineDir.v1` 方向偏好——以前 `loadMatrix` 每次打开详情页都会 `saveLineDirPref`，用户在旧数据下点开过 716 详情（当时方向是错的 花园公交站）就被永久钉死，首页 `appendArrivalCell` 看到 pref.lineId(028-716-0) ≠ nearby(028-716-1) 就改走 `appendPreferredArrival`，即使 nearby 给了正确方向也被覆盖回旧方向。修复：① `LINE_DIR_KEY` 升到 `cdbus.lineDir.v2`（旧污染偏好作废）；② `loadMatrix` 不再自动 saveLineDirPref，只有用户主动换方向（`switchDetailDirection` / `switchLineDirection`）才保存；③ 撤销 ba5b8fe 的「旧接口归属为准」——恢复 66e289e 的 encryptedHomePage 为主（nearSts 按最近平台给方向，和车来了一致；旧接口 homePageInfo 顶层 lines 永远给 direction 0=花园公交站，站到对面平台时方向必反），旧接口仍作异常兜底。测试 `test/home-direction.mjs`、`test/ui-smoke.mjs`（LINE_DIR_KEY v2、saveLineDirPref 调用数 3）。
- 首页站点↔线路归属回退旧接口 + 新接口只补方向（2026-12-26 早 9）：新接口 `encryptedHomePage`（type=5）的 `nearSts[].lines[]` 按名字相近把同名站混在一起（6 米「龙溪村委会」被塞进都江堰201A，真正在「龙溪村村委会」的都江堰201A 跑到了第一张卡）。修复：`ChelaileClient.nearby()` 重新以旧 `stop!homePageInfo.action`（type=1）的 `nearSts[].lineNameList` / 顶层 `lines`（到站）为站点与线路归属基准，再 `mergeEncryptedDirections()` 用新接口按 `sId` 对上同一站、按归一线路名（剥尾「路」）补：① 旧接口没 `toward` 的线路补 `line.endSn`；② 旧 `lineNameList` 里有、但旧 `lines`（无实时）没有的线路补一条（`toward` + `stnStates` 最近有效 state 的 value/travelTime/away/arrived）。新接口不再新增旧归属里没有的线路（都江堰201A 不再出现在龙溪村委会）；新接口完全取不到时才整包用新接口解析。`lib/chelaile.mjs` nearby 同步同一合并逻辑。测试 `test/home-direction.mjs`。
- 首页方向数据源换 encryptedHomePage（2026-12-26 早 8，照参考 App `com.zyoux.trackr` 做法）：车来了 `stop!homePageInfo.action`（type=1）的 `nearSts[].lines` 是空数组，只有顶层 `lines`（有实时车的线路）带 `endSn` 方向；换成 `stop!encryptedHomePage.action`（`type=5`、`permission=0`）后 `nearSts[].lines[]` 每条都带完整 `line`（`endSn`=方向终点、`name`、`lineId`、`firstTime/lastTime`、`direction`）+ `stnStates[]`（最多 3 辆：`value`=还有几站（等价旧 `target.order-stnState.order`）、`travelTime`=秒）。Java `ChelaileClient.nearby()` 走新解析（`nearbyFromHomePage`），无数据/异常回退旧 `nearbyLegacy`；`lineNameList` 从 `lines[].line.name` 去重生成（新接口该字段为空）；`stnStates` 空→保留线路行（toward 有、eta/away null，前端显示「暂无到站时间」+ 60s 补拉）；地铁站（`isSubway=1`）不进列表。`lib/chelaile.mjs` nearby 同步。测试 `test/home-direction.mjs`。
- 首页方向自动获取修正（2026-12-26 早 7）：① `appendGridCell` 缺 `toward` 时的异步反查原来把 `opts.stationId` 当 `preferLineId` 传进 `findDirectionForStop`（参数错位），会挑到反方向的终点 → 改为先 `getDetail(opts.lineId)` 拿本行方向的 `endSn`（lineId 本身带方向，最准），拿不到再退回 `findDirectionForStop(..., opts.lineId)`。② `appendPreferredArrival` 改用 `getDetail`（缓存）并按 `findStation(detail, a.stationId, group.name, lat, lng)` 找站（同站共用 sId，招呼站按坐标挑最近），不再只按站名硬匹配。
- 设置「首页自动刷新定位」开关（2026-12-26 清晨 6）：`#setHomeLocate` + `#homeAutoLocateToggle`（乘车码按钮之后），存储键 `cdbus.homeAutoLocate`，默认开启（只有显式 "0" 才关）；`homeAutoLocateEnabled()` 接入 `startHomeAutoRefresh` 的 `refreshHome({budget:8, locate:...})`、`catchUpHome` 和底部 60 秒静默 `relocate` 循环；启动首次定位与手动下拉刷新不受影响。新增 `test/settings-home-locate.mjs`，ui-smoke 的 5 秒刷新断言同步改成新写法。
- 首页方向跟随详情页选择 + 本地持久化（2026-12-26 清晨 5）：用户要求「首页方向跟随用户进入详情页选择的方向，退出详情页和重新进入软件都是用户上次选择的方向」。实现：`cdbus.lineDir.v1`（`城市|去路后缀的线路名` → `{lineId,routeDirId,toward}`，localStorage 持久化）；`loadMatrix`、`switchDetailDirection`、`switchLineDirection` 都 `saveLineDirPref`（没变化不写盘）；首页 `appendArrivalCell` 发现偏好方向 ≠ nearby 的 lineId 时改走 `appendPreferredArrival`（按偏好 lineId 查 detail 找回本站站序，方向和点击都用该方向，到站用正确站序去拉），`appendLineCell` 的 `findDirectionForStop` 传 `preferLineId`；回首页 `homeDirDirty` 触发立即 `refreshHome`（不用等 30 秒）；重启后从 localStorage 恢复。
- 城市按钮收起后整行折叠不留白（2026-12-26 清晨 4）：用户截图「按钮是不会出现了，但是有空白」——按钮隐藏后 `#homeTop` 仍占高。加 `#homeTop.city-btn-off { height:0; padding/margin:0; overflow:hidden }`；`syncCityBtnCollapse` 在 p>=1 首次收起时 `setCityBtnRowCollapsed(true)` 并 `window.scrollTo(0, Math.max(0, y - hideAt))` 抵消滚动（画面不跳）；`cityBtnHideAt` 缓存高度（折叠后 offsetHeight=0 不能再量）；1 秒下滑维持 reveal 时 `setCityBtnRowCollapsed(false)` 恢复；非首页也恢复。
- 城市按钮收起后要「下滑维持 1 秒」才再显示（2026-12-26 清晨 3）：用户要求「下滑维持一秒城市切换按钮才会重新出来，普通的下滑刷新按钮不会出来」。实现：`cityBtnHidden` 一旦收起，滑回顶部也不自动恢复；`scheduleCityBtnReveal()` 用 1000ms 定时，只有手指在顶部保持满 1 秒（期间滚走或松手就 `cancelCityBtnReveal`）才把 hidden 清掉并带 .28s 过渡放大回来。`beginPull`（顶部起手）、`movePull` 的 armed 到顶分支、以及顶部的 `touchstart` 监听启动计时；`endPull` / `doRefresh` 一律作废计时 —— 普通快速下拉刷新不会把按钮带出来；刷新完成也不自动显示。离开首页 showView 会清状态。
- 首页城市切换按钮「向左上角渐变缩小」收起动画（2026-12-26 清晨 2）：用户原话「还是平滑收起动画啊，而不是向左上角渐变缩小收起动画」并给了参考视频（别的 App 大标题边滚边缩小淡出）。实现：`syncCityBtnCollapse()` 按滚动进度把 `#cityBtn` 以 `transform-origin: left top` 从 1 缩到 0.55、opacity 1→0（smoothstep 缓动，窗口取 `#homeTop.offsetHeight`，滚到搜索栏吸顶正好收完）；关键是吐槽「平滑收起」后改成**原地**收起：transform 里补 `translateY(y)` 抵消页面滚动，按钮钉在左上角再叠 `-6/-10px` 的向左上角偏移，`#homeTop` z-index 18→20 压在吸顶 `#homeBar` 上面，所以是按钮原地缩小淡出而不是被整行顶走。rAF 节流写 inline transform/opacity，非首页清空；showView 切页同步一次；回滚/下拉刷新回顶自动反向放大淡入。注意之前 `.homecitybtn` 的 `transform/opacity` transition 已删（用户嫌慢），滚动驱动不需要 transition。
- 首页下拉刷新回顶 + 城市按钮残留过渡清理（2026-12-26 清晨）：用户反馈首页城市切换按钮会「慢慢向左上角渐隐缩小」，下拉刷新后按钮不回来，只有用力下压才出现。查明：① 取消吸顶时 `.homecitybtn` 的 `transform/opacity` 过渡没删干净（`bindCityHideOnScroll` 已删，过渡还在，按下/隐藏会有慢速缩放感）→ 只保留 background/box-shadow 过渡；② 首页在列表中间开始下拉时不再允许手势（`!atTop()` 直接 return），必须松手再拉一次才能刷新，且刷新手势不影响页头 → 改为 `armed`：非顶部起手只记起点、不 preventDefault，页面滚到顶部后把当前手指位置当新起点接着拉，同一次手势直接进入下拉刷新；③ `doRefresh` 完成后 `window.scrollTo(0,0)`，确保城市切换按钮（在页头）露出来。测试断言见 ui-smoke 下拉刷新段。
- 掌上公交坐标统一 WGS84（2026-12-26 凌晨）：掌上公交（MyGolbs）返回的站点坐标和 CMD=106 的附近查询都是 **GCJ-02**（实测呼和浩特 18 路「糖厂西区」：用 GCJ 坐标查 nearby 距离 0 米，用 WGS 坐标查到 500 米外的「西机务段」），而 App 定位（Locator）和车来了数据是 WGS84。之前原样输出，详情页 `nearestStation` 拿 WGS 定位和 GCJ 站点坐标比距离，会把隔壁站标成「离我最近」（用户截图：糖厂西区被标蓝、绿标落在西机务段）。修复：`MyGolbsClient` 输出站点坐标（lineDetail / searchStations / nearby）统一 `Geo.gcjToWgs`，`nearby()` 入参 `Geo.wgsToGcj`。纯掌上公交城市（mg-*）和车来了无实时回退掌上公交的线路都受影响。
- 设置页底部留白 + 滚动收起门槛（2026-12-26 凌晨）：设置页 `#diag` 是 fixed 浮层，body 的 96px 底部留白管不到它，字号调大/小屏时最后一项「关于」被悬浮底栏压住，滚到底也顶不上来 → `#diag > div` 加 `padding-bottom: calc(96px + env(safe-area-inset-bottom, 0px))`（min-height:100% 含 padding，内容不满屏不会多出滚动）；同时设置页可滚距离常常只有几十像素，`y > 60` 的收起门槛永远达不到 → `#diag` 的 scroll 收起门槛降到 `dy > 6 && y > 8`。
- 当前城市卡蓝框（2026-12-25 晚 4）：`.cps-city.cur` 原来 `border-color: accent` + `box-shadow: 0 0 0 1px accent` 叠加成 2px 粗蓝框，圆角处发粗。改为只留 1px border，`box-shadow: var(--glass-shadow)`。
- 站点页刷新修复（2026-12-25 晚 3）：站点页（`#detail.station-mode`）下拉刷新/5 秒自动刷新原来走 `loadMatrix`，用残留的 `view.lineId` 把上一条线路页重新画出来（用户反馈「下滑刷新进入旧页面」）。修复：新增 `isStationPageMode()` + `refreshStationPage()`（按站点坐标 rpc nearby 重新渲染），`doRefresh`/`startDetailAutoRefresh`/`loadMatrix` 都加站点页分支/守卫；`renderFavStopPage` 清空 `view.lineId/routeDirId/lineName/data/buses/directions` 并停掉详情/线路定时器。
- 城市提示行（2026-12-25 晚）：首页「您似乎在 XX，点击切回」提示行点击不再打开城市面板，而是直接 `switchCity(lc.cityId, lc.city, true)` 切到定位所在城市（没有定位结果时才回退打开面板）。
- 站点页显示修复（2026-12-25 晚）：线路页把 `#dlist` 隐藏（站名条已含到站信息），导致从搜索站名/收藏进入站点页时到站列表不可见，且上一条线路残留的车辆芯片（#dbuses）、同站其它（#dothers）没清。修复：站点页渲染时给 `#detail` 加 `station-mode` 类（CSS 放开 `#detail.station-mode #dlist`），渲染前清空 `#dbuses`/`#dothers`/`#depbar`/`#dbusinfo`；`openDetail` 进入线路页时移除 `station-mode`。
- 首页二段式吸顶（2026-12-25 晚 2）：城市大字（`#homeTop`，position: relative）随内容滚走；搜索框 + 去哪儿栏拆到 `#homeBar`（position: sticky; top:0; z-index:19）浮空吸顶，内容从它下面滚过去（参考视频）。`#homeBar` 自己铺 `--bg` + 底部渐隐 `::after`，间距压缩选择器从 `#homeTop` 改到 `#homeBar`；下拉刷新基准 baseTop 首页取 homeBar 下沿。
- 首页取消吸顶（2026-12-25 晚）：`#homeTop` 从 `position: sticky` 改为 `relative`，头部（城市按钮/搜索/去哪儿）随内容正常滚走；上滑收起动画（`bindCityHideOnScroll`/`city-collapsed`）整体删除；`stickyEl()` 首页返回 null（详情页仍 #dtop）。顶栏 `.topline` 去掉负边距拉满屏，改为 `width:100%; margin-left:0; margin-right:0` 与下面卡片左对齐。设置页不再是根页面（`ROOT_VIEWS` 去掉 diag），从设置返回 = 回公交首页。
- 乘车码（2026-12-25 下午）：点首页乘车码按钮弹「打开哪个乘车码」底部选择（支付宝 / 天府通）；设置里「乘车码」可设默认（每次询问 / 支付宝 / 天府通）。支付宝深链 `alipays://platformapi/startapp?appId=200011235`（`com.eg.android.AlipayGphone`，公交乘车码小程序，来源参考同类 App `com.zyoux.trackr` 的反编译）；天府通仍走 `cdtft://cdtft.cn/Tft/TFTQR`。Android 11+ `queries` 已声明这两个 scheme/包；云闪付按用户要求不做。
- 首页站点卡改版（2026-12-25 下午）：站点卡从三列线路名网格改为参考 App 的行式布局——`[线路号 chip] → 方向` + 右下「N 分钟（绿）还有 N 站」，无实时线路显示「暂无到站时间」；卡头加「距离 · N 条线」meta（反查补齐/剪枝后刷新计数）。旧行里的方向用 `→ 前缀` 而不是「往 」（测试有「往 …」禁令）。待发车/收班时间仍不在首页出现。
- 刷新节奏（2026-12-25 下午最终版）：地铁页 5 秒（车标/列车/到站抽屉）、线路详情页 5 秒、**首页 30 秒**（定时器 + resetCountdown 都要改，测试断言同步）、盯站服务 15 秒。
  - 只要市级（2026-12-25 下午）：`BusBridge.isCountyLevelName` 按行政名后缀过滤——县/区/旗/镇/乡/矿区/开发区/新区/园区/机场/港区/管理区 结尾的不进城市面板（车来了 500→483、掌上公交 579→461）；定位到县级（GPS 在威远县等）仍可用（assertCity 走全国表不在面板过滤范围内）。
- 城市面板省份排序（2026-12-25 下午）：左栏省份按拼音英文字母排序（`PROV_PY` 内置省级拼音表，直辖市/其他城市也在内，「其他城市」垫底）——不再按城市数排序。
- 城市面板直辖市分组 + 液态玻璃（2026-12-25 下午）：`cityProvinceOf` 把北京/上海/天津/重庆归入「直辖市」一组（省份列表排最前）；面板按钮/城市卡/省份列表统一液态玻璃（`--glass-surface`/`--glass-border`/blur/`--glass-shadow`），完成按钮为玻璃底 + 主色描边文字。
- 城市切换面板三处微调（2026-12-25 下午）：城市卡不显示数据来源标签；搜索拼音全量覆盖（`app/assets/city-pinyin.js` = 车来了 API 拼音 + 掌上公交城市名 tiny-pinyin 离线转写，共 1075 条，由 `tools/gen-city-province.mjs` 一并生成）；搜索占位示例改「北京 / Beijing」。
- 顶栏改版（2026-12-25 下午）：首页「已定位」行（locline/loctext）整体取消，`setLocbar` 保留为 no-op 壳（调用点众多不逐处删）；设置入口从顶栏移到底栏 tabbar（`#settingsBtn` 变成 tabbtn ⚙️ 设置，activate 分流 `btn === ts → openDiag()`，设置页 tabbar 可见且高亮）。注意测试桩 `getElementById` 任意 id 都建元素，「元素不存在」断言必须查源码。
- 城市切换 UI 改版（2026-12-25）：首页左上角大字城市名（22px `.homecitybtn`，图一参考但缩小）+ 定位不一致提示行 `#cityHint`（「您似乎在 XX，点击此处切换城市」，`state.locatedCity`）；设置里「当前城市」入口已取消。切换面板重建为底部抽屉（图二）：定位 chip + 重新定位、热门 chips（`CP_HOT`）、左省（带数量，直辖市排最前/其他城市垫底）右城（卡片带「车来了数据/掌上公交数据」来源标签）。省份归属来自 `app/assets/city-province.js`（`window.CITY_PROVINCE`，由 `tools/gen-city-province.mjs` 从 pca-code.json 生成，键为去后缀名；民族自治州后缀也要剥，凉山彝族自治州→凉山）。注意 DOM 桩 `getElementById` 对任意 id 都建元素，测「元素不存在」必须查源码；`switchCity` 后要 `updateCityHint()`。
- 用户要求：以后新增/发现可支持的城市都要接入，不要只加本次城市。
- 人工精选节点仍需同步：`ChelaileClient.CITY_TABLE` 与 `provinceOf`、`lib/cities.mjs`、前端 `CITY_INITIAL` / `provinceOf` / `PROVINCE_ORDER`、许可协议/设置/README 文案与测试（全国动态城市不用同步这些）。
- 当前非四川精选城市：珠海(242)、呼和浩特(049)、包头(067)、武汉(000)、天津(006)、合肥(005，车来了，无实时线路回退掌上公交「合肥市」)。城市选择器按省份分组且支持展开/收起。

## 掌上公交回退补充（2026-12-23）

- 车来了主源城市若线路返回 `state<0` / `sfNotOpen`（明确无实时），`BusBridge` 会在 `detail` / `matrix` / `arrivals` / `stationStatus` 四处回退到掌上公交对应城市（映射表 `MG_FALLBACK_CITIES`，如武汉→武汉市、内江→内江市、包头→包头市、绵阳→绵阳市、珠海→珠海市等）。
- 详情页换方向（switchLineDirection）后立刻按自动刷新同款管线刷全部数据：relocate(4000) → loadMatrix(scrollStations) → refreshLineBuses → refresh(false)（2026-12-25）。
- 匹配方式：按同号线路 + 有序站名 LCS 匹配方向；车来了与掌上公交线路名可能只差「路」/括号/「-运营公司」，先用严格名、再用基名，并要求掌上公交 `CMD=104` 返回 `hasReal=1` / 有实时车辆或预测才切换。返回时保留车来了 lineId 和线路名。匹配结果和失败有缓存，避免反复全目录扫描。
- 回退后站点来自掌上公交，站序可能与车来了差一两站；前端 `loadMatrix` 进页选站时先按站名/站号找，再退回站序。

## 发车时刻表历史补齐（2026-12-23）

- 车来了 `line!preStartTimetableNew.action` 的 `tabType=0` 只返回当天预测，不会带 `yesterdayTimetable`；没有当天时刻表时（`segments` 为空，含 `timeTableType=2` 固定间隔且无班次），需要再请求 `tabType=1` 拿历史班次。
- 历史班次优先 `yesterdayTimetable`（昨日实际），其次 `beforeYesterdayTimetable`（前日实际），最后才用 `timetable`（今日已跑出的实际班次）。Java `ChelaileClient.timetable` 与 Node `lib/chelaile.mjs` 同步此逻辑。
- 车来了当天与历史都没有班次时，`BusBridge` 的 `timetable` 分支对掌上公交回退线路再试 `CMD=207`（计划/历史推算时刻表）；保留车来了 lineId 和线路名。

## 天津 / 武汉地铁线路图（2026-12-23）

- 天津/武汉地铁在地铁页城市切换里提供线路与站序静态数据；成都实时列车不受影响。
- 天津线路数据来自高德 drw/info（`app/assets/metro-tj-data.js`），部分站点带高德到站查询（`TianjinMetroClient`）。
- 武汉地铁数据来自高德 drw/info（`app/assets/metro-wh-data.js`），只做线路图，不接实时到站。
- 地铁城市跟随定位（2026-12-24）：`cdbus.metroCity` 只在「选它时所在城市」有效（`cdbus.metroCityFor` == 当前 cityId），换城市就由 `syncMetroCityWithLocation()` 自动切到当前城市对应的地铁城市（007→cd、006→tj、000→wh、005→hf，其余→cd）。调用点：openMetroPick / openMetro / renderMetroPickList / resolveCityForPosition / switchCity。
- 地铁图按钮（2026-12-25）：有整图数据的城市在「线路选择」右上角有「地铁图 / 线路列表」切换（`#mpMapToggle`，`metroMapWanted` 三态，切换城市重置；天津/武汉默认整图，成都/合肥默认列表）。成都/合肥官方图数据来自高德 drw（`webapi.amap.com/subway/data/{adcode}_drw_{city}.json`，5101=成都、3401=合肥），由 `tools/gen-metro-official.mjs` 生成 `metro-chengdu-official.js` / `metro-hefei-official.js`（配色覆盖成各自官方色；stations 里带真实经纬度给站点详情用）。注意：抓 drw 必须 Buffer.concat 后一次性 toString('utf8')，按 chunk 拼字符串会切碎多字节汉字。
- 合肥地铁（2026-12-24）：不做线路图，和成都地铁一样是线路列表 + 实时到站。数据 `app/assets/metro-hefei-data.js`（官方 H5 bas/smartstation 接口抓取：线路/站序/站号）；到站由 `HefeiMetroClient` 请求 `hfapp-new.hfgdjt.com//bas/smartstation/v1/bas/schedule/station`，请求头需 RSA-MD5 签名（appid A340120220800001 + 内置公钥）。方向映射：接口 down = 往 to，up = 往 from。
- 地铁站点详情（2026-12-25）：地图点站名/圆点弹高德式气泡（设为起点/设为终点/站点详情），详情抽屉含线路 chips、开往 X 方向+首末班、途经站点横滑条（换乘气泡+当前站高亮）、附近公交站。合肥数据走官方 `v2/bas/station/detail`（真实坐标/每方向工作日+周末首末班/出口/站区图 mapUrl/站台3D图 access_uri+media_id）+ `ipis/station/nearby_bus`（BusBridge: metroHfStationDetail/metroHfNearbyBus）；天津/武汉走数据文件（线路级首末班）+ 车来了 nearby（坐标来自 metro-tj/wh-data.js）。票价接口里没有（官方 App 可能写死）；武汉无实时到站。
- 合肥地铁车标：官方没有车辆位置接口，只有各站预计到站时间（`arrival_time` 绝对时间）。前端 `hfTrainsFromResults` 把整线各站 up/down 的到站时刻按顺序串成一趟车（相邻站间隔 20s~7min），再用「当前时间在两站到站时刻之间的比例」作为车标 progress（`pos.fixed`），复用成都的 `applyMetroTrainsToTrack` 绘制。刷新请求是每站一次 `metroHfArrivals`（约 26~40 个），有 4.5s 节流（地铁页自动更新 2026-12-25 起改为 5 秒一轮：车标/列车 5s、到站抽屉 5s）。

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
