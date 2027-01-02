import fs from 'node:fs';
import assert from 'node:assert/strict';

const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
const java = fs.readFileSync(new URL('../app/src/com/chengdu/bus/ChelaileClient.java', import.meta.url), 'utf8');
const bridge = fs.readFileSync(new URL('../app/src/com/chengdu/bus/BusBridge.java', import.meta.url), 'utf8');

/* 车来了接口语义：cc 是乘车段数，换乘次数 = cc - 1；策略/时间参数/方案字段全部保留 */
assert.ok(/plan\.put\("transferCount", Math\.max\(0, cc - 1\)\)/.test(java), 'transferCount 必须 = cc - 1');
assert.ok(/extra\.put\("isSelectTime", isSelectTime \? "1" : "0"\)/.test(java) &&
  /extra\.put\("departure_time"/.test(java), '规划请求应支持出发时间');
assert.ok(/plan\.put\("tag", tr\.optString\("tag"/.test(java) && /plan\.put\("showRefresh"/.test(java) &&
  /plan\.put\("outOpTime"/.test(java) && /plan\.put\("routeId"/.test(java), '方案应保留 tag/showRefresh/outOpTime/routeId');
assert.ok(/rs\.put\("polyline", transitPolyline/.test(java) && /rs\.put\("viaStops"/.test(java) &&
  /rs\.put\("alternatives"/.test(java) && /rs\.put\("finalStation"/.test(java), '线路段应包含 polyline/viaStops/alternatives/finalStation');
assert.ok(/result\.put\("answer", data\.optString\("answer"/.test(java) && /result\.put\("message", data\.optString\("msg"/.test(java),
  '短距离 answer=99 与提示文案要返回给前端');
assert.ok(/fromCoordType/.test(java) && /destCoordType/.test(java) && /from\.optString\("coordType", "wgs84"\)/.test(bridge) && /dest\.optString\("coordType", "gcj02"\)/.test(bridge),
  '规划接口要按起终点各自坐标类型转换');
assert.ok(/boolean selectTime = args\.optBoolean\("isSelectTime", false\)/.test(bridge) &&
  /args\.optLong\("departureTime", 0\)/.test(bridge), 'BusBridge 应透传出发时间参数');

/* 新去哪儿页：车来了策略、时间面板、方案卡、首段实时、详情翻页/站点展开 */
for (const txt of ['时间短', '少步行', '少换乘', '不坐地铁', '现在出发', '今天', '明天', '后天']) {
  assert.ok(html.includes(txt), '去哪儿页缺少文案：' + txt);
}
assert.ok(/\.route-timebtn::after \{[^}]*border-top: 5px solid currentColor;/.test(html), '现在出发按钮后面应有实心倒三角');
assert.ok(/id="routeStrategies"/.test(html) && /data-st="0"/.test(html) && !/小车推荐/.test(html) && /id="routeTimeBtn"/.test(html) && /id="routeTimeModal"/.test(html),
  '缺少策略栏/出发时间入口/时间面板');
assert.ok(/strategy: "0", selectedTime: null/.test(html), '默认策略应为 strategy=0 时间短并保留时间选择状态');
assert.ok(/isSelectTime = true;/.test(html) && /departureTime = routePlacesState\.selectedTime\.epoch/.test(html),
  '选择时间后规划请求要带 isSelectTime/departureTime');
assert.ok(/function routePlansApplyStrategy/.test(html) && /st === "3"/.test(html) && /不坐地铁/.test(html),
  '不坐地铁策略要过滤地铁方案');
assert.ok(/function renderRouteShortTrip/.test(html) && /终点距离较近，推荐步行前往/.test(html) && /route-trip-card/.test(html),
  '短距离 answer=99 应显示步行/骑行卡而不是空结果');
assert.ok(/routePlanFirstRide/.test(html) && /routePlanLiveText/.test(html) && /rpcWithTimeout\("arrivals"/.test(html),
  '方案卡要显示首段公交实时到站');
assert.ok(/function routePolylinePoints/.test(html) && /appendPoly\(seg\.polyline\)/.test(html),
  '方案地图要使用接口返回的真实 polyline');
assert.ok(/function renderRoutePlanDetailInto/.test(html) && /cl-summary-time/.test(html) &&
  /cl-ride-line/.test(html) && /cl-nextbox/.test(html) && /cl-walk-nav/.test(html) &&
  /seg\.alternatives/.test(html) && /seg\.entrance/.test(html) && /route-stops-toggle/.test(html),
  '方案详情应复刻车来了时间轴：摘要、连续竖线、最近一班、步行方案、展开站点和进出口');
assert.ok(/id="routeOdCard"/.test(html) && /id="routePlacePickerOrigin"[^>]*placeholder="我的位置"/.test(html) &&
  /id="routePlacePickerInput"[^>]*placeholder="你要去哪儿？"/.test(html) && /id="routeOdSwap"/.test(html),
  '空白搜索页顶部应有同一个卡片里的起点我的位置、终点你要去哪儿？以及右侧交换按钮');
assert.ok(/id="routeSearchPickPage"/.test(html) && /id="routeSearchPickMe"/.test(html) && /id="routeSearchPickMap"/.test(html) &&
  /id="routeSearchPickBody"/.test(html), '二级搜索页应有搜索框、我的位置、地图选点与历史结果区');
assert.ok(/id="routeLocateMe"/.test(html) && /function routeLocateMe/.test(html) && /routeLocateMe/.test(html),
  '去哪儿地图首页要有快速回到当前位置按钮');
assert.ok(/\.rmp-locate \{ position: absolute; right: 14px; top: -58px;/.test(html) && /id="routeMapPickBottom"[\s\S]{0,800}id="routeMapPickLocate"/.test(html),
  '地图选点的快速回到当前位置按钮应放在底部卡片上方，不放在顶部栏内');
assert.ok(/\.route-od-swap svg \{[^}]*transform: rotate\(90deg\);/.test(html),
  '起终点切换图标应旋转90度，上下显示而不是左右显示');
assert.ok(/id="routeMapPickPage"/.test(html) && /id="routeMapPickLocate"/.test(html) && /id="routeMapPickConfirm"/.test(html) &&
  /id="routeMapPickAddr"/.test(html), '地图选点页应有中心选点、地址、回到当前位置和确定按钮');
assert.ok(/window\.cdBusDetailMapCenter/.test(html) &&
  /notifyDetailMapCenter/.test(fs.readFileSync(new URL('../app/src/com/chengdu/bus/DetailMap.java', import.meta.url), 'utf8')) &&
  /notifyDetailMapCenter/.test(fs.readFileSync(new URL('../app/src/com/chengdu/bus/MainActivity.java', import.meta.url), 'utf8')),
  '地图拖动结束后原生应回传镜头中心坐标供逆地理与确认选点');
assert.ok(/function routeMapPickFetchAddress/.test(html) && /rpcWithTimeout\("regeo"/.test(html), '地图选点要自动逆地理地址');
assert.ok(/function routeSwapOdPoints/.test(html) && /origin\.coordType \|\| "wgs84"/.test(html) &&
  /dest\.coordType \|\| "gcj02"/.test(html), '交换起终点要交换坐标与坐标类型，并传给规划接口');
assert.ok(/#routeSheet:not\(\.plans\) #routeSearchBox \{[^}]*background: var\(--glass-search-bg\)[^}]*backdrop-filter: var\(--g-blur\)/.test(html) &&
  /#routeSheet:not\(\.plans\) #routeSheetBody \{ display: none !important; \}/.test(html),
  '去哪儿搜索首页只显示悬浮圆角搜索框，半透明且隐藏主体');
assert.ok(/if \(routePlacesState\.timeOpen\) \{ routeCloseTimeModal\(\); return true; \}/.test(html),
  '返回键应先关闭时间选择弹窗');

console.log('PASS 去哪儿规划 v2：cc-1/策略/时间/首段实时/短距离步行/真实折线/详情翻页');
