import fs from 'node:fs';
import assert from 'node:assert/strict';

const read = (rel) => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const bridge = read('app/src/com/chengdu/bus/BusBridge.java');
const chelaileJava = read('app/src/com/chengdu/bus/ChelaileClient.java');
const mygolbsJava = read('app/src/com/chengdu/bus/MyGolbsClient.java');
const chelaileJs = read('lib/chelaile.mjs');
const mygolbsJs = read('lib/mygolbs.mjs');
const html = read('app/assets/index.html');

/* 车来了线路详情要暴露“无实时”标志，桥接才能判断是否回退 */
assert.ok(/out\.put\("state", line\.optInt\("state", 0\)\)/.test(chelaileJava),
  'ChelaileClient 没有输出 state');
assert.ok(/out\.put\("sfNotOpen", line\.optBoolean\("sfNotOpen", false\)\)/.test(chelaileJava),
  'ChelaileClient 没有输出 sfNotOpen');
assert.ok(/state: line\.state \?\? 0/.test(chelaileJs) && /sfNotOpen: Boolean\(line\.sfNotOpen\)/.test(chelaileJs),
  'Node 车来了客户端没有输出 state/sfNotOpen');

/* 掌上公交客户端：指定城市名、目录缓存、全量候选、实时探测 */
assert.ok(/public MyGolbsClient\(String cityId, String cityName\)/.test(mygolbsJava),
  'MyGolbsClient 缺少指定城市名构造');
assert.ok(/constructor\(cityId, cityName\)/.test(mygolbsJs),
  'Node MyGolbsClient 缺少指定城市名构造');
assert.ok(/private JSONArray directory\(\)/.test(mygolbsJava)
  && /private volatile JSONArray dirCache/.test(mygolbsJava),
  'Java 掌上公交缺少线路目录缓存');
assert.ok(/public JSONArray searchLines\(String keyword, int limit\)/.test(mygolbsJava),
  'Java 掌上公交缺少可指定上限的 searchLines');
assert.ok(/public boolean hasRealtime\(String lineId, JSONObject detail\)/.test(mygolbsJava),
  'Java 掌上公交缺少 hasRealtime');
assert.ok(/async directory\(\)/.test(mygolbsJs) && /async searchLines\(keyword, limit = 30\)/.test(mygolbsJs),
  'Node 掌上公交缺少目录缓存/上限参数');
assert.ok(/async hasRealtime\(lineId, detail\)/.test(mygolbsJs),
  'Node 掌上公交缺少 hasRealtime');
assert.ok(/data\.optInt\("hasReal", 0\) == 1/.test(mygolbsJava),
  'hasRealtime 没有检查 hasReal');

/* 通用回退城市表：不只是武汉，所有共享城市都要覆盖 */
for (const [cid, city] of [
  ['000', '武汉市'], ['130', '内江市'], ['067', '包头市'], ['133', '绵阳市'],
  ['193', '宜宾市'], ['191', '乐山市'], ['242', '珠海市'], ['049', '呼和浩特市'],
  ['006', '天津市'], ['007', '成都市'], ['344', '泸州市'], ['371', '自贡市'],
  ['320', '达州市'], ['194', '雅安市'], ['282', '巴中市'], ['263', '资阳市'],
]) {
  assert.ok(bridge.includes('{"' + cid + '", "' + city + '"}'),
    'MG_FALLBACK_CITIES 缺少 ' + cid + '→' + city);
}
assert.ok(!/wuhanMg|isWuhan/.test(bridge), 'BusBridge 还残留武汉专用代码');

/* 通用线路匹配 */
assert.ok(/private static String fallbackCityFor\(/.test(bridge), '缺少 fallbackCityFor');
assert.ok(/private MgMatch findFallbackMgLine\(/.test(bridge), '缺少 findFallbackMgLine');
assert.ok(/private MgMatch fallbackMatchFor\(/.test(bridge), '缺少 fallbackMatchFor');
assert.ok(/private JSONObject fallbackDetailOrOriginal\(/.test(bridge), '缺少 fallbackDetailOrOriginal');
assert.ok(/private static int lcsLength\(/.test(bridge), '缺少站序 LCS');
assert.ok(/private static String fallbackBaseKey\(/.test(bridge)
  && /private static String fallbackStrictKey\(/.test(bridge)
  && /private static String fallbackSuffix\(/.test(bridge)
  && /private static String fallbackSearchKey\(/.test(bridge),
  '缺少线路名标准化');
assert.ok(/Normalizer\.normalize\(name, Normalizer\.Form\.NFKC\)/.test(bridge),
  '线路名没有做全角转半角');
assert.ok(/mg\.searchLines\(keyword, 5000\)/.test(bridge),
  '回退映射没有取全量候选（大目录会被截断）');
assert.ok(/mg\.hasRealtime\(cand\.lineId, cand\.detail\)/.test(bridge),
  '回退前没有确认掌上公交有实时数据');
assert.ok(/private MgMatch findTimetableMgLine\(/.test(bridge), '缺少时刻表专用回退匹配');
assert.ok(/case "timetable": \{[\s\S]{0,1800}?MgMatch match = findTimetableMgLine\(args, lineId\);/.test(bridge),
  '车来了没有发车预测时没有用掌上公交补时刻表（且不要求实时数据）');
assert.ok(/private static boolean timetableDirMatches\(/.test(bridge) && /dirBonus = dirOk \? 10000 : 0/.test(bridge),
  '时刻表回退必须按首末站校验方向，避免匹配到反方向班次');
assert.ok(/if \(timeCount >= 5\) return tt;/.test(bridge),
  '车来了只有 1~2 个零散历史班次时也要用掌上公交完整时刻表替换');
assert.ok(/车来了时刻表查询失败，尝试掌上公交/.test(bridge),
  '车来了查不到该线路（C7）时不能直接抛异常，要继续走掌上公交');


assert.ok(/suffix\.equals\(candSuffix\)/.test(bridge), '没有拦截同名不同括号分支');
assert.ok(/optInt\("state", 0\) < 0/.test(bridge) && /optBoolean\("sfNotOpen", false\)/.test(bridge),
  '车来了无实时判断没有使用 state/sfNotOpen');
assert.ok(/md\.put\("lineId", lineId\)/.test(bridge), '回退详情没有保留车来了 lineId');
assert.ok(/line\.put\("lineId", lineId\)/.test(bridge), '回退 matrix 没有保留车来了 lineId');
assert.ok(/out\.put\("source", "mygolbs"\)/.test(bridge), '回退 matrix 没有标记数据源');

/* 详情/站点状态/到站/矩阵四处都要走通用回退 */
const detailAt = bridge.indexOf('case "detail":');
const arrivalsAt = bridge.indexOf('case "arrivals":');
const matrixAt = bridge.indexOf('case "matrix":');
const statusAt = bridge.indexOf('case "stationStatus":');
for (const [name, at, max, pattern] of [
  ['detail', detailAt, 650, /fallbackDetailOrOriginal\(cd, lineId, args\)/],
  ['arrivals', arrivalsAt, 1300, /fallbackMatchFor\(args, lineId, null\)/],
  ['matrix', matrixAt, 1400, /fallbackMatchFor\(args, lineId, null\)/],
  ['stationStatus', statusAt, 1100, /fallbackMatchFor\(args, lineId, null\)/],
]) {
  assert.ok(at >= 0, 'BusBridge 缺少 ' + name);
  const block = bridge.slice(at, at + max);
  assert.ok(pattern.test(block), name + ' 没有接入掌上公交回退');
}

/* 详情页初始选站：回退后站序可能不同，要先按站名/站号找，再退回站序 */
const lm = (html.match(/async function loadMatrix\(options\)[\s\S]{0,3800}/) || [''])[0];
const lmPick = lm.slice(lm.indexOf('var curStation = null'));
assert.ok(/if \(!curStation && \(view\.stationId \|\| view\.stationName\)\)/.test(lmPick),
  'loadMatrix 初始选站没有优先按站名/站号匹配');
assert.ok(lmPick.indexOf('view.stationId || view.stationName') < lmPick.indexOf('view.fromOrder'),
  '按站名匹配必须排在按站序兜底之前');
assert.ok(/view\.fromOrder = curStation\.order;/.test(lmPick), '选中站后没有同步 view.fromOrder');

console.log('PASS 掌上公交通用补充：多城市无实时线路回退详情/到站/矩阵/站点状态，匹配与选站齐全');
