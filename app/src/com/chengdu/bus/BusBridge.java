package com.chengdu.bus;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationManager;
import android.util.Log;
import android.webkit.JavascriptInterface;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicLong;

/**
 * 给 WebView 里的 JS 用的桥：查询走后台线程，JS 轮询 poll 取结果，避免卡住界面。
 */
public final class BusBridge {

    private static final String TAG = "CdBusBridge";

    private final MainActivity activity;
    private final Speech speech;
    /**
     * 客户端按城市缓存：同一城市复用实例（省掉重复的 DNS/TLS 握手），
     * 换城市时从 map 里取，没有就新建一个。
     */
    private final ConcurrentHashMap<String, ChelaileClient> clients = new ConcurrentHashMap<>();
    /** 掌上公交客户端缓存（车来了没覆盖的城市）。 */
    private final ConcurrentHashMap<String, MyGolbsClient> mgClients = new ConcurrentHashMap<>();
    /** 西昌客户端缓存（只有换乘规划，没有实时到站）。 */
    private final ConcurrentHashMap<String, XichangClient> xcClients = new ConcurrentHashMap<>();
    /**
     * 车来了主源城市 → 掌上公交 CITYNAME。
     * 车来了部分线路会明确标记「没有实时」（state<0 / sfNotOpen），例如武汉蔡甸
     * C1–C7/C11/C12、内江 46路、包头 3路等；掌上公交有同一条线的实时数据时自动补齐。
     * 城市选择仍保持车来了节点（lineId 不变），只在无实时线路上回退。
     */
    private static final String[][] MG_FALLBACK_CITIES = {
            {"007", "成都市"}, {"271", "成都市"}, {"516", "成都市"}, {"11054", "成都市"},
            {"11057", "成都市"}, {"11043", "成都市"}, {"11051", "成都市"},
            {"371", "自贡市"}, {"272", "自贡市"},
            {"344", "泸州市"},
            {"133", "绵阳市"}, {"136", "绵阳市"},
            {"609", "遂宁市"},
            {"130", "内江市"}, {"523", "内江市"},
            {"191", "乐山市"},
            {"193", "宜宾市"},
            {"320", "达州市"},
            {"194", "雅安市"}, {"547", "雅安市"},
            {"282", "巴中市"},
            {"263", "资阳市"},
            {"242", "珠海市"},
            {"000", "武汉市"},
            {"049", "呼和浩特市"},
            {"067", "包头市"},
            {"006", "天津市"},
            {"005", "合肥市"},
            {"135", "德阳市"},
            {"11004", "眉山市"},
            {"399", "广安市"},
            {"291", "甘孜藏族自治州"}, {"369", "甘孜藏族自治州"}
    };
    /** 首页附近站补线路名用的并发池：10 个站点的 CMD=105 并行查，最多等 5 秒。 */
    private final ExecutorService supplementNearbyPool = Executors.newFixedThreadPool(4);
    /** 回退用的掌上公交客户端（按车来了 cityId 缓存）。 */
    private final ConcurrentHashMap<String, MyGolbsClient> fallbackClients = new ConcurrentHashMap<>();
    /** cityId|lineId → 掌上公交 lineId（只记录已确认有实时数据的映射）。 */
    private final ConcurrentHashMap<String, String> fallbackLines = new ConcurrentHashMap<>();
    /** cityId|lineId → 车来了线路名（回退后保持原显示名）。 */
    private final ConcurrentHashMap<String, String> fallbackLineNames = new ConcurrentHashMap<>();
    /** cityId|lineId → 车来了是否明确无实时（state<0 / sfNotOpen）。 */
    private final ConcurrentHashMap<String, Boolean> fallbackNoReal = new ConcurrentHashMap<>();
    /** cityId|lineId → 上次匹配失败时间（避免每次刷新都重复扫掌上公交）。 */
    private final ConcurrentHashMap<String, Long> fallbackMissAt = new ConcurrentHashMap<>();

    private static final class MgMatch {
        final String lineId;
        final JSONObject detail;
        MgMatch(String lineId, JSONObject detail) {
            this.lineId = lineId;
            this.detail = detail;
        }
    }

    private static final class MgCandidate {
        final String lineId;
        final JSONObject detail;
        final int score;
        MgCandidate(String lineId, JSONObject detail, int score) {
            this.lineId = lineId;
            this.detail = detail;
            this.score = score;
        }
    }

    /** 从参数里解析出 cityId（mygolbs 城市返回 mg- 前缀，其余是车来了数字 id）。 */
    private String cityIdOf(JSONObject args) {
        String id = args.optString("cityId", "");
        if (id != null && !id.isEmpty()) return id;
        String name = args.optString("city", "");
        if (name != null && !name.isEmpty()) {
            if (name.contains("西昌") || name.contains("凉山")) return XichangClient.CITY_ID;
            String mg = MyGolbsClient.cityIdOfName(name);
            if (!mg.isEmpty()) return mg;
            String cl = ChelaileClient.cityIdOf(name);
            if (!cl.isEmpty()) return cl;
        }
        return ChelaileClient.CITY_ID;
    }

    private ChelaileClient clientFor(JSONObject args) {
        String want = cityIdOf(args);
        ChelaileClient cached = clients.get(want);
        if (cached == null) {
            cached = new ChelaileClient().setCity(want);
            ChelaileClient prev = clients.putIfAbsent(want, cached);
            if (prev != null) cached = prev;
        }
        return cached;
    }

    /** 掌上公交客户端（仅 mg- 城市调用）。 */
    private MyGolbsClient mgClientFor(JSONObject args) {
        String want = cityIdOf(args);
        MyGolbsClient cached = mgClients.get(want);
        if (cached == null) {
            cached = new MyGolbsClient(want);
            MyGolbsClient prev = mgClients.putIfAbsent(want, cached);
            if (prev != null) cached = prev;
        }
        return cached;
    }
    /** 西昌客户端（仅 xc- 城市调用）。 */
    private XichangClient xcClientFor(JSONObject args) {
        String want = cityIdOf(args);
        XichangClient cached = xcClients.get(want);
        if (cached == null) {
            cached = new XichangClient(want);
            XichangClient prev = xcClients.putIfAbsent(want, cached);
            if (prev != null) cached = prev;
        }
        return cached;
    }

    private static String fallbackKey(String cityId, String lineId) {
        return cityId + "|" + lineId;
    }

    /** 行政名是不是县级/区级/乡镇级（面板只要市级：地级市、自治州、盟、地区、县级市）。
     *  掌上公交 CMD=101 原样返回一堆县/区/旗/机场/开发区，这里统一拦掉。 */
    private static boolean isCountyLevelName(String nm) {
        if (nm == null) return false;
        /* 「XX地区」是地级行政区（和田地区 / 喀什地区 / 塔城地区），不是市辖区，
           不能按「区」当县级过滤掉（车来了 / 掌上公交里都有这些城市）。 */
        if (nm.endsWith("地区")) return false;
        /* 车来了的城市名不带「市」：新乡、萍乡（以乡结尾）和景德镇（以镇结尾）
           都是地级市，按县级后缀过滤会把它们整座城丢掉 —— 车来了明明有数据，
           结果只剩掌上公交的 mg-新乡市（用户要求重查的就是这类误判）。 */
        if (nm.equals("新乡") || nm.equals("新乡市")
                || nm.equals("萍乡") || nm.equals("萍乡市")
                || nm.equals("景德镇") || nm.equals("景德镇市")) return false;
        return nm.matches(".*(县|区|旗|镇|乡|矿区|开发区|新区|园区|机场|港区|管理区)$");
    }

    private static String fallbackCityFor(String cityId) {
        if (cityId == null) return "";
        for (String[] c : MG_FALLBACK_CITIES) {
            if (c[0].equals(cityId)) return c[1];
        }
        return "";
    }

    private MyGolbsClient fallbackClientFor(JSONObject args) {
        String cityId = cityIdOf(args);
        String cityName = fallbackCityFor(cityId);
        if (cityName.isEmpty()) return null;
        MyGolbsClient cached = fallbackClients.get(cityId);
        if (cached == null) {
            cached = new MyGolbsClient(cityId, cityName);
            MyGolbsClient prev = fallbackClients.putIfAbsent(cityId, cached);
            if (prev != null) cached = prev;
        }
        return cached;
    }

    /** 车来了城市 → 掌上公交城市全名（含缓存，空串表示掌上公交也没有这座城市）。 */
    private final ConcurrentHashMap<String, String> mgFullCityNames = new ConcurrentHashMap<>();

    private String mgFullCityName(String city) {
        String key = city == null ? "" : city.trim();
        if (key.isEmpty()) return "";
        String hit = mgFullCityNames.get(key);
        if (hit != null) return hit;
        String full = MyGolbsClient.resolveFullCityName(key);
        if (full != null && !full.isEmpty()) mgFullCityNames.put(key, full);
        return full == null ? "" : full;
    }

    /** 车来了主源城市的掌上公交客户端（用于补该城市缺失的线路）；没有返回 null。 */
    private MyGolbsClient supplementClientFor(String cityFull) {
        if (cityFull == null || cityFull.isEmpty()) return null;
        String key = "mg2-" + cityFull;
        MyGolbsClient cached = mgClients.get(key);
        if (cached == null) {
            cached = new MyGolbsClient(key, cityFull);
            MyGolbsClient prev = mgClients.putIfAbsent(key, cached);
            if (prev != null) cached = prev;
        }
        return cached;
    }

    /** 标准化线路名用于前缀门槛校验：NFKC + 大写 + 去空白 + 去末尾「路」。 */
    private static String normSupplementName(String name) {
        String x = Normalizer.normalize(name == null ? "" : name, Normalizer.Form.NFKC)
                .toUpperCase(Locale.ROOT).replaceAll("\\s+", "");
        if (x.endsWith("路")) x = x.substring(0, x.length() - 1);
        return x;
    }

    /**
     * 车来了线路搜索补充：把掌上公交同城目录里「车来了漏掉」的线路并进结果。
     * 只收「线路号以关键词开头」的线路（用户搜 6 就是 6 开头公交），
     * 同名同方向的以车来了为准；补充线路 lineId 用 mg2|城市全名|线路|方向，
     * 详情/到站/矩阵/时刻表都会按这个前缀分流到掌上公交。
     */
    private JSONArray mergeSupplementLines(JSONObject args, JSONArray base) throws Exception {
        if (base == null) base = new JSONArray();
        String cityFull = mgFullCityName(args.optString("city", ""));
        if (cityFull.isEmpty()) return base;
        String key = args.optString("key", "").trim();
        if (key.isEmpty()) return base;
        String normKey = normSupplementName(key);
        if (normKey.isEmpty()) return base;
        MyGolbsClient sup = supplementClientFor(cityFull);
        if (sup == null) return base;
        JSONArray extra;
        try { extra = sup.searchLinesStarting(key, 600); }
        catch (Exception e) { Log.w(TAG, "掌上公交补充线路目录失败：" + e.getMessage()); return base; }
        if (extra == null || extra.length() == 0) return base;
        java.util.HashSet<String> seen = new java.util.HashSet<>();
        for (int i = 0; i < base.length(); i++) {
            JSONObject b = base.optJSONObject(i);
            if (b == null) continue;
            seen.add(normSupplementName(b.optString("name", "")) + "|" + b.optInt("direction", 0));
        }
        JSONArray out = new JSONArray();
        for (int i = 0; i < base.length(); i++) out.put(base.opt(i));
        for (int i = 0; i < extra.length(); i++) {
            JSONObject it = extra.optJSONObject(i);
            if (it == null) continue;
            String nm = it.optString("name", "");
            if (nm.isEmpty()) continue;
            if (!normSupplementName(nm).startsWith(normKey)) continue;
            String bkey = normSupplementName(nm) + "|" + it.optInt("direction", 0);
            if (seen.contains(bkey)) continue;
            seen.add(bkey);
            JSONObject item = new JSONObject();
            item.put("lineId", MyGolbsClient.supplementLineId(cityFull, it.optString("lineId", "")));
            item.put("name", nm);
            item.put("direction", it.optInt("direction", 0));
            item.put("startSn", it.optString("startSn", ""));
            item.put("endSn", it.optString("endSn", ""));
            item.put("firstTime", it.optString("firstTime", ""));
            item.put("lastTime", it.optString("lastTime", ""));
            item.put("source", "mygolbs");
            out.put(item);
        }
        return out;
    }

    /**
     * 车来了主源城市的首页附近站：把掌上公交同站名查到的线路名补进该站点卡片。
     * 只补线路名（不补到站），到站由页面按线路反查；站名线路名缓存 12 小时，
     * 30 秒刷新不会重复打请求。
     */
    private void mergeNearbySupplement(JSONObject args, JSONObject data) {
        if (data == null) return;
        JSONArray stops = data.optJSONArray("stops");
        if (stops == null || stops.length() == 0) return;
        String cityFull = mgFullCityName(args.optString("city", ""));
        if (cityFull.isEmpty()) return;
        MyGolbsClient sup = supplementClientFor(cityFull);
        if (sup == null) return;
        int max = Math.min(stops.length(), 8);
        final MyGolbsClient fsup = sup;
        /* 同名站可能在全城多处：先用 CMD=106 按坐标拿掌上公交附近站和距离，
           同名且距离相近（±250m）才认作同一站，避免把远处同名站的线路挂过来。 */
        java.util.HashMap<String, Integer> mgNear = new java.util.HashMap<>();
        try {
            double lat = args.optDouble("lat", 0), lng = args.optDouble("lng", 0);
            JSONArray near = sup.nearbyStations(lat, lng, 24);
            if (near != null) {
                for (int k = 0; k < near.length(); k++) {
                    JSONObject n = near.optJSONObject(k);
                    if (n == null) continue;
                    String nn = n.optString("name", "").trim();
                    if (!nn.isEmpty()) mgNear.put(nn, n.optInt("distanceMeters", -1));
                }
            }
        } catch (Exception e) {
            Log.w(TAG, "掌上公交附近站列表失败，跳过补充：" + e.getMessage());
            return;
        }
        if (mgNear.isEmpty()) return;
        List<java.util.concurrent.Future<JSONArray>> futures = new ArrayList<>();
        for (int i = 0; i < max; i++) {
            JSONObject stop = stops.optJSONObject(i);
            final String name = stop == null ? "" : stop.optString("name", "").trim();
            if (name.isEmpty() || !mgNear.containsKey(name)) { futures.add(null); continue; }
            int mgDis = mgNear.get(name);
            int baseDis = stop == null ? -1 : stop.optInt("distanceMeters", -1);
            /* 实测仙游宾馆：车来了 634m、掌上公交 85m（两边采样点不同），
               250m 会误拒；700m 既能放过同一站的口径差，又能挡住跨城同名站。 */
            if (mgDis >= 0 && baseDis >= 0 && Math.abs(mgDis - baseDis) > 700) {
                futures.add(null); continue;
            }
            futures.add(supplementNearbyPool.submit(new java.util.concurrent.Callable<JSONArray>() {
                @Override public JSONArray call() {
                    try { return fsup.stationLineNames(name); } catch (Exception e) { return null; }
                }
            }));
        }
        long deadline = System.currentTimeMillis() + 4000L;
        for (int i = 0; i < max; i++) {
            JSONObject stop = stops.optJSONObject(i);
            if (stop == null || futures.get(i) == null) continue;
            String name = stop.optString("name", "").trim();
            if (name.isEmpty()) continue;
            JSONArray mgNames;
            try {
                long remain = deadline - System.currentTimeMillis();
                if (remain <= 0) break;
                mgNames = futures.get(i).get(remain, java.util.concurrent.TimeUnit.MILLISECONDS);
            } catch (Exception e) { continue; }
            if (mgNames == null || mgNames.length() == 0) continue;
            java.util.LinkedHashSet<String> names = new java.util.LinkedHashSet<>();
            java.util.HashSet<String> baseKeys = new java.util.HashSet<>();
            JSONArray current = stop.optJSONArray("lineNameList");
            if (current != null) {
                for (int k = 0; k < current.length(); k++) {
                    String n = current.optString(k, "");
                    if (n.isEmpty()) continue;
                    names.add(n);
                    baseKeys.add(fallbackBaseKey(n));
                }
            } else {
                String joined = stop.optString("lineNames", "");
                if (!joined.isEmpty()) {
                    for (String n : joined.split("、")) {
                        String t = n.trim();
                        if (t.isEmpty()) continue;
                        names.add(t);
                        baseKeys.add(fallbackBaseKey(t));
                    }
                }
            }
            int added = 0;
            for (int k = 0; k < mgNames.length() && added < 12; k++) {
                String n = mgNames.optString(k, "");
                if (n.isEmpty()) continue;
                String bk = fallbackBaseKey(n);
                if (baseKeys.contains(bk)) continue;
                baseKeys.add(bk);
                names.add(n);
                added++;
            }
            if (added == 0) continue;
            JSONArray outNames = new JSONArray();
            StringBuilder join = new StringBuilder();
            for (String n : names) {
                outNames.put(n);
                if (join.length() > 0) join.append("、");
                join.append(n);
            }
            try {
                stop.put("lineNameList", outNames);
                stop.put("lineNames", join.toString());
            } catch (Exception ignored) {}
        }
    }

    /** 标准化线路名：全角转半角、小写、去空白。 */
    private static String normLineText(String name) {
        if (name == null) return "";
        String s = Normalizer.normalize(name, Normalizer.Form.NFKC);
        return s.toLowerCase(Locale.ROOT).replaceAll("\\s+", "");
    }

    /** 线路基名：去掉括号分支/原线路号、- 后的运营公司后缀、末尾「路」。 */
    private static String fallbackBaseKey(String name) {
        String x = normLineText(name);
        int paren = x.indexOf('(');
        if (paren > 0) x = x.substring(0, paren);
        int dash = x.indexOf('-');
        if (dash > 0) x = x.substring(0, dash);
        if (x.endsWith("路")) x = x.substring(0, x.length() - 1);
        return x;
    }

    /** 严格名：保留括号分支和 - 后缀，只去掉括号前主名的末尾「路」。 */
    private static String fallbackStrictKey(String name) {
        String x = normLineText(name);
        int paren = x.indexOf('(');
        String head = paren > 0 ? x.substring(0, paren) : x;
        String tail = paren > 0 ? x.substring(paren) : "";
        if (head.endsWith("路")) head = head.substring(0, head.length() - 1);
        return head + tail;
    }

    private static String fallbackSuffix(String name) {
        String x = normLineText(name);
        int paren = x.indexOf('(');
        return paren >= 0 ? x.substring(paren) : "";
    }

    /** 扫描掌上公交目录时用的原始关键字（保留大小写，去掉括号/后缀/末尾路）。 */
    private static String fallbackSearchKey(String name) {
        String raw = name == null ? "" : name.trim();
        int full = raw.indexOf('（');
        int half = raw.indexOf('(');
        int paren = full >= 0 && half >= 0 ? Math.min(full, half) : Math.max(full, half);
        String head = paren > 0 ? raw.substring(0, paren) : raw;
        int dash = head.indexOf('-');
        if (dash > 0) head = head.substring(0, dash);
        head = head.trim();
        if (head.endsWith("路")) head = head.substring(0, head.length() - 1);
        return head.trim();
    }

    /** 两个站名序列的最长公共子序列长度（保持先后顺序）。 */
    private static int lcsLength(List<String> a, List<String> b) {
        int n = a.size(), m = b.size();
        int[][] dp = new int[n + 1][m + 1];
        for (int i = 1; i <= n; i++) {
            for (int j = 1; j <= m; j++) {
                if (a.get(i - 1).equals(b.get(j - 1))) dp[i][j] = dp[i - 1][j - 1] + 1;
                else dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
            }
        }
        return dp[n][m];
    }

    /**
     * 在掌上公交线路目录里找车来了同一条线、同一方向。
     * 匹配依据：同号线路 + 有序站名 LCS；先试括号分支也一致（严格名）的候选，
     * 没有严格候选时再按基名匹配（如 C1 / C1路-蔡城公交、772A（夜间）/ 772A路），
     * 并要求掌上公交该线路 CMD=104 确实有实时数据才采用。
     */
    private MgMatch findFallbackMgLine(MyGolbsClient mg, JSONObject chelaileDetail) throws Exception {
        String name = chelaileDetail.optString("name", "");
        if (name.isEmpty()) return null;
        List<String> clNames = new ArrayList<>();
        JSONArray cs = chelaileDetail.optJSONArray("stations");
        if (cs != null) {
            for (int i = 0; i < cs.length(); i++) {
                JSONObject st = cs.optJSONObject(i);
                clNames.add(st == null ? "" : st.optString("name", ""));
            }
        }
        if (clNames.isEmpty()) return null;

        String base = fallbackBaseKey(name);
        String strict = fallbackStrictKey(name);
        String suffix = fallbackSuffix(name);
        if (base.isEmpty()) return null;
        String keyword = fallbackSearchKey(name);
        if (keyword.isEmpty()) keyword = name;
        JSONArray candidates = mg.searchLines(keyword, 5000);
        if (candidates.length() == 0) {
            String upper = keyword.toUpperCase(Locale.ROOT);
            if (!upper.equals(keyword)) candidates = mg.searchLines(upper, 5000);
        }
        if (candidates.length() == 0) return null;

        List<MgCandidate> strictCandidates = new ArrayList<>();
        List<MgCandidate> looseCandidates = new ArrayList<>();
        int n = clNames.size();
        int needStrict = Math.max(3, (int) Math.ceil(n * 0.6));
        int needLoose = Math.max(3, (int) Math.ceil(n * 0.8));
        java.util.Set<String> seen = new java.util.HashSet<>();
        for (int i = 0; i < candidates.length(); i++) {
            JSONObject cand = candidates.optJSONObject(i);
            if (cand == null) continue;
            String candName = cand.optString("name", "");
            if (!fallbackBaseKey(candName).equals(base)) continue;
            String candLineId = cand.optString("lineId", "");
            if (candLineId.isEmpty() || !seen.add(candLineId)) continue;
            boolean isStrict = fallbackStrictKey(candName).equals(strict);
            String candSuffix = fallbackSuffix(candName);
            /* 两边都有括号分支且不同名：不要映射（10路(南山大桥) ≠ 10路(南湖车站)） */
            if (!isStrict && !suffix.isEmpty() && !candSuffix.isEmpty() && !suffix.equals(candSuffix)) continue;
            JSONObject md;
            try { md = mg.lineDetail(candLineId); } catch (Exception e) { continue; }
            JSONArray ms = md.optJSONArray("stations");
            if (ms == null || ms.length() == 0) continue;
            List<String> mgNames = new ArrayList<>();
            for (int j = 0; j < ms.length(); j++) {
                JSONObject st = ms.optJSONObject(j);
                mgNames.add(st == null ? "" : st.optString("name", ""));
            }
            int score = lcsLength(clNames, mgNames);
            if (isStrict) {
                if (score < needStrict) continue;
                strictCandidates.add(new MgCandidate(candLineId, md, score * 100 + 50));
            } else {
                if (score < needLoose) continue;
                looseCandidates.add(new MgCandidate(candLineId, md, score * 100));
            }
        }

        Comparator<MgCandidate> byScore = new Comparator<MgCandidate>() {
            @Override public int compare(MgCandidate a, MgCandidate b) {
                return Integer.compare(b.score, a.score);
            }
        };
        /* 有同分支候选就只用它们，避免落到同名不同分支；否则再用宽松候选 */
        List<MgCandidate> pool = strictCandidates.isEmpty() ? looseCandidates : strictCandidates;
        Collections.sort(pool, byScore);
        int attempts = 0;
        for (MgCandidate cand : pool) {
            if (attempts++ >= 6) break;
            try {
                if (mg.hasRealtime(cand.lineId, cand.detail)) {
                    return new MgMatch(cand.lineId, cand.detail);
                }
            } catch (Exception ignored) {
                /* 某条候选查不到实时就继续试下一条 */
            }
        }
        return null;
    }

    /** HH:mm → 当天的分钟数；格式不对返回 -1。 */
    private static int minutesOfDay(String hhmm) {
        String v = hhmm == null ? "" : hhmm.trim();
        int i = v.indexOf(':');
        if (i <= 0) return -1;
        try {
            int h = Integer.parseInt(v.substring(0, i).trim());
            int m = Integer.parseInt(v.substring(i + 1).trim());
            if (h < 0 || h > 23 || m < 0 || m > 59) return -1;
            return h * 60 + m;
        } catch (Exception e) {
            return -1;
        }
    }

    /** 当前时间是否在首末班之外（口径对齐前端 pastLastTime：提前 30 分钟 / 延后 5 分钟）。 */
    private static boolean outsideServiceTime(String firstTime, String lastTime) {
        int first = minutesOfDay(firstTime);
        int last = minutesOfDay(lastTime);
        if (first < 0 || last < 0) return false;
        java.util.Calendar now = java.util.Calendar.getInstance();
        int cur = now.get(java.util.Calendar.HOUR_OF_DAY) * 60 + now.get(java.util.Calendar.MINUTE);
        if (last >= first) return !(cur >= first - 30 && cur <= last + 5);
        return !(cur >= first - 30 || cur <= last + 5);   /* 跨零点（末班 00:30 这种） */
    }

    /**
     * 取「可以使用掌上公交回退」的匹配；没有就返回 null：
     *   - 车来了不是无实时线路（state>=0 且 sfNotOpen=false）→ 不切换；
     *   - 城市不在掌上公交回退表里 / 找不到同号线路 / 掌上公交也没有实时 → 不切换。
     * knownDetail 用于详情接口已经拿到车来了详情时避免重查。
     */
    private MgMatch fallbackMatchFor(JSONObject args, String lineId, JSONObject knownDetail) {
        String cityId = cityIdOf(args);
        if (fallbackCityFor(cityId).isEmpty() || lineId == null || lineId.isEmpty()) return null;
        MyGolbsClient mg = fallbackClientFor(args);
        if (mg == null) return null;
        String key = fallbackKey(cityId, lineId);
        JSONObject cd = knownDetail;
        Boolean noRealCache = fallbackNoReal.get(key);
        if (cd != null) fallbackLineNames.put(key, cd.optString("name", ""));
        if (Boolean.FALSE.equals(noRealCache)) return null;
        if (noRealCache == null) {
            try {
                if (cd == null) cd = clientFor(args).lineDetail(lineId);
            } catch (Exception e) {
                return null;
            }
            boolean noReal = cd.optInt("state", 0) < 0 || cd.optBoolean("sfNotOpen", false);
            /* 车来了在首末班之外也会返回 state<0（line.desc =「不在运营时间」），
               这只是「此刻没车」而不是「线路没有实时数据」。以前据此回退掌上公交，
               晚上所有线路都可能被换源（呼和浩特 18 路 23:04 就是这样换到 GCJ 站表的）。
               这种情况按有实时处理，而且结论不能缓存 —— 否则第二天白天不再回退。 */
            if (outsideServiceTime(cd.optString("firstTime", ""), cd.optString("lastTime", ""))) {
                noReal = false;
            } else {
                fallbackNoReal.put(key, noReal);
            }
            fallbackLineNames.put(key, cd.optString("name", ""));
            if (!noReal) return null;
        }
        String mapped = fallbackLines.get(key);
        if (mapped != null && !mapped.isEmpty()) return new MgMatch(mapped, null);
        Long missAt = fallbackMissAt.get(key);
        if (missAt != null && System.currentTimeMillis() - missAt < 300000) return null;
        try {
            if (cd == null) cd = clientFor(args).lineDetail(lineId);
            MgMatch match = findFallbackMgLine(mg, cd);
            if (match != null) {
                fallbackLines.put(key, match.lineId);
                fallbackMissAt.remove(key);
                return match;
            }
            fallbackMissAt.put(key, System.currentTimeMillis());
        } catch (Exception e) {
            Log.w(TAG, "掌上公交回退匹配失败：" + e.getMessage());
        }
        return null;
    }

    /** 时刻表方向校验：掌上公交候选的首末站必须和车来了这一方向一致。 */
    private static boolean timetableDirMatches(JSONObject cl, JSONObject mgDetail, MyGolbsClient mg, String mgLineId) {
        if (cl == null) return true;
        JSONObject md = mgDetail;
        if (md == null && mg != null && mgLineId != null && !mgLineId.isEmpty()) {
            try { md = mg.lineDetail(mgLineId); } catch (Exception ignored) { return false; }
        }
        if (md == null) return false;
        String cs = cl.optString("startSn", ""), ce = cl.optString("endSn", "");
        String ms = md.optString("startSn", ""), me = md.optString("endSn", "");
        if (cs.isEmpty() || ce.isEmpty() || ms.isEmpty() || me.isEmpty()) return true;
        return cs.equals(ms) && ce.equals(me);
    }

    /**
     * 时刻表专用回退：车来了没有发车预测时，按站名相似度在掌上公交找同一条线，
     * 不要求掌上公交此刻有实时车辆（发车时刻表本身是历史推算/计划班次）。
     * 匹配逻辑与 findFallbackMgLine 一致，只是去掉 hasRealtime 过滤；
     * 有实时缓存时优先复用，避免每次点时刻表都重扫目录。
     */
    private MgMatch findTimetableMgLine(JSONObject args, String lineId) {
        String cityId = cityIdOf(args);
        if (fallbackCityFor(cityId).isEmpty() || lineId == null || lineId.isEmpty()) return null;
        MyGolbsClient mg = fallbackClientFor(args);
        if (mg == null) return null;
        String key = fallbackKey(cityId, lineId);
        String mapped = fallbackLines.get(key);
        if (mapped != null && !mapped.isEmpty()) return new MgMatch(mapped, null);
        JSONObject cd;
        try { cd = clientFor(args).lineDetail(lineId); } catch (Exception e) { return null; }
        try {
            /* 实时映射缓存的方向可能与当前查看方向相反，时刻表必须按方向区分：
               只有起终点都和车来了这一方向一致时才复用，否则重新按方向匹配。 */
            MgMatch cachedMatch = findFallbackMgLine(mg, cd);
            if (cachedMatch != null && timetableDirMatches(cd, cachedMatch.detail, mg, cachedMatch.lineId)) {
                return cachedMatch;
            }
            /* 没有实时数据也接受同线路（只用于时刻表），按站名 LCS 打分选最像的一条 */
            String name = cd.optString("name", "");
            String base = fallbackBaseKey(name);
            if (base.isEmpty()) return null;
            JSONArray cs = cd.optJSONArray("stations");
            if (cs == null || cs.length() == 0) return null;
            List<String> clNames = new ArrayList<>();
            for (int i = 0; i < cs.length(); i++) {
                JSONObject st = cs.optJSONObject(i);
                clNames.add(st == null ? "" : st.optString("name", ""));
            }
            String keyword = fallbackSearchKey(name);
            if (keyword.isEmpty()) keyword = name;
            JSONArray candidates = mg.searchLines(keyword, 5000);
            if (candidates.length() == 0) {
                String upper = keyword.toUpperCase(Locale.ROOT);
                if (!upper.equals(keyword)) candidates = mg.searchLines(upper, 5000);
            }
            String strict = fallbackStrictKey(name);
            String suffix = fallbackSuffix(name);
            MgCandidate best = null;
            java.util.Set<String> seen = new java.util.HashSet<>();
            for (int i = 0; i < candidates.length(); i++) {
                JSONObject cand = candidates.optJSONObject(i);
                if (cand == null) continue;
                String candName = cand.optString("name", "");
                if (!fallbackBaseKey(candName).equals(base)) continue;
                String candLineId = cand.optString("lineId", "");
                if (candLineId.isEmpty() || !seen.add(candLineId)) continue;
                boolean isStrict = fallbackStrictKey(candName).equals(strict);
                String candSuffix = fallbackSuffix(candName);
                if (!isStrict && !suffix.isEmpty() && !candSuffix.isEmpty() && !suffix.equals(candSuffix)) continue;
                JSONObject md;
                try { md = mg.lineDetail(candLineId); } catch (Exception e) { continue; }
                JSONArray ms = md.optJSONArray("stations");
                if (ms == null || ms.length() == 0) continue;
                List<String> mgNames = new ArrayList<>();
                for (int j = 0; j < ms.length(); j++) {
                    JSONObject st = ms.optJSONObject(j);
                    mgNames.add(st == null ? "" : st.optString("name", ""));
                }
                int score = lcsLength(clNames, mgNames);
                int need = (int) Math.ceil(clNames.size() * 0.6);
                if (score < need) continue;
                /* 同号线路上下行的站表高度相似（C7 两方向 LCS 都是 19/19），
                   仅靠站名 LCS 会选错方向：起终点一致的候选加 10000 分，
                   保证时刻表不会显示反方向的班次。 */
                boolean dirOk = timetableDirMatches(cd, md, null, "");
                int dirBonus = dirOk ? 10000 : 0;
                MgCandidate c = new MgCandidate(candLineId, md, dirBonus + score * 100 + (isStrict ? 50 : 0));
                if (best == null || c.score > best.score) best = c;
            }
            return best == null ? null : new MgMatch(best.lineId, best.detail);
        } catch (Exception e) {
            Log.w(TAG, "掌上公交时刻表回退匹配失败：" + e.getMessage());
            return null;
        }
    }

    /**
     * 车来了明确无实时的线路：把详情换成掌上公交站表（实时到站也来自掌上公交），
     * lineId 和显示名保持车来了原值，页面/收藏/上车提醒无需感知数据源切换。
     */
    private JSONObject fallbackDetailOrOriginal(JSONObject detail, String lineId, JSONObject args) {
        MgMatch match = fallbackMatchFor(args, lineId, detail);
        if (match == null) return detail;
        try {
            MyGolbsClient mg = fallbackClientFor(args);
            JSONObject md = match.detail != null ? match.detail : mg.lineDetail(match.lineId);
            String key = fallbackKey(cityIdOf(args), lineId);
            String displayName = fallbackLineNames.get(key);
            if (displayName == null || displayName.isEmpty()) displayName = detail.optString("name", md.optString("name", ""));
            md.put("lineId", lineId);
            md.put("name", displayName);
            md.put("source", "mygolbs");
            md.put("fallback", true);
            return md;
        } catch (Exception e) {
            Log.w(TAG, "掌上公交回退详情失败：" + e.getMessage());
            return detail;
        }
    }

    private final Navigator navigator;
    private final ExecutorService pool = Executors.newFixedThreadPool(8);
    private final ConcurrentHashMap<String, Task> tasks = new ConcurrentHashMap<>();
    private final AtomicLong sequence = new AtomicLong();
    private volatile String currentView = "home";

    /** 在线更新模块（由 MainActivity 注入）。 */
    private volatile Updater updater = null;
    /** 更新进度存在这里，页面用 updatePoll 拉（避免从后台线程回调 JS）。 */
    private volatile String updateState = "";
    private volatile String updateData = "";

    void setUpdater(Updater u) {
        this.updater = u;
    }

    private static final class Task {
        volatile String state = "running";
        volatile String data;
        volatile String error;
    }

    /** 成都地铁公开接口（限流/公告）。不依赖城市表，固定打成都。 */
    private final MetroClient metro = new MetroClient();
    /** 天津地铁到站（高德内部接口，查询参数由页面内置）。 */
    private final TianjinMetroClient tianjinMetro = new TianjinMetroClient();
    private final HefeiMetroClient hefeiMetro = new HefeiMetroClient();
    /** 宜宾智轨公开只读接口；与用户当前公交城市无关。 */
    private final YibinArtClient yibinArt = new YibinArtClient();
    private volatile AmapBridge amap;
    private volatile boolean amapChecked;

    BusBridge(MainActivity activity, Speech speech) {
        this.activity = activity;
        this.speech = speech;
        this.navigator = new Navigator(activity);
    }

    @JavascriptInterface
    public String start(String method, String payload) {
        final String id = "t" + sequence.incrementAndGet();
        final Task task = new Task();
        tasks.put(id, task);

        final JSONObject args;
        try {
            args = payload == null || payload.isEmpty() ? new JSONObject() : new JSONObject(payload);
        } catch (Exception e) {
            task.state = "error";
            task.error = "参数解析失败：" + e.getMessage();
            return id;
        }

        final String targetMethod = method;
        pool.execute(new Runnable() {
            @Override
            public void run() {
                try {
                    Object result = dispatch(targetMethod, args);
                    task.data = result instanceof JSONArray ? result.toString() : String.valueOf(result);
                    task.state = "ok";
                } catch (Throwable e) {
                    /* 必须 catch Throwable：NoClassDefFoundError / StackOverflowError
                       这类 Error 以前会直接逃出线程池，task.state 永远停在 running，
                       前端 40ms 轮询一直转、界面一直「加载中」。 */
                    Log.w(TAG, "查询失败 " + targetMethod, e);
                    task.error = e.getMessage() == null ? e.toString() : e.getMessage();
                    task.state = "error";
                }
            }
        });
        return id;
    }

    @JavascriptInterface
    public String poll(String id) {
        Task task = tasks.get(id);
        if (task == null) return "{\"state\":\"error\",\"error\":\"任务不存在\"}";
        String state = task.state;
        if ("running".equals(state)) return "{\"state\":\"running\"}";
        tasks.remove(id);
        if ("ok".equals(state)) return "{\"state\":\"ok\",\"data\":" + task.data + "}";
        try {
            JSONObject out = new JSONObject();
            out.put("state", "error");
            out.put("error", task.error == null ? "未知错误" : task.error);
            return out.toString();
        } catch (Exception e) {
            return "{\"state\":\"error\",\"error\":\"结果序列化失败\"}";
        }
    }

    /** 供页面判断当前是否处于系统小窗/分屏/自由窗口模式。 */
    @android.webkit.JavascriptInterface
    public boolean isInMultiWindowMode() {
        try {
            return android.os.Build.VERSION.SDK_INT >= 24 && activity != null &&
                    activity.isInMultiWindowMode();
        } catch (Throwable e) {
            return false;
        }
    }

    /* ---- 原生地图统一入口：详情小地图/大地图/步行导航只走 mapCall ---- */
    @JavascriptInterface
    public void mapCall(String action, String payload) {
        try { activity.mapCall(action, payload); } catch (Throwable e) { Log.w(TAG, "mapCall:" + action, e); }
    }

    /* 以下旧桥方法保留给旧热更页面兼容，内部全部转给 mapCall 单点执行 */
    @JavascriptInterface
    public void detailMapRect(String json) { mapCall("rect", json); }
    @JavascriptInterface
    public void detailMapUpdate(String json) { mapCall("data", json); }
    @JavascriptInterface
    public void detailMapHide() { mapCall("hide", null); }
    @JavascriptInterface
    public void detailMapFocusVehicle() { mapCall("focusVehicle", null); }
    @JavascriptInterface
    public void detailMapFocusPoint(String json) { mapCall("focusPoint", json); }
    @JavascriptInterface
    public void detailMapBackdrop(boolean on) { mapCall("backdrop", on ? "1" : "0"); }
    /** 打开独立原生全屏高德 3D 导航页：彻底脱离 WebView。 */
    @JavascriptInterface
    public boolean openNavActivity(String json) {
        try {
            JSONObject o = new JSONObject(json == null ? "{}" : json);
            android.content.Intent intent = new android.content.Intent(activity, NavActivity.class);
            intent.putExtra("destName", o.optString("destName", ""));
            intent.putExtra("destLat", o.optDouble("destLat", 0));
            intent.putExtra("destLng", o.optDouble("destLng", 0));
            activity.startActivity(intent);
            return true;
        } catch (Throwable e) {
            Log.w(TAG, "openNavActivity", e);
            return false;
        }
    }

    /* 应用内步行导航旧入口（同样转给 mapCall） */
    @JavascriptInterface
    public void navMapShow(String json) { mapCall("rect", json); }
    @JavascriptInterface
    public void navMapUpdate(String json) { mapCall("data", json); }
    @JavascriptInterface
    public void navMapHide() { mapCall("hide", null); }
    @JavascriptInterface
    public void navMapZoom(int delta) { mapCall("zoom", String.valueOf(delta)); }
    @JavascriptInterface
    public void detailMapZoom(int delta) { mapCall("zoom", String.valueOf(delta)); }
    @JavascriptInterface
    public void detailMapPreload(String json) { mapCall("preload", json); }

    /** 按钮震动反馈（全局按钮点击由页面统一调用）。 */
    @JavascriptInterface
    public void vibrate(int ms) {
        try {
            if (ms <= 0 || ms > 60) ms = 12;
            android.os.Vibrator v = (android.os.Vibrator) activity.getSystemService(Context.VIBRATOR_SERVICE);
            if (v == null || !v.hasVibrator()) return;
            if (android.os.Build.VERSION.SDK_INT >= 26) {
                v.vibrate(android.os.VibrationEffect.createOneShot(ms, android.os.VibrationEffect.DEFAULT_AMPLITUDE));
            } else {
                v.vibrate(ms);
            }
        } catch (Throwable e) { }
    }

    @JavascriptInterface
    public void speak(String text) {
        speech.speak(text, new Speech.Callback() {
            @Override
            public void onResult(boolean spoken, String detail) {
                Log.i(TAG, "播报：" + spoken + " " + detail);
            }
        });
    }

    /** 语音环境状态（TTS 引擎、媒体音量、最近一次播报结果），同步返回 JSON。 */
    @JavascriptInterface
    public String status() {
        try {
            return speech.diag().toString();
        } catch (Exception e) {
            return "{\"error\":\"" + e.getMessage() + "\"}";
        }
    }

    @JavascriptInterface
    public void testTone() {
        speech.playTone(new Speech.Callback() {
            @Override
            public void onResult(boolean spoken, String detail) {
                Log.i(TAG, "测试音：" + spoken + " " + detail);
            }
        });
    }

    @JavascriptInterface
    public String appInfo() {
        JSONObject out = new JSONObject();
        try {
            android.content.pm.PackageInfo info = activity.getPackageManager()
                    .getPackageInfo(activity.getPackageName(), 0);
            out.put("version", info.versionName == null ? "" : info.versionName);
            long code;
            if (android.os.Build.VERSION.SDK_INT >= 28) {
                code = info.getLongVersionCode();
            } else {
                code = info.versionCode;
            }
            out.put("code", code);
            out.put("pkg", activity.getPackageName());
            out.put("android", android.os.Build.VERSION.RELEASE);
            out.put("sdk", android.os.Build.VERSION.SDK_INT);
            out.put("device", (android.os.Build.MANUFACTURER + " " + android.os.Build.MODEL).trim());
        } catch (Exception e) {
            Log.w(TAG, "读取版本失败", e);
        }
        return out.toString();
    }

    /**
     * 跨卸载稳定的设备指纹（只取单向哈希，不回传原始 ANDROID_ID）。
     *
     * <p>用途：统计「累计安装台数」时要「一台手机只算一台，卸载重装也算同一台」。
     * JS 的 localStorage 卸载就清空，做不到；ANDROID_ID 在应用卸载重装后保持不变
     * （只要设备没恢复出厂），是合适的稳定来源。绝不返回原值，只给 SHA-256 前 32 位，
     * 避免把可关联的设备标识明文交给页面/网络。</p>
     *
     * <p>ANDROID_ID 在某些定制机可能返回空或全 0，此时退回一个由
     * 机型+序列号派生的稳定值；再不行返回空串，页面端按「无法去重」跳过安装计数。</p>
     */
    @JavascriptInterface
    public String deviceFingerprint() {
        try {
            /* ANDROID_ID 在同一签名应用卸载重装后保持不变（恢复出厂才会变），
               是「一台手机只算一台」的稳定来源。 */
            String id = android.provider.Settings.Secure.getString(
                    activity.getContentResolver(), android.provider.Settings.Secure.ANDROID_ID);
            if (id == null || id.isEmpty() || "9774d56d682e549c".equals(id)) {
                // 9774... 是已知的通用假 ID，视为无效
                String serial = android.os.Build.SERIAL;
                if (serial != null && !serial.isEmpty() && !"unknown".equals(serial)) {
                    id = serial + "|" + android.os.Build.MANUFACTURER + android.os.Build.MODEL;
                }
            }
            if (id == null || id.isEmpty()) return "";
            java.security.MessageDigest md = java.security.MessageDigest.getInstance("SHA-256");
            byte[] d = md.digest(id.getBytes(java.nio.charset.StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < 16; i++) sb.append(String.format("%02x", d[i])); // 前 16 字节 = 32 hex
            return sb.toString();
        } catch (Exception e) {
            Log.w(TAG, "读取设备指纹失败", e);
            return "";
        }
    }

    /* ------------------------------------------------------------ 在线更新 */

    /**
     * 检查更新。
     *
     * @param silent 启动时的静默检查：没有新版就什么都不做
     * 结果用 updatePoll() 拉，因为后台线程不能直接回调 JS。
     */
    @JavascriptInterface
    public void updateCheck(final boolean silent) {
        final Updater u = updater;
        if (u == null) {
            pushUpdate("error", "{\"message\":\"更新模块不可用\"}");
            return;
        }
        pushUpdate("checking", "{\"silent\":" + silent + "}");
        u.check(silent, new Updater.Listener() {
            @Override
            public void onState(String state, org.json.JSONObject data) {
                /* 静默检查时，「没新版」不需要推给页面 */
                if (silent && "checked".equals(state) && data != null
                        && !data.optBoolean("hasUpdate", false)) {
                    pushUpdate("idle", "{}");
                    return;
                }
                pushUpdate(state, data == null ? "{}" : data.toString());
            }
        });
    }

    /** 兼容旧调用：默认走 Gitee（国内）。 */
    @JavascriptInterface
    public void updateDownload() {
        updateDownloadFrom("gitee");
    }

    /**
     * 按指定来源下载安装包。
     *
     * <p>方法名必须和 {@link #updateDownload()} 不同：Android 的
     * {@code @JavascriptInterface} **不支持方法重载**，同名两个方法
     * 只有一个会被注入到 JS，调用时可能落到错误的那个（表现为「选了 Gitee
     * 却走 GitHub」）。所以这里用独立名字。</p>
     *
     * @param source "gitee"（国内）或 "github"（国外/有梯子）。
     *               选中的源优先，全失败会自动退到另一组。
     */
    @JavascriptInterface
    public void updateDownloadFrom(final String source) {
        final Updater u = updater;
        if (u == null) {
            pushUpdate("error", "{\"message\":\"更新模块不可用\"}");
            return;
        }
        pushUpdate("downloading", "{\"percent\":0}");
        final String src = (source == null || source.trim().isEmpty())
                ? "gitee" : source.trim();
        u.downloadAndInstall(new Updater.Listener() {
            @Override
            public void onState(String state, org.json.JSONObject data) {
                pushUpdate(state, data == null ? "{}" : data.toString());
            }
        }, src);
    }

    @JavascriptInterface
    public void updateCancel() {
        if (updater != null) updater.cancel();
    }

    /** 是否已安装「未知来源」权限。没权限时页面引导用户去开。 */
    @JavascriptInterface
    public boolean updateCanInstall() {
        return updater != null && updater.canInstall();
    }

    @JavascriptInterface
    public void updateOpenInstallPermission() {
        if (updater != null) updater.openInstallPermission();
    }

    /** 发起安装（要求已下载且已授权）。返回是否成功发起。 */
    @JavascriptInterface
    public boolean updateInstall() {
        return updater != null && updater.install();
    }

    /** 页面轮询更新进度。返回 {state, data} 的 JSON 字符串。 */
    @JavascriptInterface
    public String updatePoll() {
        String st = updateState;
        String dt = updateData;
        if ("ready".equals(st) || "error".equals(st) || "idle".equals(st)) {
            /* 终态只交付一次，避免页面反复处理 */
            updateState = "";
            updateData = "";
        }
        try {
            org.json.JSONObject o = new org.json.JSONObject();
            o.put("state", st == null ? "" : st);
            o.put("data", new org.json.JSONObject(dt == null || dt.isEmpty() ? "{}" : dt));
            return o.toString();
        } catch (Exception e) {
            return "{\"state\":\"\",\"data\":{}}";
        }
    }

    /** 当前已下载的安装包信息（没有则 null）。 */
    @JavascriptInterface
    public String updateDownloaded() {
        if (updater == null) return "";
        org.json.JSONObject o = updater.downloadedApk();
        return o == null ? "" : o.toString();
    }

    /** 当前版本（页面显示用）。 */
    @JavascriptInterface
    public String updateVersion() {
        if (updater == null) return "{}";
        try {
            return new org.json.JSONObject()
                    .put("name", updater.currentVersionName())
                    .put("code", updater.currentVersionCode())
                    .toString();
        } catch (Exception e) {
            return "{}";
        }
    }

    private void pushUpdate(String state, String data) {
        updateState = state == null ? "" : state;
        updateData = data == null ? "{}" : data;
    }

    /* ------------------------------------------------------------ 加密热更新 */

    /** 热更新模块（由 MainActivity 注入）。 */
    private volatile HotUpdate hotUpdate = null;
    private volatile String hotState = "";
    private volatile String hotData = "";

    void setHotUpdate(HotUpdate h) {
        this.hotUpdate = h;
    }

    /**
     * 页面主动触发一次加密热更新检查（后台线程，结果用 hotUpdatePoll 拉）。
     * 启动时的静默检查由 MainActivity 直接调 HotUpdate.autoApplyAsync()，不走这里。
     */
    @JavascriptInterface
    public void hotUpdateCheck() {
        final HotUpdate h = hotUpdate;
        if (h == null) {
            hotState = "error";
            hotData = "{\"message\":\"热更新模块不可用\"}";
            return;
        }
        hotState = "checking";
        hotData = "{}";
        new Thread(new Runnable() {
            @Override public void run() {
                JSONObject r = h.applySyncResult();
                hotData = r.toString();
                hotState = r.optBoolean("applied") ? "applied" : "idle";
            }
        }, "cdbus-hotcheck").start();
    }

    /** 页面轮询热更新结果。终态只交付一次。 */
    @JavascriptInterface
    public String hotUpdatePoll() {
        String st = hotState;
        String dt = hotData;
        if ("applied".equals(st) || "error".equals(st) || "idle".equals(st)) {
            hotState = "";
            hotData = "";
        }
        try {
            org.json.JSONObject o = new org.json.JSONObject();
            o.put("state", st == null ? "" : st);
            o.put("data", new org.json.JSONObject(dt == null || dt.isEmpty() ? "{}" : dt));
            return o.toString();
        } catch (Exception e) {
            return "{\"state\":\"\",\"data\":{}}";
        }
    }

    /** 本地已应用的热更版本号（页面显示用）。 */
    @JavascriptInterface
    public int hotUpdateVersion() {
        return hotUpdate == null ? 0 : hotUpdate.localVersion();
    }

    @JavascriptInterface
    public void startWatchService(String payload) {
        try {
            JSONObject args = new JSONObject(payload == null ? "{}" : payload);
            android.content.Intent intent = new android.content.Intent(activity, WatchService.class);
            intent.setAction(WatchService.ACTION_START);
            intent.putExtra("lineId", args.optString("lineId"));
            intent.putExtra("lineName", args.optString("lineName"));
            intent.putExtra("stationId", args.optString("stationId"));
            intent.putExtra("stationName", args.optString("stationName"));
            intent.putExtra("toward", args.optString("toward"));
            intent.putExtra("routeDirId", args.optString("routeDirId", ""));
            intent.putExtra("order", args.optInt("order", 1));
            intent.putExtra("lat", args.optDouble("lat", 0));
            intent.putExtra("lng", args.optDouble("lng", 0));
            intent.putExtra("busId", args.optString("busId", ""));
            // 上车提醒要跨城市：把当前城市带进去，服务重启后也能恢复
            String cityId = args.optString("cityId", "");
            if (cityId.isEmpty()) {
                String cityName = args.optString("city", "");
                if (!cityName.isEmpty()) cityId = ChelaileClient.cityIdOf(cityName);
            }
            if (!cityId.isEmpty()) intent.putExtra("cityId", cityId);
            if (android.os.Build.VERSION.SDK_INT >= 26) activity.startForegroundService(intent);
            else activity.startService(intent);
        } catch (Exception e) {
            Log.w(TAG, "启动上车提醒服务失败", e);
        }
    }

    @JavascriptInterface
    public void stopWatchService() {
        try {
            android.content.Intent intent = new android.content.Intent(activity, WatchService.class);
            intent.setAction(WatchService.ACTION_STOP);
            activity.startService(intent);
            activity.stopService(new android.content.Intent(activity, WatchService.class));
        } catch (Exception e) {
            Log.w(TAG, "停止上车提醒服务失败", e);
        }
    }

    /** 上车提醒服务的运行状态（自检面板用）。 */
    @JavascriptInterface
    public String watchStatus() {
        return WatchService.statusJson();
    }

    /** 切换上车提醒诊断模式：开启后每次轮询都念一句，用来确认服务是否在跑。 */
    @JavascriptInterface
    public boolean toggleWatchDiag() {
        return WatchService.toggleDiag();
    }

    /** 锁屏通知开关：关掉后上车提醒/下车提醒只在后台播报，不弹锁屏通知。 */
    @JavascriptInterface
    public void setLockNotify(boolean on) {
        Notify.setEnabled(activity, on);
    }

    /** 锁屏通知当前是否开启（默认开）。 */
    @JavascriptInterface
    public boolean lockNotifyOn() {
        return Notify.enabled(activity);
    }

    /** 上车提醒播报开关（默认开）。 */
    @JavascriptInterface
    public boolean watchVoiceOn() { return VoicePrefs.watchOn(activity); }

    @JavascriptInterface
    public void setWatchVoice(boolean on) { VoicePrefs.setWatchOn(activity, on); }

    /** 下车提醒播报开关（默认开）。 */
    @JavascriptInterface
    public boolean alightVoiceOn() { return VoicePrefs.alightOn(activity); }

    @JavascriptInterface
    public void setAlightVoice(boolean on) { VoicePrefs.setAlightOn(activity, on); }

    /** 自动播报方式：speak=详情播报，ring=铃声提醒。 */
    @JavascriptInterface
    public String autoAlertMode() { return VoicePrefs.autoMode(activity); }

    @JavascriptInterface
    public void setAutoAlertMode(String mode) { VoicePrefs.setAutoMode(activity, mode); }

    /** 页面在前台时按铃声提醒方式播放一次系统通知铃声。 */
    @JavascriptInterface
    public void playAlertRingtone() {
        activity.runOnUiThread(new Runnable() {
            @Override public void run() { AlertTone.play(activity); }
        });
    }

    /** 导航信息上岛：更新状态栏/灵动岛实时活动。 */
    @JavascriptInterface
    public void updateNavIsland(String arrow, String instruction, String title, String sub) {
        NavIsland.update(activity, arrow, instruction, title, sub);
    }

    @JavascriptInterface
    public void stopNavIsland() {
        NavIsland.stop(activity);
    }

    /** 立刻发一条锁屏通知，供设置页「试一下」按钮使用。 */
    @JavascriptInterface
    public void testLockNotify() {
        Notify.post(activity, Notify.appLabel(activity) + " · 锁屏通知测试", "如果你在锁屏上看到这条，说明锁屏通知可用");
    }

    /** 锁屏通知自检：把开关、权限、通道重要度、锁屏可见性一次返回，便于排查「锁屏看不到」。 */
    @JavascriptInterface
    public String lockNotifyDiag() {
        return Notify.diagnose(activity);
    }

    /** 补申请通知权限（Android 13+ 之前拒绝过的话，只能引导到系统设置）。 */
    @JavascriptInterface
    public void askNotificationPermission() {
        try {
            activity.askNotificationPermission();
        } catch (Throwable e) {
            Log.w(TAG, "补申请通知权限失败", e);
        }
    }

    /**
     * 首次拿到通知权限后预热两个前台服务渠道。
     *
     * <p>只启动服务发一条常驻通知（让系统生成 cdbus_watch_v3 / cdbus_alight_v3
     * 渠道），3 秒后自停，不做上车提醒/定位/播报。这样用户第一次进系统通知设置
     * 就能看到这两个渠道、去开「锁屏显示」——不用等真正用过上车提醒才有渠道。
     */
    @JavascriptInterface
    public void primeNotificationChannels() {
        try {
            Intent wi = new Intent(activity, WatchService.class);
            wi.setAction(WatchService.ACTION_PRIME);
            Intent ai = new Intent(activity, AlightService.class);
            ai.setAction(AlightService.ACTION_PRIME);
            if (android.os.Build.VERSION.SDK_INT >= 26) {
                activity.startForegroundService(wi);
                activity.startForegroundService(ai);
            } else {
                activity.startService(wi);
                activity.startService(ai);
            }
            Log.i(TAG, "已预热上车提醒/下车通知渠道");
        } catch (Throwable e) {
            Log.w(TAG, "预热通知渠道失败", e);
        }
    }

    /** 直接打开上车提醒通知渠道的系统设置页，让用户一步打开「锁屏显示」。 */
    @JavascriptInterface
    public void openWatchChannelSettings() {
        try { activity.openChannelSettings(WatchService.channelId()); }
        catch (Throwable e) { Log.w(TAG, "打开上车提醒渠道设置失败", e); }
    }

    /** 实时活动 / 各家灵动岛当前能力自检。 */
    @JavascriptInterface
    public String liveIslandStatus() {
        return LiveIsland.describe(activity);
    }

    /** 打开本应用的实时活动 / 灵动岛开关；系统不支持时退回通知设置。 */
    @JavascriptInterface
    public void openLiveIslandSettings() {
        try { activity.openIslandSettings(); }
        catch (Throwable e) { Log.w(TAG, "打开实时活动设置失败", e); }
    }

    /** 直接打开下车提醒通知渠道的系统设置页。 */
    @JavascriptInterface
    public void openAlightChannelSettings() {
        try { activity.openChannelSettings(AlightService.channelId()); }
        catch (Throwable e) { Log.w(TAG, "打开下车渠道设置失败", e); }
    }

    /** 申请「忽略电池优化」，让息屏后后台服务不被系统清掉。 */
    @JavascriptInterface
    public void requestIgnoreBatteryOptimization() {
        try {
            activity.requestIgnoreBatteryOptimization();
        } catch (Exception e) {
            Log.w(TAG, "申请电池优化白名单失败", e);
        }
    }

    @JavascriptInterface
    public String backgroundStatus() {
        return BackgroundSupport.status(activity).toString();
    }

    @JavascriptInterface
    public void openBackgroundAppSettings() { activity.openBackgroundAppSettings(); }

    /** 启动/停止后台心跳测试（每 30 秒播一次）。返回最新状态 JSON。 */
    @JavascriptInterface
    public String startHeartbeat() {
        try {
            boolean running = HeartbeatService.statusJson().contains("\"running\":true");
            Intent intent = new Intent(activity, HeartbeatService.class);
            if (running) {
                intent.setAction(HeartbeatService.ACTION_STOP);
                activity.startService(intent);
                activity.stopService(new Intent(activity, HeartbeatService.class));
            } else {
                intent.setAction(HeartbeatService.ACTION_START);
                if (android.os.Build.VERSION.SDK_INT >= 26) activity.startForegroundService(intent);
                else activity.startService(intent);
            }
        } catch (Exception e) {
            Log.w(TAG, "切换心跳服务失败", e);
        }
        return HeartbeatService.statusJson();
    }

    /** 心跳服务状态（自检面板显示用）。 */
    @JavascriptInterface
    public String heartbeatStatus() {
        return HeartbeatService.statusJson();
    }

    /** 是否已在电池优化白名单里。 */
    @JavascriptInterface
    public boolean ignoringBatteryOptimizations() {
        try {
            if (android.os.Build.VERSION.SDK_INT < 23) return true;
            android.os.PowerManager pm = (android.os.PowerManager)
                    activity.getSystemService(Context.POWER_SERVICE);
            return pm != null && pm.isIgnoringBatteryOptimizations(activity.getPackageName());
        } catch (Exception e) {
            return false;
        }
    }

    /** 启动下车提醒：目的地站名/站序/坐标 + 该线路全部站点（用来算还剩几站）。 */
    @JavascriptInterface
    public void startAlightService(String payload) {
        try {
            JSONObject args = new JSONObject(payload == null ? "{}" : payload);
            android.content.Intent intent = new android.content.Intent(activity, AlightService.class);
            intent.setAction(AlightService.ACTION_START);
            intent.putExtra("lineName", args.optString("lineName"));
            intent.putExtra("toward", args.optString("toward"));
            intent.putExtra("destName", args.optString("destName"));
            intent.putExtra("destOrder", args.optInt("destOrder", 1));
            intent.putExtra("destLat", args.optDouble("destLat", 0));
            intent.putExtra("destLng", args.optDouble("destLng", 0));
            /* 到站半径：地铁在地下只有基站/WiFi 定位，精度几百米，页面会传大一点 */
            intent.putExtra("arriveMeters", (float) args.optDouble("arriveMeters", 250));
            intent.putExtra("stations", args.optString("stations"));
            if (android.os.Build.VERSION.SDK_INT >= 26) activity.startForegroundService(intent);
            else activity.startService(intent);
        } catch (Exception e) {
            Log.w(TAG, "启动下车提醒失败", e);
        }
    }

    @JavascriptInterface
    public void stopAlightService() {
        try {
            android.content.Intent intent = new android.content.Intent(activity, AlightService.class);
            intent.setAction(AlightService.ACTION_STOP);
            activity.startService(intent);
            activity.stopService(new android.content.Intent(activity, AlightService.class));
        } catch (Exception e) {
            Log.w(TAG, "停止下车提醒失败", e);
        }
    }

    /** 下车提醒的实时状态（剩余站数 / 距离 / 是否已到站），同步返回 JSON。 */
    @JavascriptInterface
    public String alightStatus() {
        return AlightService.statusJson();
    }

    /** 把目的站的「预计到达时刻」（毫秒时间戳）推给下车提醒服务，通知里显示。
        0 或负数表示暂时没有 ETA，服务会显示「预计时间待更新」。 */
    @JavascriptInterface
    public void updateAlightEta(long etaEpochMs) {
        try {
            android.content.Intent intent = new android.content.Intent(activity, AlightService.class);
            intent.setAction(AlightService.ACTION_ETA);
            intent.putExtra("etaEpochMs", etaEpochMs);
            if (android.os.Build.VERSION.SDK_INT >= 26) activity.startForegroundService(intent);
            else activity.startService(intent);
        } catch (Exception e) {
            Log.w(TAG, "推送下车提醒 ETA 失败", e);
        }
    }

    /**
     * 页面视图栈已经到底了：退回桌面，但不结束进程。
     * 用 moveTaskToBack 而不是 finish()，这样从桌面点图标回来时页面状态还在，
     * 上车提醒/下车提醒等后台服务也不受影响。
     */
    @JavascriptInterface
    public void exitApp() {
        activity.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                activity.moveTaskToBack(true);
            }
        });
    }

    @JavascriptInterface
    public void note(String text) {
        speech.note(text);
    }

    @JavascriptInterface
    public void setVolume(int percent) {
        speech.setMediaVolume(percent);
    }

    @JavascriptInterface
    public void testPcm() {
        speech.playPcmTone(new Speech.Callback() {
            @Override
            public void onResult(boolean spoken, String detail) {
                Log.i(TAG, "PCM 直出：" + spoken + " " + detail);
            }
        });
    }

    @JavascriptInterface
    public void testSysTone() {
        speech.playSystemTone(new Speech.Callback() {
            @Override
            public void onResult(boolean spoken, String detail) {
                Log.i(TAG, "系统音效：" + spoken + " " + detail);
            }
        });
    }

    @JavascriptInterface
    public void testSpeak() {
        speech.speak("公交播报，语音测试。", new Speech.Callback() {
            @Override
            public void onResult(boolean spoken, String detail) {
                Log.i(TAG, "测试播报：" + spoken + " " + detail);
            }
        });
    }

    /** 系统配置是唯一来源，避免WebView媒体查询受App主题影响形成循环。 */
    @JavascriptInterface
    public String getSystemUiMode() {
        return activity.getSystemUiMode();
    }

    /** 页面传入 system/light/dark，状态栏和导航栏同步该偏好。 */
    @JavascriptInterface
    public void setUiMode(String mode) {
        try {
            activity.setUiMode(mode == null ? "system" : mode.trim().toLowerCase(java.util.Locale.ROOT));
        } catch (Exception e) {
            Log.w(TAG, "设置系统栏失败", e);
        }
    }

    /** 页面当前在哪个视图（home / detail），供返回键判断。 */
    @JavascriptInterface
    public void setView(String name) {
        currentView = name == null ? "home" : name;
    }

    String currentView() {
        return currentView;
    }

    /** 关闭系统输入法（不改变页面状态）。 */
    @JavascriptInterface
    public void hideKeyboard() {
        try { if (activity != null) activity.hideKeyboard(); } catch (Throwable e) { Log.w(TAG, "hideKeyboard", e); }
    }

    @JavascriptInterface
    public String backend() {
        return speech.backendName();
    }

    /** 天府通包名。 */
    private static final String TFT_PKG = "com.chinarainbow.tft";
    /**
     * 天府通的乘车码页。
     *
     * 注意：这个 Activity 在它的 AndroidManifest 里是 exported=false
     * （2026-12 抓的 9.7.0 包确认过），所以普通 App 调 startActivity 会被
     * 系统直接拒绝（SecurityException: Permission Denial）。只有 shell/root
     * 身份的 am start 才拉得起来 —— 路径见 {@link #runAsRoot}。
     */
    private static final String TFT_QR =
            "com.chinarainbow.tft.mvp.ui.activity.TftQrcodeActivity";
    /**
     * 官方的乘车码路由深链 —— 这是不用 root 的正路。
     *
     * 出处：天府通 APK 里 assets/config/config_default_app_layout.json，
     * 首页「乘车码」按钮的 action 就是 {@code cdtft://cdtft.cn/Tft/TFTQR}
     * （actionType=route_path）。它由导出为 true 的 WakeUpActivity 接收
     * （filter: scheme=cdtft, host=cdtft.cn，不限定 path），再在 App 内部
     * 按 path 查路由表跳到 TftQrcodeActivity —— 内部跳转是同一个 uid，
     * 不受 exported=false 的限制。
     */
    private static final String TFT_QR_ROUTE = "cdtft://cdtft.cn/Tft/TFTQR";
    /* 乘车码深链（参考同类 App 的官方入口）：
       支付宝 appId=200011235 是公交乘车码小程序。 */
    private static final String ALIPAY_PKG = "com.eg.android.AlipayGphone";
    /**
     * 微信「城市通」小程序乘车码（同程 17u.cn）。
     *
     * 用微信的「明文 URL Scheme」（官方文档《获取 URL Scheme》）：
     * 小程序方在 MP 平台「隐私与安全 - 明文Scheme拉起此小程序」声明后，
     * 第三方可以自己拼 weixin://dl/business/?appid=..&path=..&env_version=release
     * 拉起（不需要 access_token）。appId wx624dc2cce62f7008 是城市通，
     * 首页路径 pages/index/index（抓包 pageview 确认）。
     * 没声明明文 scheme 的话微信会提示打不开，这时只能退回微信首页。
     */
    private static final String WECHAT_PKG = "com.tencent.mm";
    private static final String CITYTONG_URI =
            "weixin://dl/business/?appid=wx624dc2cce62f7008&path=pages/index/index&env_version=release";
    private static final String ALIPAY_QR_URI = "alipays://platformapi/startapp?appId=200011235";
    /** 导出为 true 的备选入口：快捷乘车码（没开通支付方式时会显示支付方式列表）。 */
    private static final String TFT_QUICK =
            "com.chinarainbow.tft.mvp.ui.activity.QuickPaymentActivity";

    /** 发一个 VIEW intent；带包名失败就退回不带包名（selector 兜底）。 */
    private void viewUri(String uri, String pkg) {
        android.net.Uri u = android.net.Uri.parse(uri);
        try {
            Intent it = new Intent(Intent.ACTION_VIEW, u);
            if (pkg != null) it.setPackage(pkg);
            it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            activity.startActivity(it);
        } catch (Exception e) {
            Log.w(TAG, "深链打不开（带包名）：" + e.getMessage());
            Intent it = new Intent(Intent.ACTION_VIEW, u);
            it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            activity.startActivity(it);
        }
    }

    /**
     * 用 root（KernelSU / Magisk 的 su）跑一条命令。
     *
     * 只用来做一件事：am start 拉起 exported=false 的乘车码页。
     * 拿不到 root、用户在 KernelSU 里点了拒绝、或者授权弹窗迟迟没人点，
     * 都会在 timeoutMs 后返回 null —— 调用方必须能接受「不知道」。
     *
     * @return TRUE 命令成功、FALSE 明确失败、null 没有 root 或超时
     */
    private static Boolean runAsRoot(String cmd, int timeoutMs) {
        Process proc = null;
        try {
            final Process p = new ProcessBuilder("su", "-c", cmd)
                    .redirectErrorStream(true)
                    .start();
            proc = p;
            final StringBuilder out = new StringBuilder();
            Thread reader = new Thread(new Runnable() {
                @Override
                public void run() {
                    java.io.BufferedReader r = null;
                    try {
                        r = new java.io.BufferedReader(
                                new java.io.InputStreamReader(p.getInputStream()));
                        String line;
                        while ((line = r.readLine()) != null) {
                            out.append(line).append('\n');
                        }
                    } catch (Exception ignored) {
                        // 进程被杀，读不到就算了
                    } finally {
                        if (r != null) {
                            try { r.close(); } catch (Exception ignored) {}
                        }
                    }
                }
            });
            reader.setDaemon(true);
            reader.start();

            long deadline = System.currentTimeMillis() + timeoutMs;
            while (System.currentTimeMillis() < deadline) {
                try {
                    int code = p.exitValue();
                    try { reader.join(200); } catch (InterruptedException ignored) {}
                    String text = out.toString();
                    /* am start 成功打 "Starting:"；失败打 "Error"/"denied"/"Exception"。 */
                    boolean bad = text.contains("Error")
                            || text.contains("denied")
                            || text.contains("Exception")
                            || text.contains("not found");
                    return code == 0 && !bad;
                } catch (IllegalThreadStateException stillRunning) {
                    try { Thread.sleep(50); } catch (InterruptedException ie) { break; }
                }
            }
            return null;   /* 超时：多半是 root 授权弹窗还挂着 */
        } catch (Exception e) {
            return null;   /* 没有 su：非 root 机 */
        } finally {
            if (proc != null) {
                try { proc.destroy(); } catch (Exception ignored) {}
            }
        }
    }

    /**
     * 打开外部 App（当前用于「乘车码」跳天府通）。
     *
     * 天府通三级降级：
     * <ol>
     *   <li>root 的 am start 直启乘车码页 TftQrcodeActivity（导出的才是关键，它没导出）；</li>
     *   <li>没有 root 就用导出为 true 的 QuickPaymentActivity，落在「乘车码」页；</li>
     *   <li>再不行才退首页，用户自己点「乘车码」。</li>
     * </ol>
     * 其他包一律按首页启动。
     *
     * @param pkg 目标包名
     * @return {"ok":true,"codepage":true|false,"via":"root|exported|home"}
     *         或 {"ok":false,"error":"..."}
     */
    @JavascriptInterface
    public String openApp(String pkg) {
        JSONObject out = new JSONObject();
        try {
            if (pkg == null || pkg.trim().isEmpty()) {
                return out.put("ok", false).put("error", "缺少包名").toString();
            }
            final String target = pkg.trim();
            android.content.pm.PackageManager pm = activity.getPackageManager();
            Intent home = pm.getLaunchIntentForPackage(target);

            /* ---------- 天府通 ---------- */
            if (TFT_PKG.equals(target)) {
                /* ① 先用官方路由深链。WakeUpActivity 是导出的，App 自己再按
                      path 跳 TftQrcodeActivity，所以这条完全不需要 root、也不需要无障碍。 */
                try {
                    viewUri(TFT_QR_ROUTE, TFT_PKG);
                    Log.i(TAG, "走深链：" + TFT_QR_ROUTE);
                    return out.put("ok", true).put("codepage", true)
                            .put("via", "route").put("uri", TFT_QR_ROUTE).toString();
                } catch (Exception e) {
                    Log.w(TAG, "深链失败：" + e.getMessage());
                }

                /* ② 有 root 的话，直接 am start 更确定（可选增强，没有就跳过） */
                final String[] verdict = new String[1];
                Thread t = new Thread(new Runnable() {
                    @Override
                    public void run() {
                        Boolean ok = runAsRoot(
                                "am start -n " + TFT_PKG + "/" + TFT_QR, 3500);
                        verdict[0] = ok == null ? "unknown" : (ok ? "ok" : "fail");
                    }
                });
                t.setDaemon(true);
                t.start();
                try { t.join(4000); } catch (InterruptedException ignored) {}

                String v = verdict[0];
                Log.i(TAG, "乘车码 root 直启结果：" + v);
                if ("ok".equals(v)) {
                    return out.put("ok", true).put("codepage", true)
                            .put("activity", TFT_QR).put("via", "root").toString();
                }

                /* ③ 再退导出的快捷乘车码页 */
                try {
                    Intent quick = new Intent(Intent.ACTION_MAIN);
                    quick.setClassName(TFT_PKG, TFT_QUICK);
                    quick.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    quick.addFlags(Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
                    activity.startActivity(quick);
                    return out.put("ok", true).put("codepage", false)
                            .put("activity", TFT_QUICK).put("via", "exported")
                            .put("root", v).toString();
                } catch (Exception e) {
                    Log.w(TAG, "快捷乘车码页打不开：" + e.getMessage());
                }

                /* ④ 最后退首页 */
                if (home != null) {
                    home.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    activity.startActivity(home);
                    return out.put("ok", true).put("codepage", false)
                            .put("via", "home").toString();
                }
                return out.put("ok", false).put("error", "未安装该应用").toString();
            }

            /* ---------- 支付宝乘车码 ---------- */
            if (ALIPAY_PKG.equals(target)) {
                try {
                    viewUri(ALIPAY_QR_URI, ALIPAY_PKG);
                    return out.put("ok", true).put("codepage", true)
                            .put("via", "uri").put("uri", ALIPAY_QR_URI).toString();
                } catch (Exception e) {
                    Log.w(TAG, "支付宝乘车码深链失败：" + e.getMessage());
                }
                if (home != null) {
                    home.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    activity.startActivity(home);
                    return out.put("ok", true).put("codepage", false)
                            .put("via", "home").toString();
                }
                return out.put("ok", false).put("error", "未安装支付宝").toString();
            }

            /* ---------- 微信：城市通小程序乘车码 ---------- */
            if (WECHAT_PKG.equals(target)) {
                try {
                    viewUri(CITYTONG_URI, WECHAT_PKG);
                    return out.put("ok", true).put("codepage", true)
                            .put("via", "uri").put("uri", CITYTONG_URI).toString();
                } catch (Exception e) {
                    Log.w(TAG, "城市通小程序深链失败：" + e.getMessage());
                }
                if (home != null) {
                    home.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    activity.startActivity(home);
                    return out.put("ok", true).put("codepage", false)
                            .put("via", "home").toString();
                }
                return out.put("ok", false).put("error", "未安装微信").toString();
            }

            /* ---------- 其他包：直接首页 ---------- */
            if (home != null) {
                home.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                activity.startActivity(home);
                return out.put("ok", true).put("codepage", false).put("via", "home").toString();
            }
            return out.put("ok", false).put("error", "未安装该应用").toString();
        } catch (Exception e) {
            Log.w(TAG, "打开 App 失败：" + e.getMessage());
            try {
                return out.put("ok", false)
                        .put("error", e.getMessage() == null ? "打开失败" : e.getMessage()).toString();
            } catch (Exception ignored) {
                return "{\"ok\":false,\"error\":\"打开失败\"}";
            }
        }
    }

    /** 已安装的导航 App 列表（页面用它决定显示哪个导航按钮）。 */
    @JavascriptInterface
    public String navApps() {
        try {
            return navigator.list().toString();
        } catch (Exception e) {
            Log.w(TAG, "读取导航 App 失败：" + e.getMessage());
            return "{\"apps\":[],\"fallback\":true}";
        }
    }

    /**
     * 导航到某站。
     *
     * @param appId   目标 App（amap/baidu/tencent/google/…），空则自动挑一个
     * @param lat     站点纬度（WGS84）
     * @param lng     站点经度（WGS84）
     * @param name    终点名称
     * @param fromLat 我的位置纬度（WGS84，传 NaN 表示没有）
     * @param fromLng 我的位置经度（WGS84）
     */
    @JavascriptInterface
    public String navigate(String appId, double lat, double lng, String name,
                           double fromLat, double fromLng) {
        try {
            return navigator.navigate(appId, lat, lng, name, fromLat, fromLng).toString();
        } catch (Exception e) {
            Log.w(TAG, "导航失败：" + e.getMessage());
            try {
                return new JSONObject().put("ok", false)
                        .put("error", e.getMessage() == null ? "导航失败" : e.getMessage()).toString();
            } catch (Exception ignored) {
                return "{\"ok\":false,\"error\":\"导航失败\"}";
            }
        }
    }

    /** 明确坐标系的规划导航；坐标缺失时按名称交给地图搜索。 */
    @JavascriptInterface
    public String navigateTarget(String payload) {
        try {
            JSONObject args = new JSONObject(payload == null ? "{}" : payload);
            if (args.optBoolean("searchOnly", false))
                return navigator.searchPlace(args.optString("appId"), args.optString("query")).toString();
            return navigator.navigatePoint(args.optString("appId"), args.optDouble("lat"),
                    args.optDouble("lng"), args.optString("name"), args.optString("coordType", "wgs84"),
                    args.optDouble("fromLat", Double.NaN), args.optDouble("fromLng", Double.NaN)).toString();
        } catch (Exception e) {
            try { return new JSONObject().put("ok", false).put("error", String.valueOf(e.getMessage())).toString(); }
            catch (Exception ignored) { return "{\"ok\":false}"; }
        }
    }

    /** 同步拿「最后一次已知位置」，只用于界面先显示；要新定位请调 start("location")。 */
    @JavascriptInterface
    public String location() {
        try {
            if (!Locator.hasPermission(activity)) return "";
            android.location.LocationManager manager =
                    (android.location.LocationManager) activity.getSystemService(Context.LOCATION_SERVICE);
            if (manager == null) return "";
            android.location.Location best = null;
            java.util.List<String> providers = manager.getProviders(true);
            for (String provider : providers) {
                android.location.Location location = manager.getLastKnownLocation(provider);
                if (location == null) continue;
                if (best == null || location.getTime() > best.getTime()) best = location;
            }
            if (best == null) return "";
            return best.getLatitude() + "," + best.getLongitude();
        } catch (Exception e) {
            return "";
        }
    }

    private AmapBridge amap() {
        if (!amapChecked) {
            amapChecked = true;
            if (AmapBridge.available(activity)) {
                try { amap = new AmapBridge(activity); }
                catch (Throwable e) { Log.w(TAG, "高德桥初始化失败，回退原数据源", e); }
            }
        }
        return amap;
    }

    /** 逆地理兜底：系统 GeoCoder（部分 ROM 自带网络地理编码服务）。失败返回 null。 */
    private JSONObject systemReverseGeocode(double lat, double lng) {
        try {
            if (!android.location.Geocoder.isPresent()) return null;
            android.location.Geocoder gc =
                    new android.location.Geocoder(activity, java.util.Locale.CHINA);
            java.util.List<android.location.Address> list = gc.getFromLocation(lat, lng, 1);
            if (list == null || list.isEmpty()) return null;
            android.location.Address a = list.get(0);
            String admin = a.getAdminArea() == null ? "" : a.getAdminArea();
            String city = a.getLocality() == null ? "" : a.getLocality();
            String district = a.getSubLocality() == null ? "" : a.getSubLocality();
            String street = a.getThoroughfare() == null ? "" : a.getThoroughfare();
            String num = a.getSubThoroughfare() == null ? "" : a.getSubThoroughfare();
            String addr = admin + city + district + street + num;
            String name = a.getFeatureName() == null ? "" : a.getFeatureName();
            if (name.isEmpty()) name = street.isEmpty() ? addr : street + num;
            if (name.isEmpty() && addr.isEmpty()) return null;
            JSONObject out = new JSONObject();
            out.put("name", name);
            out.put("address", addr);
            out.put("street", a.getAddressLine(0) == null ? "" : a.getAddressLine(0));
            out.put("lat", lat);
            out.put("lng", lng);
            return out;
        } catch (Throwable e) {
            return null;
        }
    }

    /** mg2| 补充线路的详情/到站/站点状态/时刻表/矩阵：一律走掌上公交。 */
    private Object supplementDispatch(String method, JSONObject args, String lineId) throws Exception {
        MyGolbsClient sup = supplementClientFor(MyGolbsClient.supplementCity(lineId));
        if (sup == null) throw new IllegalArgumentException("补充线路所属城市缺失");
        if ("detail".equals(method)) return sup.lineDetail(lineId);
        if ("arrivals".equals(method)) return sup.arrivals(lineId, args.getJSONObject("station"));
        if ("stationStatus".equals(method)) {
            return new JSONObject().put("depDesc", "")
                    .put("buses", sup.arrivals(lineId, args.getJSONObject("station")));
        }
        if ("timetable".equals(method)) {
            JSONObject tt = sup.timetable(lineId);
            tt.put("lineId", lineId);
            return tt;
        }
        JSONObject out = sup.stationMatrix(lineId, args.optInt("fromOrder", 1), args.optInt("window", 10));
        JSONObject line = out.optJSONObject("line");
        if (line != null) line.put("lineId", lineId);
        out.put("source", "mygolbs");
        return out;
    }

    private Object dispatch(String method, JSONObject args) throws Exception {
        /* 按城市分流：掌上公交城市（mg-）走 MyGolbsClient，其余走车来了。
           两家输出 JSON 结构一致，页面无需感知数据源。 */
        final boolean mg = MyGolbsClient.isMine(cityIdOf(args));
        /* 西昌只有换乘规划（/search 实测可用），实时到站/线路目录都拿不到。
           其余方法一律如实报「不支持」，不能返回空数组冒充「这条线没车」。 */
        final boolean xc = XichangClient.isMine(cityIdOf(args));
        /* 车来了主源城市 + 掌上公交补充线路（mg2|城市全名|线路|方向）：
           详情/到站/站点状态/时刻表/矩阵统一在这里分流，和车来了/掌上公交路径互不影响。 */
        String supLine = args.optString("lineId", "");
        if (MyGolbsClient.isSupplementLine(supLine)
                && ("detail".equals(method) || "arrivals".equals(method)
                    || "stationStatus".equals(method) || "timetable".equals(method)
                    || "matrix".equals(method))) {
            return supplementDispatch(method, args, supLine);
        }
        if (xc && !"transit".equals(method) && !"nearby".equals(method)
                && !"detail".equals(method) && !"arrivals".equals(method)
                && !"stationStatus".equals(method)
                && !"matrix".equals(method)
                && !"city".equals(method) && !"citytable".equals(method)
                && !"location".equals(method) && !"permissions".equals(method)
                && !"synth".equals(method) && !"synthwav".equals(method)
                && !"appInfo".equals(method) && !"backend".equals(method)
                && !"navApps".equals(method)
                && !"metroTjArrivals".equals(method)
                && !"linePath".equals(method)
                && !"yibinTrains".equals(method) && !"yibinSites".equals(method)
                && !"walkRoute".equals(method)) {
            throw new IllegalArgumentException("西昌只支持附近实时车辆、线路详情和换乘规划");
        }
        switch (method) {
            case "lines": {
                if (mg) return mgClientFor(args).searchLines(args.optString("key"));
                JSONArray baseLines = clientFor(args).searchLines(args.optString("key"));
                try {
                    return mergeSupplementLines(args, baseLines);
                } catch (Throwable e) {
                    Log.w(TAG, "合并掌上公交补充线路失败，返回车来了原始结果", e);
                    return baseLines;
                }
            }
            case "stations":
                return mg ? mgClientFor(args).searchStations(args.optString("key"))
                          : clientFor(args).searchStations(args.optString("key"));
            case "pois": {
                /* 车来了优先：候选列表的多轮模糊搜索（searchPoisFuzzy）是按车来了
                   单次 3 条的行为调的，换成高德会一轮打 12 个请求。高德只做兜底。 */
                if (!mg) {
                    try {
                        JSONArray r = clientFor(args).searchPois(args.optString("key"));
                        if (r != null && r.length() > 0) return r;
                    } catch (Throwable e) { Log.w(TAG, "车来了POI失败，回退高德", e); }
                }
                AmapBridge am = amap();
                if (am != null) {
                    try {
                        JSONArray r = am.searchPois(args.optString("key"));
                        if (r != null && r.length() > 0) return r;
                    } catch (Throwable e) { Log.w(TAG, "高德POI失败", e); }
                }
                return new JSONArray();   // 掌上公交没有 POI 搜索
            }
            case "regeo": {
                /* 逆地理：坐标 → 地址（「我的位置」自动替换成真实地址） */
                AmapBridge am = amap();
                if (am != null) {
                    try {
                        JSONObject r = am.reverseGeocode(args.optDouble("lat", 0),
                                args.optDouble("lng", 0));
                        if (r != null && r.optString("name", "").length() > 0) return r;
                    } catch (Throwable e) { Log.w(TAG, "高德逆地理失败", e); }
                }
                JSONObject sys = systemReverseGeocode(args.optDouble("lat", 0),
                        args.optDouble("lng", 0));
                return sys != null ? sys : new JSONObject();
            }
            case "transit": {
                JSONObject from = args.optJSONObject("from");
                JSONObject dest = args.optJSONObject("dest");
                if (from == null || dest == null) throw new IllegalArgumentException("缺少起点或终点");
                if (xc) {
                    return xcClientFor(args).transit(
                            from.optDouble("lat"), from.optDouble("lng"), from.optString("name"),
                            dest.optDouble("lat"), dest.optDouble("lng"), dest.optString("name"),
                            args.optString("strategy", "0"));
                }
                if (mg) throw new IllegalArgumentException("该城市暂不支持跨城换乘规划");
                /* 车来了优先：换乘方案的公交段带 lineId，点一下能进线路详情；
                   高德方案的段没有 lineId，而且 RouteSearch 里城市写死「成都」，
                   外地会算错。高德只在车来了没结果时兜底。 */
                Exception firstErr = null;
                try {
                    boolean selectTime = args.optBoolean("isSelectTime", false);
                    long departureTime = args.optLong("departureTime", 0);
                    JSONObject r = clientFor(args).transit(
                            from.optDouble("lat"), from.optDouble("lng"), from.optString("name"),
                            dest.optDouble("lat"), dest.optDouble("lng"), dest.optString("name"),
                            args.optString("strategy", "0"), selectTime, departureTime,
                            from.optString("coordType", "wgs84"), dest.optString("coordType", "gcj02"));
                    if (r != null) return r;   // 空结果也原样给前端（显示「没查到方案」）
                } catch (Exception e) { firstErr = e; Log.w(TAG, "车来了规划失败，回退高德", e); }
                AmapBridge am = amap();
                if (am != null) {
                    try {
                        JSONObject r = am.transit(from.optDouble("lat"), from.optDouble("lng"), from.optString("name"),
                                dest.optDouble("lat"), dest.optDouble("lng"), dest.optString("name"));
                        if (r != null && r.optJSONArray("transits") != null && r.optJSONArray("transits").length() > 0) return r;
                    } catch (Throwable e) { Log.w(TAG, "高德规划失败", e); }
                }
                if (firstErr != null) throw firstErr;
                return new JSONObject();
            }
            case "walkRoute": {
                /* 应用内步行路线规划：高德搜索 SDK 算路，不调起任何第三方地图 App */
                AmapBridge am = amap();
                if (am == null) throw new IllegalArgumentException("当前未配置高德服务 key，无法在应用内规划路线");
                JSONObject out = am.walkRoute(args.optDouble("fromLat"), args.optDouble("fromLng"),
                        args.optDouble("destLat"), args.optDouble("destLng"));
                if (out == null) throw new IllegalArgumentException("步行路线规划失败");
                return out;
            }
            case "detail":
                if (xc) return xcClientFor(args).lineDetail(args.optString("lineId"));
                if (mg) return mgClientFor(args).lineDetail(args.optString("lineId"));
                {
                    String lineId = args.optString("lineId");
                    JSONObject cd = clientFor(args).lineDetail(lineId);
                    return fallbackDetailOrOriginal(cd, lineId, args);
                }
            case "linePath": {
                /* 地图道路几何：车来了 jxPath 为主，掌上公交/西昌或无 jxPath 的线用高德公交线路几何兜底 */
                String lineId = args.optString("lineId", "");
                JSONObject out = null;
                if (!xc && !mg && !MyGolbsClient.isSupplementLine(lineId)) {
                    try { out = clientFor(args).linePath(lineId); }
                    catch (Throwable e) { Log.w(TAG, "车来了线路几何失败，回退高德", e); }
                }
                JSONArray pts = out == null ? null : out.optJSONArray("points");
                if (pts == null || pts.length() < 2) {
                    AmapBridge am = amap();
                    if (am != null) {
                        try {
                            JSONObject geo = am.busLineGeometry(args.optString("cityName", ""),
                                    args.optString("lineName", ""), args.optString("startSn", ""),
                                    args.optString("endSn", ""));
                            if (geo != null && geo.optJSONArray("points") != null
                                    && geo.optJSONArray("points").length() >= 2) return geo;
                        } catch (Throwable e) { Log.w(TAG, "高德公交线路几何失败", e); }
                    }
                }
                if (out != null) return out;
                return new JSONObject().put("lineId", lineId).put("points", new JSONArray());
            }
            case "stationStatus":
                /* 站点完整状态：车辆 + 车来了的「上一班 N 分钟前过站」文案 */
                if (xc || mg) {
                    /* 这两个数据源没有 depDesc，用空串兜底，前端会退回自己算 */
                    return new org.json.JSONObject()
                            .put("depDesc", "")
                            .put("buses", xc
                                ? xcClientFor(args).arrivals(args.optString("lineId"), args.optJSONObject("station"))
                                : mgClientFor(args).arrivals(args.optString("lineId"), args.optJSONObject("station")));
                }
                {
                    String lineId = args.optString("lineId");
                    MgMatch match = fallbackMatchFor(args, lineId, null);
                    if (match != null) {
                        try {
                            return new org.json.JSONObject()
                                    .put("depDesc", "")
                                    .put("buses", fallbackClientFor(args).arrivals(
                                            match.lineId, args.optJSONObject("station")));
                        } catch (Exception ignored) {
                            /* 回退失败继续走车来了 */
                        }
                    }
                }
                return clientFor(args).stationStatus(args.optString("lineId"), args.getJSONObject("station"));
                            case "arrivals":
                if (xc) {
                    return xcClientFor(args).arrivals(args.optString("lineId"),
                            args.optJSONObject("station"));
                }
                                if (mg) return mgClientFor(args).arrivals(args.optString("lineId"), args.getJSONObject("station"));
                                {
                                    String lineId = args.optString("lineId");
                                    MgMatch match = fallbackMatchFor(args, lineId, null);
                                    if (match != null) {
                                        try {
                                            return fallbackClientFor(args).arrivals(
                                                    match.lineId, args.getJSONObject("station"));
                                        } catch (Exception ignored) {
                                            /* 映射失败就走车来了：不能因为补充源失败让整条线报错 */
                                        }
                                    }
                                    return clientFor(args).arrivals(lineId, args.getJSONObject("station"));
                                }
            case "timetable": {
                if (mg) return mgClientFor(args).timetable(args.optString("lineId"));
                String lineId = args.optString("lineId");
                JSONObject tt;
                try {
                    tt = clientFor(args).timetable(lineId);
                } catch (Exception e) {
                    /* 车来了根本没收录 C7 这类定制线路（搜索/详情都会失败）：
                       直接用掌上公交补时刻表，别把异常抛给页面。 */
                    Log.w(TAG, "车来了时刻表查询失败，尝试掌上公交：" + e.getMessage());
                    tt = new JSONObject().put("lineId", lineId).put("segments", new JSONArray());
                }
                JSONArray segs = tt.optJSONArray("segments");
                int segCount = segs == null ? 0 : segs.length();
                int timeCount = 0;
                if (segs != null) {
                    for (int si = 0; si < segs.length(); si++) {
                        JSONObject sg = segs.optJSONObject(si);
                        if (sg == null) continue;
                        JSONArray ts = sg.optJSONArray("times");
                        if (ts != null) timeCount += ts.length();
                    }
                }
                /* 只有 1~2 个零散历史班次（C7 只有「前日实际 18:29」）也算没有发车预测，
                   用掌上公交的完整计划/历史推算班次替换。 */
                if (timeCount >= 5) return tt;
                /* 车来了当天/昨日历史时刻表都没有：若这条线在掌上公交有同线路，
                   再用掌上公交的「计划时刻 / 历史推算班次」补一次。
                   时刻表是发车计划，不要求掌上公交此刻有实时车辆（fallbackMatchFor
                   只认 hasReal=1 的线路，会漏掉 C7 这种有历史推算班次的线路）。 */
                MgMatch match = findTimetableMgLine(args, lineId);
                if (match != null) {
                    try {
                        MyGolbsClient fmg = fallbackClientFor(args);
                        JSONObject mgTt = fmg.timetable(match.lineId);
                        JSONArray msegs = mgTt.optJSONArray("segments");
                        if (msegs != null && msegs.length() > 0) {
                            mgTt.put("lineId", lineId);
                            String key = fallbackKey(cityIdOf(args), lineId);
                            String display = fallbackLineNames.get(key);
                            if (display != null && !display.isEmpty()) mgTt.put("name", display);
                            if (!tt.optString("startSn", "").isEmpty()) mgTt.put("startSn", tt.optString("startSn"));
                            if (!tt.optString("endSn", "").isEmpty()) mgTt.put("endSn", tt.optString("endSn"));
                            String src = mgTt.optString("source", "");
                            mgTt.put("source", src.isEmpty() ? "掌上公交" : "掌上公交 · " + src);
                            return mgTt;
                        }
                    } catch (Exception e) {
                        Log.w(TAG, "掌上公交回退时刻表失败：" + e.getMessage());
                    }
                }
                return tt;
            }
            case "synth": {
                String base64 = speech.synthesizeBase64(args.optString("text"));
                return new JSONObject().put("base64", base64).put("bytes", base64.length());
            }
            case "synthwav": {
                String base64 = speech.synthesizeWavBase64(args.optString("text"));
                return new JSONObject().put("base64", base64).put("bytes", base64.length());
            }
            case "matrix":
                if (xc) return xcClientFor(args).stationMatrix(
                        args.optString("lineId"), args.optInt("fromOrder", 1), args.optInt("window", 10));
                if (mg) return mgClientFor(args).stationMatrix(
                        args.optString("lineId"), args.optInt("fromOrder", 1), args.optInt("window", 10));
                {
                    String lineId = args.optString("lineId");
                    MgMatch match = fallbackMatchFor(args, lineId, null);
                    if (match != null) {
                        try {
                            JSONObject out = fallbackClientFor(args).stationMatrix(
                                    match.lineId, args.optInt("fromOrder", 1), args.optInt("window", 10));
                            JSONObject line = out.optJSONObject("line");
                            if (line != null) {
                                line.put("lineId", lineId);
                                String display = fallbackLineNames.get(fallbackKey(cityIdOf(args), lineId));
                                if (display != null && !display.isEmpty()) line.put("name", display);
                            }
                            out.put("source", "mygolbs");
                            return out;
                        } catch (Exception e) {
                            Log.w(TAG, "掌上公交矩阵回退失败：" + e.getMessage());
                        }
                    }
                    return clientFor(args).stationMatrix(lineId, args.optInt("fromOrder", 1), args.optInt("window", 10));
                }
            case "nearbyPhysical":
                /* 附近物理站点（车来了 App 同款接口）：一次回全部附近站台，
                   用 physicalStId 区分同名的「招呼站」 */
                return clientFor(args).nearbyPhysical(args.optDouble("lat"), args.optDouble("lng"));
            case "nearby":
                if (xc) {
                    return xcClientFor(args).nearby(args.optDouble("lat"), args.optDouble("lng"),
                            args.optInt("limit", 5));
                }
                if (mg) return mgClientFor(args).nearby(args.optDouble("lat"), args.optDouble("lng"), args.optInt("limit", 5));
                {
                    JSONObject nb = clientFor(args).nearby(args.optDouble("lat"), args.optDouble("lng"), args.optInt("limit", 5));
                    try {
                        mergeNearbySupplement(args, nb);
                    } catch (Throwable e) {
                        Log.w(TAG, "合并掌上公交附近站线路失败", e);
                    }
                    return nb;
                }
            case "yibinTrains":
                return yibinArt.trains(args.optString("lineName", "T1线"));
            case "yibinSites":
                return yibinArt.stations();
            case "metroLimits":
                /* 车站限流：官方 H5 自己在用的公开接口，无需登录 */
                return metro.limitStations();
            case "metroNotices":
                return metro.stationNotices();
            case "metroTrains":
                /* 实时列车位置：整条线所有在途车 */
                return metro.trainLocations(args.optString("lineNo", "01"));
            case "metroNearby":
                /* 某站某方向的到站预测 */
                return metro.nearbyStation(args.optString("lineNo", "01"),
                        args.optString("direction", "01"),
                        args.optString("stationNo", ""));
            case "metroDistances":
                /* 站间距离（米），算车在两站之间的位置 */
                return metro.stationDistances(args.optString("lineNo", "01"));
            case "metroStationNames":
                /* 站号 → 站名映射：按站名取站号，避免站号链跳站导致错位 */
                return metro.stationNames(args.optString("lineNo", "01"));
            case "metroTjArrivals":
                /* 天津地铁实时到站：in 是高德抓包得到的加密查询串，按线路站点固定 */
                return tianjinMetro.arrivals(args.optString("in", ""));
            case "metroHfArrivals":
                /* 合肥轨道实时到站：官方 H5 同款 RSA 签名 */
                return hefeiMetro.arrivals(args.optString("stationNo", ""));
            case "metroHfStationDetail":
                /* 站点详情：经纬度/每方向首末班/出口/站区图（车站详情页同款接口） */
                return hefeiMetro.stationDetail(args.optString("stationNo", ""));
            case "metroHfNearbyBus":
                /* 附近公交站：站名 + 距离 + 公交线路名 */
                return hefeiMetro.nearbyBus(args.optString("stationNo", ""));
            case "location": {
                long timeout = args.optLong("timeout", 12000);
                Locator.Fix fix = Locator.current(activity, timeout);
                return Locator.toJson(fix);
            }
            case "permissions":
                return new JSONObject().put("location", Locator.hasPermission(activity));
            case "city": {
                JSONObject info = clientFor(args).assertCity(args.optDouble("lat"), args.optDouble("lng"));
                /* 车来了没覆盖的市州：德阳/广元/广安/甘孜/阿坝转掌上公交（mg-），
                   凉山转西昌（xc-，只有换乘）。 */
                boolean covered;
                try { covered = info.optBoolean("covered", true); }
                catch (Exception e) { covered = true; }
                if (!covered) {
                    String cityName = info.optString("city", "");
                    /* 凉山/西昌 → 西昌数据源（换乘规划可用，实时到站暂无） */
                    if (cityName.contains("凉山") || cityName.contains("西昌")) {
                        JSONObject out = new JSONObject();
                        out.put("cityId", XichangClient.CITY_ID);
                        out.put("city", "西昌");
                        out.put("covered", true);
                        out.put("source", "xichang");
                        out.put("transitOnly", true);
                        return out;
                    }
                    String mgId = MyGolbsClient.cityIdOfName(cityName);
                    /* 甘孜州车来了返回的名字可能是「甘孜藏族自治州」或「甘孜」 */
                    if (mgId.isEmpty() && cityName.contains("甘孜")) mgId = "mg-ganzi";
                    if (mgId.isEmpty() && cityName.contains("阿坝")) mgId = "mg-aba";
                    if (mgId.isEmpty() && cityName.contains("德阳")) mgId = "mg-deyang";
                    if (mgId.isEmpty() && cityName.contains("广元")) mgId = "mg-guangyuan";
                    if (mgId.isEmpty() && cityName.contains("广安")) mgId = "mg-guangan";
                    if (!mgId.isEmpty()) {
                        JSONObject out = new JSONObject();
                        out.put("cityId", mgId);
                        out.put("city", cityName);
                        out.put("covered", true);
                        out.put("source", "mygolbs");
                        return out;
                    }
                }
                return info;
            }
            case "citytable": {
                /* 全国城市：车来了全国表（type=all）+ 掌上公交全国表（CMD=101）合并。
                   两边都有 → 车来了主源（线路级缺实时再回退掌上公交）；
                   只有掌上公交 → mg-城市名 直连掌上公交；
                   两边都没有 → 不出现（定位到这类城市仍是「暂无实时数据」）。
                   精选节点（四川全省 + 已接城市）保留省份分组，排最前；
                   车来了动态城市按拼音首字母分组；掌上公交独有城市单独一组。 */
                JSONArray kept = new JSONArray();
                java.util.HashSet<String> seenIds = new java.util.HashSet<>();
                java.util.HashSet<String> seenNames = new java.util.HashSet<>();
                /* 只记「车来了确实有覆盖」的城市名（不含灰色占位）。
                   掌上公交的自治州名是全称（湘西土家族苗族自治州），后续要拿它
                   和车来了的简称（湘西）做前缀去重；灰色占位不能参与，否则会把
                   掌上公交里唯一可用的城市（甘孜、阿坝）误删。 */
                java.util.HashSet<String> chelaileNames = new java.util.HashSet<>();

                /* ① 车来了精选节点（带省份；covered=false 的旧占位按全国表处理） */
                JSONArray curated = ChelaileClient.cityTable();
                for (int i = 0; i < curated.length(); i++) {
                    JSONObject item = curated.optJSONObject(i);
                    if (item == null) continue;
                    String n = item.optString("name", "");
                    if (!item.optBoolean("covered", true)) {
                        /* 凉山：州府西昌有实时车辆（xc- 数据源），别显示灰条 */
                        if (n.contains("凉山")) {
                            JSONObject xcItem = new JSONObject();
                            xcItem.put("cityId", XichangClient.CITY_ID);
                            xcItem.put("name", "凉山");
                            xcItem.put("covered", true);
                            xcItem.put("source", "xichang");
                            xcItem.put("level", "city");
                            xcItem.put("transitOnly", true);
                            xcItem.put("note", "州府西昌 · 有实时车辆 · 无线路搜索");
                            kept.put(xcItem);
                            seenIds.add(XichangClient.CITY_ID);
                            seenNames.add("凉山");
                            continue;
                        }
                        /* 掌上公交全国表能覆盖的旧占位（德阳/广元/广安/甘孜/阿坝/眉山…）丢掉，
                           下面 ③ 会以 mg-城市名 重新出现 */
                        if (!MyGolbsClient.cityIdOfName(n).isEmpty()) continue;
                        /* 真的两边都没有的 → 保留灰条说明 */
                    }
                    kept.put(item);
                    seenIds.add(item.optString("cityId", ""));
                    seenNames.add(n);
                    if (item.optBoolean("covered", true)) chelaileNames.add(n);
                }

                /* ② 车来了全国动态城市（不在精选表里的），按拼音首字母分组 */
                JSONArray nat = ChelaileClient.allCities();
                for (int i = 0; i < nat.length(); i++) {
                    JSONObject c = nat.optJSONObject(i);
                    if (c == null) continue;
                    String id = c.optString("cityId", "");
                    String nm = c.optString("name", "");
                    if (id.isEmpty() || nm.isEmpty()) continue;
                    if (isCountyLevelName(nm)) continue;      /* 只要市级 */
                    if (seenIds.contains(id) || seenNames.contains(nm)) continue;
                    String py = c.optString("pinyin", "A");
                    String letter = py.isEmpty() ? "#" : py.substring(0, 1).toUpperCase();
                    JSONObject item = new JSONObject();
                    item.put("cityId", id);
                    item.put("name", nm);
                    item.put("group", letter);
                    item.put("province", letter);
                    item.put("level", "city");
                    item.put("source", "chelaile");
                    kept.put(item);
                    seenIds.add(id);
                    seenNames.add(nm);
                    chelaileNames.add(nm);
                }

                /* ③ 掌上公交全国城市（车来了没有的），id = mg-城市名 */
                JSONArray mgAll = MyGolbsClient.allCities();
                for (int i = 0; i < mgAll.length(); i++) {
                    String nm = mgAll.optString(i, "");
                    if (nm.isEmpty()) continue;
                    if (isCountyLevelName(nm)) continue;      /* 只要市级 */
                    if (nm.contains("凉山")) continue;        // 州级走西昌，别加灰条之外的行
                    /* 掌上公交的城市名常带尾巴：括号是运营商名（临沂市(公交)、
                       保定市(保运)），自治州写全称（湘西土家族苗族自治州、昌吉回族自治州）。
                       车来了只有「临沂」「保定」「湘西」「昌吉」。只按原样比对，会把
                       同一座城再补一张掌上公交卡 —— 本来车来了有数据，却显示成
                       掌上公交城市（用户要求重查的误判）。先去括号、脱「市」，
                       自治州/地区再看车来了有没有同名简称。 */
                    String plain = nm.replaceAll("[（(][^）)]*[）)]", "").trim();
                    String base = plain.endsWith("市") ? plain.substring(0, plain.length() - 1) : plain;
                    boolean dup = seenNames.contains(nm) || seenNames.contains(base);
                    if (!dup && (plain.endsWith("自治州") || plain.endsWith("州") || plain.endsWith("地区"))) {
                        /* 车来了的甘孜节点一条线路都没有（康定没数据），别拿前缀把
                           掌上公交甘孜藏族自治州删掉 —— 那是唯一能用的甘孜数据源。 */
                        if (!plain.startsWith("甘孜")) {
                            for (String cn : chelaileNames) {
                                if (cn.length() >= 2 && plain.startsWith(cn)) { dup = true; break; }
                            }
                        }
                    }
                    if (dup) continue;
                    JSONObject item = new JSONObject();
                    item.put("cityId", "mg-" + nm);
                    item.put("name", nm);
                    item.put("group", "掌上公交");
                    item.put("province", "掌上公交");
                    item.put("level", "city");
                    item.put("source", "mygolbs");
                    kept.put(item);
                    seenNames.add(nm);
                }

                /* ④ 西昌数据源 */
                JSONArray xcTable = XichangClient.cityTable();
                for (int i = 0; i < xcTable.length(); i++) kept.put(xcTable.opt(i));
                return kept;
            }
            default:
                throw new IllegalArgumentException("未知方法 " + method);
        }
    }
}
