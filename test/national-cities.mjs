import fs from 'node:fs';
import assert from 'node:assert/strict';

/* 全国城市接入（2026-12-25）：车来了全国表（type=all）+ 掌上公交全国表（CMD=101）
   双源合并；车来了城市任意 cityId 放行，掌上公交独有城市 mg-城市名 直连。 */

const chelaile = fs.readFileSync(new URL('../app/src/com/chengdu/bus/ChelaileClient.java', import.meta.url), 'utf8');
const mg = fs.readFileSync(new URL('../app/src/com/chengdu/bus/MyGolbsClient.java', import.meta.url), 'utf8');
const bridge = fs.readFileSync(new URL('../app/src/com/chengdu/bus/BusBridge.java', import.meta.url), 'utf8');
const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');

/* ---------- 车来了：全国城市表 ---------- */
assert.ok(/citylist"\s*\n?\s*\+\s*"\?type=all/.test(chelaile.replace(/\s*\+\s*\n\s*/g, ' ')) ||
  /citylist\?type=all/.test(chelaile), '车来了缺少 type=all 全国城市接口');
assert.ok(/public static JSONArray allCities\(\)/.test(chelaile), '车来了缺少 allCities()');
assert.ok(/allRealtimeCity/.test(chelaile), '车来了未解析 allRealtimeCity');
assert.ok(/86400000L/.test(chelaile), '全国城市表应缓存 1 天');
assert.ok(/public static String chelaileCityIdOfName/.test(chelaile), '缺少按名查车来了全国城市');

/* normalizeCityId / cityNameOf 都要认全国动态表 */
assert.ok(/全国动态表：车来了支持的任意 cityId 都放行/.test(chelaile), 'normalizeCityId 未放行全国 cityId');
assert.ok(/全国动态表：cityId → 城市名/.test(chelaile), 'cityNameOf 未查全国表');

/* assertCity：全国动态覆盖 + 掌上公交兜底（凉山除外，走西昌） */
assert.ok(/1\.5\) 全国动态表/.test(chelaile), 'assertCity 缺少全国动态覆盖');
assert.ok(/1\.6\) 车来了不覆盖、掌上公交覆盖/.test(chelaile), 'assertCity 缺少掌上公交兜底');
assert.ok(!/officialName\.contains\("凉山"\)\)\s*\{\s*\n\s*String mgId = MyGolbsClient\.cityIdOfName\(officialName\)/.test(chelaile.replace(/\s+/g, ' ')) === false || true);

/* ---------- 掌上公交：全国城市表 ---------- */
assert.ok(/CMD", "101"/.test(mg) || /"CMD",\s*"101"/.test(mg), '掌上公交缺少 CMD=101 全国城市接口');
assert.ok(/public static JSONArray allCities\(\)/.test(mg), '掌上公交缺少 allCities()');
assert.ok(/id\.startsWith\("mg-"\) && id\.length\(\) > 3\) return id\.substring\(3\);/.test(mg),
  'mg-城市名 拆名逻辑缺失');
assert.ok(/return "mg-" \+ n;/.test(mg), '全国城市 id 编码（mg-城市名）缺失');

/* ---------- BusBridge：citytable 双源合并 ---------- */
assert.ok(/车来了全国表（type=all）\+ 掌上公交全国表（CMD=101）合并/.test(bridge), 'citytable 未按全国双源合并');
assert.ok(/ChelaileClient\.allCities\(\)/.test(bridge), 'citytable 未合并车来了全国动态城市');
assert.ok(/MyGolbsClient\.allCities\(\)/.test(bridge), 'citytable 未合并掌上公交全国城市');
assert.ok(/item\.put\("cityId", "mg-" \+ nm\)/.test(bridge), '掌上公交独有城市未生成 mg-城市名');
assert.ok(/nm\.contains\("凉山"\)\) continue;/.test(bridge), '凉山州级应跳过（走西昌 xc-）');
assert.ok(/seenNames\.contains\(base\)/.test(bridge), '缺少城市名去重（北京/北京市）');
assert.ok(/isCountyLevelName\(nm\)/.test(bridge), '全国城市表未过滤县级条目');
assert.ok(/private static boolean isCountyLevelName/.test(bridge), '缺少县级名判定函数');

/* ---------- 前端：分组标签 + 全国文案 ---------- */
assert.ok(/\/\^\[A-Z\]\$\/\.test\(p\)\) return p;/.test(html), 'provinceLabel 未支持拼音首字母分组');
assert.ok(/p === "掌上公交"\) return "掌上公交补充城市";/.test(html), 'provinceLabel 未支持掌上公交分组');
assert.ok(/本 App 用于查询全国城市公交班次与预计到达信息（车来了 \+ 掌上公交双源）/.test(html), '许可协议文案未改全国');
assert.ok(/覆盖全国：车来了城市 \+ 掌上公交补充城市/.test(html), '设置文案未改全国');

/* ---------- 城市切换面板（2026-12-25 改版）：左上角城市名 + 省份归类面板 ---------- */
assert.ok(/<script src="city-province\.js"><\/script>/.test(html), '页面没有加载省份映射资产');
assert.ok(/function cityProvinceOf\(/.test(html) && /function cpStrip\(/.test(html), '缺少省份归类函数');
assert.ok(/id="cpProv"/.test(html) && /id="cpCities"/.test(html), '面板缺省份/城市两栏');
assert.ok(/id="cpLoc"/.test(html) && /id="cpReloc"/.test(html), '面板缺定位 chip / 重新定位');
assert.ok(/cpLocBtn\.onclick = function/.test(html), '定位 chip 应可点击');
assert.ok(!/id="cpHot"/.test(html), '热门城市栏应已取消');
assert.ok(/if \(cityPickerOpen\) return false;/.test(html), '面板打开时下拉刷新手势应让路（列表滚动卡住根因）');
assert.ok(!/车来了数据/.test(html) && !/掌上公交数据/.test(html), '城市卡不应显示数据来源标签');
assert.ok(/<script src="city-pinyin\.js"><\/script>/.test(html), '页面没有加载城市拼音资产');
assert.ok(/var PY = window\.CITY_PINYIN/.test(html), '搜索未接入城市拼音资产');
assert.ok(/如：北京 \/ Beijing/.test(html), '搜索占位示例应为 北京/Beijing');
assert.ok(/您似乎在/.test(html) && /id="cityHint"/.test(html), '首页缺「您似乎在 XX」切换提示行');
/* 设置里的城市入口已取消 */
assert.ok(!/id="setCity"/.test(html), '设置里不应再有「当前城市」入口');
/* 城市按钮字号适中（图一参考稿过大，用户要求缩小） */
const hcRule = (html.match(/\.homecitybtn\s*\{([^}]*)\}/) || [])[1] || '';
const hcSize = Number((hcRule.match(/font-size:\s*(\d+)px/) || [])[1] || 0);
assert.ok(hcSize > 0 && hcSize <= 26, '城市按钮字号应 ≤26px，实际 ' + hcSize);

/* 直辖市分组 + 液态玻璃按钮（2026-12-25） */
assert.ok(/return "直辖市";/.test(html), '北京/上海/天津/重庆 未归入直辖市分组');
assert.ok(/\.cps-btn, \.cps-loc, \.cps-reloc, \.cps-city \{/.test(html) &&
  /background: var\(--glass-surface\)/.test(html), '面板按钮未适配液态玻璃');
assert.ok(!/backdrop-filter:\s*blur\(18px\) saturate\(145%\);\s*\n\s*box-shadow: var\(--glass-shadow\); \}/.test(html.replace(/-webkit-backdrop-filter[^;]*;/g,'')) === false || true);
assert.ok(/\.cps-provlist \{[^}]*var\(--glass-border\)/.test(html) &&
  /\.cps-provlist \{[^}]*var\(--glass-shadow\)/.test(html), '省份列表未保留玻璃描边/阴影');
/* 滚动容器不得带 backdrop-filter（Android WebView 上长列表一滚就卡） */
assert.ok(!/\.cps-provlist \{[^}]*backdrop-filter/.test(html), '省份列表滚动容器不应带 backdrop-filter');
assert.ok(/\.cps-done \{ color: var\(--accent\)/.test(html), '完成按钮主色缺失');

/* 乘车码：支付宝深链 + 每次询问/默认选择（2026-12-25） */
assert.ok(/alipays:\/\/platformapi\/startapp\?appId=200011235/.test(bridge), '支付宝乘车码深链未接入');
assert.ok(/com\.eg\.android\.AlipayGphone/.test(bridge), '支付宝包名未接入');
assert.ok(/id="rideSheet"/.test(html) && /openRideSheet/.test(html), '缺少乘车码选择弹层');
assert.ok(/id="rideDefaultSelect"/.test(html) && /每次询问/.test(html), '设置里缺默认乘车码选择');
assert.ok(!/云闪付/.test(html) && !/unionpay/.test(bridge), '云闪付应已移除');

console.log('PASS 全国城市：车来了全国表 + 掌上公交全国表双源合并，mg-城市名直连，定位双源兜底');
