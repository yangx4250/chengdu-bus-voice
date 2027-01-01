import fs from 'node:fs';
import assert from 'node:assert/strict';

/* 去哪儿：
   1) 入口移到底栏（轨道交通后面），与公交/轨道交通/设置平级；
   2) 去哪儿页左上角返回按钮取消；
   3) 方案可收藏，收藏的方案只在去哪儿页显示，不进首页收藏。 */

const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
const tabbar = (html.match(/<div id="tabbar">[\s\S]*?<\/div>\s*\n\s*<script>/) || [''])[0];

assert.ok(/id="tabBus"[\s\S]*id="tabMetro"[\s\S]*id="tabRoute"[\s\S]*id="settingsBtn"/.test(tabbar),
  '底栏顺序应为 公交 / 轨道交通 / 去哪儿 / 设置');
assert.ok(/id="tabRoute"[^>]*class="tabbtn"/.test(tabbar), '去哪儿不是 tabbtn');
assert.ok(/var ROOT_VIEWS = \{[^}]*route:\s*1/.test(html), '去哪儿未列为平级根视图');
assert.ok(/viewStack = \[name\]/.test(html) && /name === "route"/.test(html), '进入去哪儿未清栈');
assert.ok(!/id="rback"/.test(html), '去哪儿页左上角返回按钮没删');
assert.ok(!/id="routeEntry"/.test(html), '首页去哪儿入口没删');
assert.ok(/else if \(btn === tr\) \{ openRoutePlanner\(\);/.test(html), '底栏去哪儿按钮没接 openRoutePlanner');
assert.ok(/var cands = \[tb, tm, tr, ts\]/.test(html), '底栏滑动气泡未包含去哪儿');

assert.ok(/var PLAN_FAV_KEY = "cdbus\.planFavorites"/.test(html), '缺独立方案收藏存储');
assert.ok(/function togglePlanSaved\(plan, dest, origin\)/.test(html), '缺方案收藏切换');
assert.ok(/function renderSavedPlans\(\)/.test(html), '缺收藏方案渲染');
assert.ok(/id="savedPlans"/.test(html), '去哪儿页缺收藏方案容器');
assert.ok(/plan-save-btn/.test(html), '方案卡片缺收藏按钮');

/* 首页收藏只读 cdbus.favorites，方案收藏写 cdbus.planFavorites */
assert.ok(/var FAV_KEY = "cdbus\.favorites"/.test(html), '首页收藏键不对');

/* 去哪儿页固定视口，内部滚动，顶部输入区不随手指移动 */
assert.ok(/#route \{ position: fixed;[^}]*display: flex; flex-direction: column/.test(html),
  '#route 没有固定视口并有独立滚动容器');
assert.ok(/#routeScroll \{[^}]*overflow-y: auto/.test(html), '#routeScroll 没有内部滚动');
assert.ok(/id="routeScroll"[\s\S]*id="savedPlans"[\s\S]*id="routeBox"/.test(html),
  '收藏方案和结果列表没放进 #routeScroll');

/* 收藏的方案默认是紧凑「起点 → 终点」一行，点开才展开完整方案详情 */
assert.ok(/function savedPlanRouteText\(item\)/.test(html), '缺收藏方案起终点标题');
assert.ok(/return from \+ " → " \+ to;/.test(html), '收藏方案标题不是「起点 → 终点」');
assert.ok(/\.sp-head \{[^}]*cursor: pointer/.test(html), '收藏方案行不可点');
assert.ok(/\.sp-detail \.hidden|\.sp-detail/.test(html), '缺收藏详情容器');
const sp = (html.match(/function renderSavedPlans\(\) \{[\s\S]*?\n  \}/) || [''])[0];
assert.ok(/detail\.classList\.add\("hidden"\)/.test(sp) && /head\.onclick = function \(\)/.test(sp),
  '收藏方案应默认收起、点开才渲染详情');
assert.ok(/renderPlan\(item\.plan/.test(sp), '展开时没有渲染完整方案');

/* 「我的位置」自动替换成真实地址（高德逆地理，WGS84→GCJ02 后请求 regeo） */
const amap = fs.readFileSync(new URL('../app/src/com/chengdu/bus/AmapBridge.java', import.meta.url), 'utf8');
const bridge = fs.readFileSync(new URL('../app/src/com/chengdu/bus/BusBridge.java', import.meta.url), 'utf8');
assert.ok(/JSONObject reverseGeocode\(double lat, double lng\)/.test(amap), '缺高德逆地理方法');
assert.ok(/search\.getFromLocation\(query\)/.test(amap), '逆地理没用 getFromLocation 同步接口');
/* 高德搜索 SDK 不调用隐私合规会直接抛异常（POI/换乘一直悄悄回退车来了，逆地理永远为空） */
assert.ok(/ServiceSettings\.updatePrivacyShow\(/.test(amap) && /ServiceSettings\.updatePrivacyAgree\(/.test(amap),
  '高德搜索 SDK 没做隐私合规初始化');
assert.ok(/case "regeo"/.test(bridge), 'BusBridge 缺 regeo 分派');
assert.ok(/systemReverseGeocode\(/.test(bridge), '缺 Android Geocoder 兜底逆地理');
assert.ok(/regeo: 1/.test(html), 'regeo 没加 CITY_FREE_METHODS');
assert.ok(/function myLocationName\(lat, lng\)/.test(html), '前端缺 myLocationName');
assert.ok(/wgs84ToGcj02\(la, ln\)/.test(html), '逆地理前没转 GCJ02');
const mln = (html.match(/function myLocationName\(lat, lng\) \{[\s\S]*?\n  \}/) || [''])[0];
assert.ok(/if \(name\) myLocNameCache\[key\] = name;/.test(mln), '逆地理失败的空结果被缓存，之后不会再重试');
const pr = (html.match(/async function planRoute\(\) \{[\s\S]{0,2500}/) || [''])[0];
assert.ok(/await myLocationName\(fromLat, fromLng\)/.test(pr), 'planRoute 没把「我的位置」换成地址');
assert.ok(/if \(addrName\)/.test(pr), '取不到地址时没有退回「我的位置」');
const rs = (html.match(/async function resolveStart\(\) \{[\s\S]{0,900}/) || [''])[0];
assert.ok(/myLocationName\(fix0\.lat, fix0\.lng\)/.test(rs), 'resolveStart 没替换空起始地');
assert.ok(/item\.origin\.name === "我的位置"/.test(html), '旧收藏里的「我的位置」没有替换');
assert.ok(/!item\.origin\.name \|\| item\.origin\.name === "我的位置"/.test(html),
  '收藏方案起点名为空时也要尝试替换地址');

/* 收藏按钮不再悬浮盖住标题：放进 planhead 末尾 */
/* renderPlan 现在只是委派给 renderPlanDetail，收藏按钮挂在后者的标题行里 */
const rp = (html.match(/function renderPlanDetail\(plan, idx, dest, origin\) \{[\s\S]{0,1800}/) || [''])[0];
assert.ok(/head\.appendChild\(saveBtn\)/.test(rp), '收藏按钮应加到方案标题行');
assert.ok(!/position: absolute;[^}]*plan-save-btn|\.plan-save-btn \{ position: absolute/.test(html), '收藏按钮不应绝对定位悬浮');
assert.ok(/\.plan-save-btn \{[^}]*white-space: nowrap/.test(html), '收藏按钮缺不换行样式');

/* 待选地（POI 候选）要浮起且能滚：类名必须带 suggestfloat，不能写 className = "" */
const poiCss = (html.match(/#poiBox\.suggestfloat \{[\s\S]*?\}/)?.[0] || '');
assert.ok(/position:\s*absolute/.test(poiCss), '候选浮层缺绝对定位');
assert.ok(/max-height:/.test(poiCss) && /overflow-y:\s*auto/.test(poiCss), '候选浮层缺限高滚动');
assert.ok(/touch-action:\s*pan-y/.test(poiCss), '候选浮层缺纵向手势放开');
const rpcFn = (html.match(/function renderPoiCandidates\(key, pois, role\) \{[\s\S]*?\n  \}/) || [''])[0];
assert.ok(rpcFn, '缺 renderPoiCandidates');
assert.ok((rpcFn.match(/className = "suggestfloat"/g) || []).length >= 2,
  '候选浮层显示时必须带 suggestfloat（空结果和正常结果两处都要）');
assert.ok(!/box\.className = ""\s*;/.test(rpcFn), '候选浮层不能再用 className = "" 清掉 suggestfloat');
/* 位置/高度收进 layoutPoiBox：键盘弹出/收起、窗口尺寸变化都要重算 */
const layoutFn = (html.match(/function layoutPoiBox\(\) \{[\s\S]*?\n  \}/) || [''])[0];
assert.ok(layoutFn, '缺 layoutPoiBox');
assert.ok(/box\.style\.maxHeight = Math\.max\(/.test(layoutFn), '候选浮层没按剩余视口高度设 maxHeight');
assert.ok(/box\.style\.top = Math\.max\(0, ir\.bottom - rr\.top \+ 4\)/.test(layoutFn),
  '候选浮层没锚在输入框下方');
assert.ok(/visualViewport/.test(layoutFn), '候选浮层没按可视视口（软键盘）算高度');
assert.ok(/layoutPoiBox\(\)/.test(rpcFn), 'renderPoiCandidates 没调用 layoutPoiBox');
assert.ok(/addEventListener\("resize"[^;]*layoutPoiBox\(\)/.test(html), '键盘/窗口变化没重算候选浮层');
/* 候选浮层与输入框同宽（不再 inset 12px，露出后面芯片边） */
assert.ok(/left:\s*0;\s*right:\s*0/.test(poiCss), '候选浮层没有和输入框同宽');

/* 底栏收起后 #route 不再留 96px，避免底部空一截 */
assert.ok(/body\.tabbar-tucked #route \{[\s\S]*?padding-bottom:/.test(html),
  '底栏收起后 #route 仍留着给底栏的底部留白');
assert.ok(/classList\.toggle\("tabbar-tucked"/.test(html), 'tuckTabbar 没同步 body.tabbar-tucked');
/* 底栏没收起时，底部留白也要按底栏实际顶边算，不能比底栏高一截（会空出一条） */
assert.ok(/function syncTabbarReserve\(\)/.test(html), '缺 syncTabbarReserve');
assert.ok(/--tabbar-reserve/.test(html), '没有用 --tabbar-reserve 变量');
const routeCss = (html.match(/#route \{[\s\S]*?\}/) || [''])[0];
assert.ok(/padding-bottom: var\(--tabbar-reserve/.test(routeCss), '#route 底部留白没有用底栏实测高度');
assert.ok(/setProperty\("--tabbar-reserve"/.test(html), 'syncTabbarReserve 没写 CSS 变量');
/* 调出输入法时底栏不跟着抬高（藏下去），键盘收起再回来 */
assert.ok(/function detectKeyboard\(\)/.test(html), '缺 detectKeyboard 键盘检测');
assert.ok(/body\.kbd-open #tabbar \{/.test(html), '键盘弹出时底栏没有藏下去');
assert.ok(/classList\.toggle\("kbd-open"/.test(html), 'detectKeyboard 没切 kbd-open');
assert.ok(/kbdBaseH - h\) > 120/.test(html), '键盘检测阈值不对');

/* 老人模式：附近站点卡片列表，手动播报，不自动出声 */
assert.ok(/id="setElder"/.test(html) && /id="elderToggle"/.test(html), '设置页缺老人模式开关');
assert.ok(/var ELDER_KEY = "cdbus\.elderMode"/.test(html), '缺老人模式本地存储键');
assert.ok(/function renderElderHome\(\)/.test(html), '缺老人模式一站一屏渲染');
assert.ok(/id="elderStops"/.test(html) && /class="elder-head"/.test(html),
  '老人模式缺城市头部与附近站点列表');
assert.ok(/\.elder-head \{[^}]*border-bottom: 0;/.test(html), '老人首页头部不应有硬横线');
assert.ok(/\.elder-head \{[^}]*position: sticky; top: 0; z-index: 30;/.test(html),
  '老人首页城市与设置按钮应吸顶，内容从下层滚动通过');
assert.ok(/\.elder-city \{[^}]*border-radius: var\(--radius-999\)[^}]*background: var\(--glass-surface\)/.test(html),
  '城市按钮应和设置按钮一样浮空玻璃胶囊');
assert.ok(/#elderRideFab \{[^}]*backdrop-filter: var\(--g-blur-strong\)/.test(html) &&
  /--glass-ride: linear-gradient\(155deg, rgba\(239,248,255,\.97\)/.test(html),
  '老人首页乘车码按钮需要厚磨砂背景');
assert.ok(/\.elder-card-head/.test(html) && /\.elder-line-status/.test(html),
  '老人模式缺站点卡片和线路状态');
assert.ok(/id="elderRideFab"/.test(html) && /openTianfuRideCode\(\)/.test(html),
  '老人模式缺底部乘车码快捷按钮');
assert.ok(/body\.elder-home\.ride-fab-on #elderRideFab/.test(html) &&
  /classList\.toggle\("ride-fab-on", on\)/.test(html), '老人模式乘车码未服从乘车码按钮开关');
assert.ok(/body\.elder #tabbar \{ display: none !important; \}/.test(html),
  '老人模式下底栏（含设置页）应隐藏');
assert.ok(/id="elderSet"[^>]*>设置<\/button>/.test(html), '老人模式顶部设置入口应显示“设置”文字');
assert.ok(/function renderElderHome\(\)[\s\S]*?groups\.forEach/.test(html),
  '老人模式没有显示所有附近站点卡片');
assert.ok(!/setTimeout\(function \(\) \{ if \(elderModeEnabled\(\)[\s\S]*?speak\(nearbyText/.test(html),
  '老人模式不应自动播报');
assert.ok(/if \(announce && voiceOn\(\) && !elderModeEnabled\(\)\)/.test(html),
  '老人模式刷新时仍会自动播报');
assert.ok(/applyFontScale\(1\.6\)/.test(html) && /ELDER_FONT_KEY/.test(html),
  '开启老人模式没有锁定超大字号或保存原字号');
assert.ok(/elderModeEnabled\(\)\) return 1\.6/.test(html), '老人模式字号应锁死 160%');
assert.ok(/老人模式已锁定超大字号/.test(html), '老人模式下字号设置应提示锁定');
assert.ok(/elderModeEnabled\(\)\) v = 1\.6/.test(html), 'applyFontScale 在老人模式下应强制 1.6');
assert.ok(/id="elderDetail"/.test(html) && /function renderElderDetail\(\)/.test(html),
  '老人模式缺专用详情页');
assert.ok(/id="elderDetailBack"[^>]*>← 返回<\/button>/.test(html),
  '老人详情页返回按钮应显示“← 返回”');
assert.ok(/<div class="elder-detail-top">[\s\S]*?id="elderDetailBack"[\s\S]*?id="elderDetailLine"[\s\S]*?<\/div>/.test(html),
  '老人详情页线路号应在返回按钮后面同一行');
assert.ok(!/elder-detail-kicker/.test((html.match(/<div id="elderDetail">[\s\S]*?<div id="elderStationPicker">/) || [''])[0]),
  '老人详情页不应再有“公交实时 · 当前方向”提示行');
assert.ok(/class="elder-detail-card"/.test(html) && /class="elder-detail-actions"/.test(html),
  '老人模式详情页应使用卡片 + 操作按钮布局');
for (const id of ['elderDetailBack','elderDetailSwitchStop','elderDetailListen','elderDetailAlert',
  'elderDetailDirection','elderDetailFav']) assert.ok(new RegExp('id="' + id + '"').test(html),
  '老人模式详情页缺少操作按钮：' + id);
assert.ok(/id="elderDetailAlight"[^>]*>在哪里下车<\/button>/.test(html),
  '老人详情页缺少“在哪里下车”按钮');
assert.ok(/id="elderDetailTimetable"[^>]*>发车<br>时刻表<\/button>/.test(html),
  '老人详情页缺少“发车时刻表”按钮');
assert.ok(/elderDetailTimetable.*openTimetableModal\(\)/.test(html) || /\["dtimetable", "elderDetailTimetable"\][\s\S]{0,400}?openTimetableModal\(\);/.test(html),
  '老人详情发车时刻表按钮应复用现有时刻表弹窗');
assert.ok(/elderStationPickerMode === "alight"[\s\S]*?startAlight\(st\.order\)/.test(html),
  '选择下车按钮应启动下车提醒');
assert.ok(/\(alightDestNow\.name \|\| "终点"\) \+ "到了叫你"/.test(html),
  '选择下车按钮后文案应显示“xxx到了叫你”');
assert.ok(/#elderDetail \{[^}]*overflow-y: auto/s.test(html), '老人详情页内容超出时应可纵向滚动');
assert.ok(/height: calc\(100% - 64px\); overflow-y: auto/.test(html), '换站列表应单独纵向滚动');
assert.ok(/function openElderStationPicker\([^)]*\)[\s\S]*?stations\.slice\(\)\.sort/.test(html),
  '换站面板没有按站序列出全部站名');
assert.ok(/var currentBtn = null;/.test(html) && /function openElderStationPicker\([^)]*\)[\s\S]*?scrollCurrent/.test(html) &&
  /list\.scrollTop = Math\.max\(0, top/.test(html),
  '打开选择上车站面板后应自动滚到当前站');
assert.ok(/btn\.textContent = Number\(st\.order\) \+ "\. " \+ \(st\.name/.test(html),
  '换站列表缺站序和站名');
assert.ok(/id="elderFavList"/.test(html) && /function renderElderFavorites\(\)/.test(html),
  '老人模式缺收藏列表');
assert.ok(/class="elder-fav-title"[^>]*>我常坐的车<\/div>/.test(html),
  '老人模式收藏区标题应为“我常坐的车”');
assert.ok(html.indexOf('elder-fav-section') > 0 &&
  html.indexOf('elder-fav-section') < html.indexOf('id="elderStops"'),
  '老人首页“我常坐的车”收藏区应显示在附近站点上方');
const elderHomeBlock = (html.match(/<div id="elderHome"[\s\S]*?<div id="favs">/) || [''])[0];
assert.ok(/class="elder-stops-title">附近站点<\/div>/.test(elderHomeBlock) &&
  elderHomeBlock.indexOf('elder-stops-title') > elderHomeBlock.indexOf('elderFavList') &&
  elderHomeBlock.indexOf('elder-stops-title') < elderHomeBlock.indexOf('id="elderStops"'),
  '老人首页收藏与附近站点之间应有“附近站点”分组标题');
assert.ok(/function renderElderFavorites\(\)[\s\S]*?loadFavs\(\)/.test(html),
  '老人模式收藏列表没有读取现有收藏');
const elderFavFn = (html.match(/function renderElderFavorites\(\) \{[\s\S]*?\n  \}/) || [''])[0];
assert.ok(/document\.createElement\("div"\)/.test(elderFavFn) && /favType\(fav\) === "station"[\s\S]*?item\.onclick = function \(\) \{ openStationView\(fav, cardPreview\(\)\); \}/.test(elderFavFn),
  '老人模式收藏站点应可点击打开');
assert.ok(/item\.classList\.add\("station-clickable"\)/.test(elderFavFn),
  '老人模式收藏站点应有可点击状态样式');
assert.ok(/elder-fav-badge/.test(elderFavFn) && /elder-fav-where/.test(elderFavFn) &&
  /elder-fav-toward/.test(elderFavFn) && /elder-fav-status/.test(elderFavFn) &&
  /elder-fav-speak/.test(elderFavFn),
  '老人模式收藏站点卡片应包含线路号、上车站、方向、状态和“读给我听”');
assert.ok(/function elderFavoriteArrival\(fav\)/.test(html),
  '老人模式收藏站点缺少实时到站匹配');
assert.ok(/function elderFavoriteMatch\(fav\)/.test(html) &&
  /elder-fav-item station-card/.test(html),
  '老人收藏线路卡片应统一成参考图卡片样式');
assert.ok(/已过本站的车不算「这一站的车」/.test(html) &&
  !/status = \{ text: "已过本站"/.test(html.slice(html.indexOf('function renderElderDetail()'), html.indexOf('function closeElderStationPicker()'))),
  '老人详情页已过本站时应显示下一班发车时间');
const elderHomeFn = (html.match(/function renderElderHome\(\) \{[\s\S]*?\n  \}/) || [''])[0];
assert.ok(!/elder-card-arrow|head\.onclick|openStationView\(\{ stationId: group\.stationId/.test(elderHomeFn),
  '老人模式附近站卡片标题不应有箭头或点击行为');
assert.ok(!/elder-fav-open|textContent = "›"/.test(elderFavFn), '老人模式收藏项不应显示“›”');
assert.ok(/watchingHere \? "不用叫我了" : "车快到了叫我"/.test(html),
  '上车提醒开启后按钮没有切换成“不用叫我了”');
assert.ok(/setStatus\("上车提醒中 · " \+ \(target\.toward \? "往 " \+ target\.toward \+ " · " : ""\) \+[\s\S]{0,80}?target\.stationName/.test(html),
  '上车提醒 toast 应为 上车提醒中 + 方向 + 当前站点');
assert.ok(/if \(watchingHere\) \{\s*stopWatch\(\)/.test(html),
  '老人模式上车提醒按钮再次点击没有停止上车提醒');
assert.ok(/\.elder-detail-alert \{ background: var\(--glass-alert-bg\)/.test(html) &&
  /--glass-alert-bg: linear-gradient\(155deg, rgba\(83,137,196,\.42\)/.test(html),
  '老人模式上车提醒按钮背景未加深（统一 token --glass-alert-bg）');
assert.ok(/\.elder-detail-alert\.active \{ background: var\(--glass-alert-active\)/.test(html) &&
  /--glass-alert-active: linear-gradient\(155deg, rgba\(255,255,255,\.86\)/.test(html),
  '上车提醒开启时按钮背景应为浅色玻璃（统一 token --glass-alert-active）');
const elderDetailBlock = (html.match(/<div id="elderDetail">[\s\S]*?<div id="elderStationPicker">/) || [''])[0];
assert.ok(elderDetailBlock && !/🔊|🔔|⇄|☆|★/.test(elderDetailBlock),
  '老人详情页按钮不应带图标');
assert.ok(/alert\.classList\.toggle\("active", watchingHere\)/.test(html),
  '上车提醒开启状态没有同步到按钮白底样式');
assert.ok(/if \(fav\) fav\.textContent = isFav\(name\) \? "已收藏" : "收藏";/.test(html),
  '老人详情页收藏按钮不应显示星标图标');
assert.ok(/if \(elderStationPickerOpen\) \{ closeElderStationPicker\(\); return true; \}/.test(html),
  '换站面板打开时返回键应先关闭面板');
assert.ok(/var homeScrollMemory = 0;/.test(html) &&
  /if \(prevView === "home" && \(name === "detail" \|\| name === "search"\)\) \{[\s\S]*?homeScrollMemory = Math\.max/.test(html) &&
  /if \(name === "home" && \(prevView === "detail" \|\| prevView === "search"\) && homeScrollMemoryValid\)/.test(html),
  '从详情页返回首页应恢复进详情页前的滚动位置');
assert.ok(/function fillElderDeparture\(statusEl, group, a\)/.test(html) &&
  /predictionStillPending\(preRaw0\) \? preStartText\(preRaw0\)/.test(html) && /var preRaw0 = a\.preStartTime \|\| a\.preArrivalTime \|\| ""/.test(html),
  '老人模式没车时应显示下一班发车时间');
assert.ok(/function paintElderDepartureStatus\(statusEl, eta, away, arrived, pre\)/.test(html) &&
  /if \(status\.cls === "none"\) \{\s*\n\s*fillElderDeparture\(statusEl, group, a\);/.test(html) &&
  /hit && now - hit\.t < 60000[\s\S]{0,220}?paintElderDepartureStatus\(statusEl, hit\.eta, hit\.away, hit\.arrived, hit\.pre\)/.test(html),
  '老人首页缓存命中时应重画实时车/预发车，不能二次渲染回“暂无到站时间”');
assert.ok(/statusPart \+ "到" \+ stationLabel\(stationName\) \+ "。"/.test(html),
  '老人模式手动播报应为 线路名 + 开往方向 + 到站状态 + 到站名站');
assert.ok(/pv\.statusText && !view\.data/.test(html) &&
  /stationDepartureText\(state\.station && state\.station\.order\) \|\| view\.departure/.test(html),
  '进入详情页应先兜住预览/预计到站时间，避免闪暂无到站时间');
assert.ok(/function optimisticDirectionSwitch\(lineId, routeDirId\)/.test(html) &&
  /optimisticDirectionSwitch\(lineId, routeDirId\);\n    var switchEpoch = detailMatrixEpoch;\n    \$\("dbuses"\)/.test(html),
  '切换方向应先回显再等网络');
assert.ok(!/正在切换方向/.test(html), '老人详情不应再显示「正在切换方向…」占位');
assert.ok(/_holdElderStatus/.test(html) && /_loadingDirection/.test(html),
  '换向等待新数据时应保留上一条到站文案，不能闪「暂无到站时间」');
assert.ok(/preview: \(opts && opts\.preview\) \|\| null/.test(html) &&
  /openStationView\(fav, cardPreview\(\)\)/.test(html) &&
  /var cardPreview = function \(\) \{/.test(html),
  '从首页/收藏进入详情页应把当前到站状态作为首帧预览传递，避免闪暂无');
assert.ok(/getDetail\(targetLineId\)/.test(html) && /function prefetchDirMatrix\(lineId\)/.test(html) &&
  /cachedDirMatrix\(targetLineId\)/.test(html),
  '换向应复用详情缓存，并优先复用后台预取的方向 matrix');
assert.ok(/view\.buses = \[\];\n    view\.departure = "";\n    view\.preview = opts\.preview \|\| null;/.test(html),
  '进入详情页应清空旧线路车辆并接受首帧预览');
assert.ok(/pv\.toward \|\| "方向信息加载中"/.test(html) && /pv\.statusText && !view\.data/.test(html),
  '老人详情页首帧应先用预览方向与到站状态');
assert.ok(/var hapticLastAt = 0;/.test(html) && /document\.addEventListener\("pointerdown", function \(ev\)/.test(html) &&
  /hapticTick\(\);/.test(html),
  '缺少全局按钮震动反馈');
assert.ok(/\.elder-line-name \{[^}]*white-space: normal[^}]*overflow-wrap: anywhere/.test(html),
  '老人首页长线路名应自动换行而不是省略号');
assert.ok(/\.elder-detail-route \{[^}]*flex-wrap: wrap/.test(html) &&
  /\.elder-detail-toward \{[^}]*flex: 1 1 150px/.test(html) &&
  /\.elder-detail-board \{[^}]*flex-wrap: wrap/.test(html) &&
  /#elderDetailBoard \{[^}]*min-width: 0[^}]*overflow-wrap: anywhere/.test(html),
  '老人详情页应适配长线路名与长站名（flex-wrap + min-width:0）');
assert.ok(/\.elder-meta \{[^}]*white-space: normal[^}]*overflow-wrap: anywhere/.test(html),
  '老人首页元信息应自动换行');
const speakCurrent = (html.match(/function speakCurrentStation\(\) \{[\s\S]*?\n  \}/) || [''])[0];
assert.ok(/if \(elderModeEnabled\(\)\) \{[\s\S]{0,220}?toward \? "，开往" \+ toward/.test(speakCurrent),
  '只有老人模式详情页播报才应带上开往方向');

/* 待选区展开时自动收起悬浮底栏，收起时放回来 */
assert.ok(/var poiBoxOpen = false;/.test(html), '缺待选地展开状态');
assert.ok(/function setPoiBoxOpen\(open\) \{[\s\S]*?tuckTabbar\(poiBoxOpen\)/.test(html),
  'setPoiBoxOpen 没有联动底栏');
assert.ok(/setPoiBoxOpen\(true\)/.test(rpcFn), '候选浮层展开时没有收起底栏');
const hideFn = (html.match(/function hidePoiCandidates\(\) \{[\s\S]*?\n  \}/) || [''])[0];
assert.ok(/setPoiBoxOpen\(false\)/.test(hideFn), '候选浮层收起时没有恢复底栏');

/* 去哪儿页内部滚动也要能收起/露出底栏（#routeScroll 是独立滚动容器） */
assert.ok(/var rscroll = \$\("routeScroll"\)/.test(html), '去哪儿内部滚动没绑底栏收起');
assert.ok(/else if \(dy < -6 && !poiBoxOpen\)/.test(html), '待选地展开时回滚会错误露出底栏');

/* 首页收藏区：不要上车提醒按钮，只有整行「展开/收起」气泡 */
assert.ok(!/favwatchbtn/.test(html), '首页收藏区不应再有「上车提醒」按钮');
/* 展开/收起移到「收藏线路（N）」这一行：整行气泡贯穿整行，右侧显示展开/收起 */
assert.ok(/\.favtitlerow\.favtitle-toggle \{[^}]*width: 100%/.test(html), '收藏标题行展开气泡应贯穿整行');
assert.ok(/lineFavs\.length > showCount[\s\S]{0,200}favtitle-toggle/.test(html), '收藏超过 2 条时标题行应变成展开/收起气泡');
assert.ok(/\.favtitlerow \.favfoldtext/.test(html), '标题行右侧缺少展开/收起文字');

/* 老人模式：收藏只显示 1 张，其余收起；附近站点每条线路只显示第一行，其余收起 */
const elderFavFoldFn = (html.match(/function renderElderFavorites\(\) \{[\s\S]*?\n  \}/) || [''])[0];
assert.ok(/box\.appendChild\(favItems\[0\]\)/.test(elderFavFoldFn) && /elderFold\.fav/.test(elderFavFoldFn),
  '老人模式收藏应只显示第一张卡片，其余折叠');
const elderHomeFoldFn = (html.match(/function renderElderHome\(\) \{[\s\S]*?\n  \}/) || [''])[0];
assert.ok(/elderFold\[foldKey\]/.test(elderHomeFoldFn) && /lineEls\.forEach\(function \(el\) \{ lines\.appendChild\(el\); \}\)/.test(elderHomeFoldFn),
  '老人模式附近站点展开后应显示全部线路，折叠状态跨刷新保留');
assert.ok(/elder-lines-collapsed/.test(elderHomeFoldFn) && /lineNames\.slice\(0, 4\)/.test(elderHomeFoldFn) && /elder-chip/.test(elderHomeFoldFn),
  '老人模式折叠态应同步普通首页，显示最多 4 条线路名胶囊与省略号');
assert.ok(/\.elder-fold \{[^}]*display: inline-flex/.test(html) && /\.elder-lines-collapsed \{/.test(html) && /\.elder-chip \{/.test(html),
  '老人模式展开/收起按钮应在站名行右侧，并配套折叠态线路名胶囊样式');

/* 收藏标题行展开时吸在搜索栏下面；未展开不吸顶。站名行同理（站点卡展开时吸顶） */
assert.ok(/\.favtitlerow\.favtitle-toggle\.fav-open \{[^}]*position: sticky; top: var\(--homeTopH, 0px\)/.test(html),
  '收藏展开时标题行应吸在搜索栏下面');
assert.ok(/\.bus\.stop-tappable:not\(\.collapsed\) \.head \{[^}]*position: sticky; top: var\(--homeTopH, 0px\)/.test(html),
  '站点卡展开时站名行应吸在搜索栏下面');
/* 展开状态必须存模块级，30 秒自动刷新重绘后不能自动收起 */
assert.ok(/var favFoldOpen = false;/.test(html), '收藏展开状态应存在模块级变量里');
const renderFavsFn = (html.match(/function renderFavs\(\) \{[\s\S]*?\n  \}/) || [''])[0];
assert.ok(/var foldOpen = favFoldOpen;/.test(renderFavsFn) && /favFoldOpen = !favFoldOpen/.test(renderFavsFn),
  'renderFavs 必须读写 favFoldOpen 保持展开状态');
/* 收藏卡片改用统一玻璃面板 */
assert.ok(/\.favcard \{[^}]*background: var\(--glass-panel\)/.test(html), '收藏卡应改用统一玻璃面板');
assert.ok(/\.favcard \{[^}]*border-radius: var\(--radius-16\)/.test(html), '收藏卡圆角应适配统一 UI');

console.log('PASS 去哪儿：平级底栏 + 固定视口 + 方案收藏 + 我的位置→地址 + 收藏按钮不盖标题');
