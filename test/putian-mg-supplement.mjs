import fs from 'node:fs';
import assert from 'node:assert/strict';

/* 莆田/仙游 6 开头线路缺失（2026-12-31）：
   车来了莆田节点只收 6/61/湄洲6路，掌上公交「莆田市」目录里却有 601/602/603/…
   以及仙游 6 字头线路。修法是通用双源补充：车来了主源城市的线路搜索合并
   掌上公交同城目录里「车来了漏掉」的前缀线路，并让这些补充线路走完整链路。 */

const bridge = fs.readFileSync(new URL('../app/src/com/chengdu/bus/BusBridge.java', import.meta.url), 'utf8');
const mg = fs.readFileSync(new URL('../app/src/com/chengdu/bus/MyGolbsClient.java', import.meta.url), 'utf8');
const watch = fs.readFileSync(new URL('../app/src/com/chengdu/bus/WatchService.java', import.meta.url), 'utf8');
const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');

/* 掌上公交目录：前缀查询只拿 6/601 这类同字头线路，不再全量扫目录截断 */
assert.ok(/public JSONArray searchLinesStarting\(String prefix, int limit\)/.test(mg),
  '缺少掌上公交前缀线路查询');
assert.ok(/public JSONArray stationLineNames\(String stationName\)/.test(mg),
  '缺少按站名取掌上公交线路名（首页附近站补线路）');
assert.ok(/private static String lineKey\(String name\)/.test(mg), '缺少线路名归一化');
assert.ok(/synchronized \(this\) \{[\s\S]{0,600}?dirCache = lines;/.test(mg), '目录缓存需要同步，避免并发重复拉取');

/* mg2|城市全名|线路|方向 合成 lineId：解析与透传 */
assert.ok(/public static final String SUPPLEMENT_PREFIX = "mg2\|";/.test(mg), '缺少补充线路前缀');
assert.ok(/public static boolean isSupplementLine\(String lineId\)/.test(mg), '缺少补充线路识别');
assert.ok(/public static String supplementCity\(String lineId\)/.test(mg), '缺少补充线路城市解析');
assert.ok(/public static String supplementRaw\(String lineId\)/.test(mg), '缺少补充线路原始 ID 解析');
assert.ok(/public static String supplementLineId\(String cityFullName, String raw\)/.test(mg), '缺少合成 lineId 构造');
assert.ok(/lineDetail\(String lineId\)[\s\S]{0,160}?String originalLineId = lineId;\s*\n\s*lineId = rawLineId\(lineId\);/.test(mg),
  'lineDetail 没有剥掉补充前缀并保留原始 lineId');
assert.ok(/stationMatrix\(String lineId, int fromOrder, int window\)[\s\S]{0,180}?lineId = rawLineId\(lineId\);/.test(mg),
  'stationMatrix 没有剥掉补充前缀');
assert.ok(/arrivals\(String lineId, JSONObject station\)[\s\S]{0,120}?lineId = rawLineId\(lineId\);/.test(mg),
  'arrivals 没有剥掉补充前缀');

/* 车来了城市：线路搜索合并 + 附近站点补线路名 */
assert.ok(/private JSONArray mergeSupplementLines\(JSONObject args, JSONArray base\)/.test(bridge),
  '缺少车来了线路搜索补充合并');
assert.ok(/private void mergeNearbySupplement\(JSONObject args, JSONObject data\)/.test(bridge),
  '缺少附近站点补线路名');
assert.ok(/private MyGolbsClient supplementClientFor\(String cityFull\)/.test(bridge), '缺少补充客户端缓存');
assert.ok(/sup\.searchLinesStarting\(key, 600\)/.test(bridge), '合并时没有按前缀查掌上公交');
assert.ok(/case "lines": \{[\s\S]{0,500}?mergeSupplementLines\(args, baseLines\)/.test(bridge),
  'lines 分支没有调用补充合并');
assert.ok(/case "nearby":[\s\S]{0,900}?mergeNearbySupplement\(args, nb\)/.test(bridge),
  'nearby 分支没有补掌上公交线路名');

/* 补充线路的详情/到站/站点状态/时刻表/矩阵在 dispatch 入口统一分流到掌上公交 */
assert.ok(/if \(MyGolbsClient\.isSupplementLine\(supLine\)[\s\S]{0,420}?supplementDispatch\(method, args, supLine\)/.test(bridge),
  'dispatch 入口没有按 mg2 前缀统一分流');
assert.ok(/private Object supplementDispatch\(String method, JSONObject args, String lineId\)/.test(bridge),
  '缺少补充线路统一分派方法');
for (const m of ['detail', 'arrivals', 'stationStatus', 'timetable', 'matrix']) {
  assert.ok(new RegExp('"' + m + '"\\.equals\\(method\\)').test(bridge), 'supplementDispatch 缺 ' + m + ' 分支');
}
assert.ok(/JSONObject tt = sup\.timetable\(lineId\);\s*\n\s*tt\.put\("lineId", lineId\);/.test(bridge),
  '补充线路时刻表返回需要保留合成 lineId');
assert.ok(/JSONObject out = sup\.stationMatrix\(lineId,[\s\S]{0,200}?line\.put\("lineId", lineId\)/.test(bridge),
  '补充线路矩阵返回需要保留合成 lineId');

/* 后台上车提醒也必须识别补充线路 */
assert.ok(/MyGolbsClient\.isSupplementLine\(wantLineId\)/.test(watch), 'WatchService 未识别补充线路');
assert.ok(/private MyGolbsClient mgSupplementFor\(String lineId\)/.test(watch), 'WatchService 缺少补充客户端');

/* 前端搜索缓存换版本，避免旧缓存挡住新补的线路 */
assert.ok(/"cdbus\.lines6\." \+ cityId\(\) \+ "\.v2\."/.test(html), '线路搜索缓存未换 v2 key');

console.log('PASS 莆田/仙游线路补充：车来了城市合并掌上公交前缀线路，详情/到站/矩阵/时刻表/后台提醒全链路支持');
