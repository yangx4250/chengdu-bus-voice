package com.chengdu.bus;

import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;

/**
 * 掌上公交（mygolbs）数据源 —— 车来了没有覆盖城市（德阳/广元/广安/甘孜/阿坝）的补充。
 *
 * <p>接口比车来了简单：POST 表单到 {@code https://h5.mygolbs.com/ApiData.do}，
 * 无签名、无 token、无加密，直接返回 JSON。命门是 Origin 头必须是
 * {@code https://h5.mygolbs.com}（末尾无斜杠）——错了会返回一个 47 字节占位串，
 * 症状是「永远查不到」。</p>
 *
 * <p>本类输出与 {@link ChelaileClient} **完全一致的 JSON 结构**，这样页面 UI 一行都不用改：
 * 页面按 cityId 查询时，BusBridge 把 mygolbs 城市分流到这里，拿到的格式和车来了相同。</p>
 *
 * <p><b>坐标：掌上公交全程是 GCJ-02，本类对外统一转成 WGS84。</b>实测呼和浩特 18 路
 * 「糖厂西区」：用 GCJ 坐标调 CMD=106 距离 0 米，用 WGS 坐标会查到 500 米外的「西机务段」；
 * 站点坐标也一样（GCJ 的糖厂西区比 WGS 偏东约 570 米）。App 内定位（Locator）和车来了
 * 都是 WGS84，之前掌上公交坐标原样输出，详情页「离我最近」就会按偏 500 米的坐标去比，
 * 把隔壁站标成最近（用户截图：糖厂西区旁边标了西机务段）。</p>
 *
 * <p>常用 CMD：
 * <ul>
 *   <li>101 城市列表</li>
 *   <li>102 站点搜索（KEYWORD）</li>
 *   <li>103 线路站表（LINENAME + DIRECTION）→ 站序/坐标/首末班</li>
 *   <li>104 实时车辆 + 到站预测（LINENAME + DIRECTION + STATIONORDER）</li>
 *   <li>105 经过某站的线路（STATIONNAME）→ 含 neartext 到站文本、首末班</li>
 *   <li>106 附近站点（LAT + LNG）</li>
 *   <li>115 经过某站的线路 V2（STATIONNAME + MYLAT/MYLNG + ALL=1）</li>
 *   <li>119 城市线路目录（CITYNAME）</li>
 * </ul>
 */
public final class MyGolbsClient {

    private static final String API = "https://h5.mygolbs.com/ApiData.do";
    private static final String ORIGIN = "https://h5.mygolbs.com";
    private static final String UA =
            "Mozilla/5.0 (Linux; Android 12) AppleWebKit/537.36 (KHTML, like Gecko) "
                    + "Chrome/120 Mobile Safari/537.36";

    /** 掌上公交城市：cityId → 中文城市名（用作接口的 CITYNAME）。 */
    private static final String[][] CITIES = {
        {"mg-deyang", "德阳市"},
        {"mg-guangyuan", "广元市"},
        {"mg-guangan", "广安市"},
        {"mg-ganzi", "甘孜藏族自治州"},
        {"mg-aba", "阿坝藏族羌族自治州"},
    };

    /** 车来了主源城市里由掌上公交补出来的线路前缀：mg2|城市全名|线路名|方向。 */
    public static final String SUPPLEMENT_PREFIX = "mg2|";

    /** lineId 是不是「车来了主源城市 + 掌上公交补充」的合成线路。 */
    public static boolean isSupplementLine(String lineId) {
        return lineId != null && lineId.startsWith(SUPPLEMENT_PREFIX);
    }

    /** 取合成线路里的掌上公交城市全名（如「莆田市」）；不认识的返回空串。 */
    public static String supplementCity(String lineId) {
        if (!isSupplementLine(lineId)) return "";
        int a = SUPPLEMENT_PREFIX.length();
        int b = lineId.indexOf('|', a);
        return b > a ? lineId.substring(a, b) : "";
    }

    /** 合成线路 → 掌上公交客户端认识的「线路名|方向」。 */
    public static String supplementRaw(String lineId) {
        if (!isSupplementLine(lineId)) return lineId;
        int a = SUPPLEMENT_PREFIX.length();
        int b = lineId.indexOf('|', a);
        return b > 0 && b + 1 < lineId.length() ? lineId.substring(b + 1) : "";
    }

    /** 拼一条合成线路的 lineId。raw 是掌上公交的「线路名|方向」或纯线路名。 */
    public static String supplementLineId(String cityFullName, String raw) {
        return SUPPLEMENT_PREFIX + (cityFullName == null ? "" : cityFullName) + "|"
                + (raw == null ? "" : raw);
    }

    /** 单个方法入口统一剥掉合成前缀，内部始终按「线路名|方向」处理。 */
    private static String rawLineId(String lineId) {
        return isSupplementLine(lineId) ? supplementRaw(lineId) : lineId;
    }

    /** 城市名（可简称，如「莆田」）→ 掌上公交 CMD=101 里的全名（「莆田市」）；没有返回空串。 */
    public static String resolveFullCityName(String name) {
        if (name == null) return "";
        String key = name.trim();
        if (key.isEmpty()) return "";
        for (String[] c : CITIES) {
            if (c[1].equals(key) || c[1].replace("市", "").equals(key)) return c[1];
        }
        JSONArray all = allCities();
        String bare = key.endsWith("市") ? key.substring(0, key.length() - 1) : key;
        for (int i = 0; i < all.length(); i++) {
            String n = all.optString(i, "");
            if (n.equals(key) || n.replace("市", "").equals(bare)) return n;
        }
        return "";
    }

    /** cityId 是不是掌上公交的城市。 */
    public static boolean isMine(String cityId) {
        if (cityId == null) return false;
        return cityId.trim().startsWith("mg-");
    }

    /** cityId → 中文城市名；不认识返回空串。
     *  全国动态城市直接把城市名编码在 id 里（mg-眉山市），拆出来就是 CITYNAME。 */
    public static String cityNameOfId(String cityId) {
        if (cityId == null) return "";
        String id = cityId.trim();
        for (String[] c : CITIES) if (c[0].equals(id)) return c[1];
        if (id.startsWith("mg-") && id.length() > 3) return id.substring(3);
        return "";
    }

    /** 中文城市名 → cityId；不认识返回空串。
     *  精选表（川内 5 城）之外，查全国动态表（CMD=101），id = mg-城市名。 */
    public static String cityIdOfName(String name) {
        if (name == null) return "";
        String key = name.trim();
        for (String[] c : CITIES) {
            if (c[1].equals(key) || c[1].replace("市", "").equals(key)) return c[0];
        }
        JSONArray all = allCities();
        for (int i = 0; i < all.length(); i++) {
            String n = all.optString(i, "");
            if (n.equals(key) || n.replace("市", "").equals(key)) return "mg-" + n;
        }
        return "";
    }

    private static volatile JSONArray allCitiesCache;
    private static volatile long allCitiesAt;

    /** 掌上公交全国支持城市（CMD=101，缓存 1 天）；返回城市名数组。 */
    public static JSONArray allCities() {
        JSONArray cache = allCitiesCache;
        if (cache != null && System.currentTimeMillis() - allCitiesAt < 86400000L) return cache;
        try {
            JSONObject root = cmd(new JSONObject().put("CMD", "101"));
            JSONArray list = root.optJSONArray("data");
            JSONArray out = new JSONArray();
            if (list != null) {
                for (int i = 0; i < list.length(); i++) {
                    JSONObject c = list.optJSONObject(i);
                    String n = c == null ? "" : c.optString("cityname", "").trim();
                    if (!n.isEmpty()) out.put(n);
                }
            }
            if (out.length() > 0) {
                allCitiesCache = out;
                allCitiesAt = System.currentTimeMillis();
                return out;
            }
        } catch (Exception ignored) {
        }
        return cache == null ? new JSONArray() : cache;
    }

    /** 掌上公交城市表（给前端城市选择器）。 */
    public static JSONArray cityTable() {
        JSONArray out = new JSONArray();
        try {
            for (String[] c : CITIES) {
                JSONObject item = new JSONObject();
                item.put("cityId", c[0]);
                item.put("name", c[1].replace("市", "").replace("藏族自治州", ""));
                item.put("group", c[0].contains("ganzi") || c[0].contains("aba") ? "川西" : "川北");
                item.put("province", "四川");
                item.put("level", "city");
                item.put("source", "mygolbs");
                out.put(item);
            }
        } catch (Exception ignored) {
        }
        return out;
    }

    private final String cityId;
    private final String cityName;
    private volatile JSONArray dirCache;
    private volatile long dirCacheAt;
    /** 站名 → 经过线路名数组（12 小时）：车来了主源城市补站内线路用，只存静态线名。 */
    private final java.util.concurrent.ConcurrentHashMap<String, JSONArray> stationNames = new java.util.concurrent.ConcurrentHashMap<>();
    private final java.util.concurrent.ConcurrentHashMap<String, Long> stationNamesAt = new java.util.concurrent.ConcurrentHashMap<>();

    public MyGolbsClient(String cityId) {
        this.cityId = cityId;
        String n = cityNameOfId(cityId);
        this.cityName = n.isEmpty() ? cityId : n;
    }

    /** 指定城市名（武汉等城市仍使用车来了主源，只在缺实时时回退到这个客户端）。 */
    public MyGolbsClient(String cityId, String cityName) {
        this.cityId = cityId == null ? "" : cityId;
        this.cityName = cityName == null ? "" : cityName;
    }

    public String cityId() { return cityId; }
    public String cityName() { return cityName; }

    /** 发一个 CMD 请求，返回整个 JSON。 */
    private static JSONObject cmd(JSONObject params) throws Exception {
        StringBuilder body = new StringBuilder();
        java.util.Iterator<String> keys = params.keys();
        while (keys.hasNext()) {
            String k = keys.next();
            if (body.length() > 0) body.append('&');
            body.append(URLEncoder.encode(k, "UTF-8")).append('=')
                    .append(URLEncoder.encode(String.valueOf(params.opt(k)), "UTF-8"));
        }
        HttpURLConnection conn = (HttpURLConnection) new URL(API).openConnection();
        try {
            conn.setRequestMethod("POST");
            conn.setDoOutput(true);
            conn.setConnectTimeout(12000);
            conn.setReadTimeout(18000);
            conn.setRequestProperty("User-Agent", UA);
            conn.setRequestProperty("Origin", ORIGIN);           // 命门：末尾不能有斜杠
            conn.setRequestProperty("Referer", ORIGIN + "/");
            conn.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");
            conn.setRequestProperty("Accept", "application/json, text/plain, */*");
            conn.getOutputStream().write(body.toString().getBytes(StandardCharsets.UTF_8));
            int code = conn.getResponseCode();
            InputStream in = code >= 400 ? conn.getErrorStream() : conn.getInputStream();
            if (in == null) throw new ApiException("HTTP " + code);
            ByteArrayOutputStream buf = new ByteArrayOutputStream();
            byte[] chunk = new byte[8192];
            int n;
            while ((n = in.read(chunk)) > 0) buf.write(chunk, 0, n);
            in.close();
            String text = new String(buf.toByteArray(), StandardCharsets.UTF_8);
            JSONObject json = new JSONObject(text);
            if (String.valueOf(json.opt("status")).equals("1")) return json;
            throw new ApiException(json.optString("msg", "接口返回失败"));
        } finally {
            conn.disconnect();
        }
    }

    private JSONObject base(String cmd) throws Exception {
        JSONObject p = new JSONObject();
        p.put("CMD", cmd);
        p.put("CITYNAME", cityName);
        return p;
    }

    /** 城市完整线路目录（CMD=119，缓存 10 分钟；一城通常 100~2500 条）。 */
    private JSONArray directory() throws Exception {
        JSONArray cached = dirCache;
        if (cached != null && System.currentTimeMillis() - dirCacheAt < 600000) return cached;
        /* 补线路会在首页附近站并发触发多个 119 目录请求：串行化避免重复拉大目录。 */
        synchronized (this) {
            cached = dirCache;
            if (cached != null && System.currentTimeMillis() - dirCacheAt < 600000) return cached;
            JSONObject p = base("119");
            JSONObject data = cmd(p);
            JSONArray lines = data.optJSONArray("buslines");
            if (lines == null) lines = new JSONArray();
            dirCache = lines;
            dirCacheAt = System.currentTimeMillis();
            return lines;
        }
    }

    /** 线路名归一：全角转半角、大写、去空白、去末尾「路」。 */
    private static String lineKey(String name) {
        String x = java.text.Normalizer.normalize(name == null ? "" : name,
                        java.text.Normalizer.Form.NFKC)
                .toUpperCase(java.util.Locale.ROOT).replaceAll("\\s+", "");
        if (x.endsWith("路")) x = x.substring(0, x.length() - 1);
        return x;
    }

    /**
     * 按线路号前缀查目录：只收线路名归一化后以 prefix 开头的线路（6 → 6/61/601…）。
     * 车来了主源城市补缺失线路用：搜「6」不该把 96/216 也带进来。
     * 返回结构与 searchLines 相同（lineId = 线路名|方向），limit 控制上限。
     */
    public JSONArray searchLinesStarting(String prefix, int limit) throws Exception {
        JSONArray lines = directory();
        JSONArray out = new JSONArray();
        String want = lineKey(prefix);
        if (want.isEmpty()) return out;
        java.util.Set<String> seen = new java.util.HashSet<>();
        for (int i = 0; i < lines.length(); i++) {
            JSONObject line = lines.optJSONObject(i);
            if (line == null) continue;
            String name = line.optString("lineName", "");
            if (name.isEmpty()) continue;
            if (!lineKey(name).startsWith(want)) continue;
            int dir = "2".equals(line.optString("upperOrDown")) ? 1 : 0;
            String key = name + "|" + dir;
            if (!seen.add(key)) continue;
            JSONObject item = new JSONObject();
            item.put("lineId", name + "|" + dir);
            item.put("name", name);
            item.put("direction", dir);
            item.put("startSn", line.optString("from", ""));
            item.put("endSn", line.optString("to", ""));
            item.put("firstTime", line.optString("beginTime", ""));
            item.put("lastTime", line.optString("endTime", ""));
            out.put(item);
            if (limit > 0 && out.length() >= limit) break;
        }
        return out;
    }

    /** 线路搜索：城市线路目录里筛 lineName 含关键字的（掌上公交没有 key 搜索接口）。 */
    public JSONArray searchLines(String keyword) throws Exception {
        return searchLines(keyword, 30);
    }

    /**
     * 线路搜索（可指定上限）。车来了无实时线路回退映射时需要全量候选
     * （成都目录 2500+ 条，关键字「1」命中几百条，不能截断 30）。
     */
    public JSONArray searchLines(String keyword, int limit) throws Exception {
        JSONArray lines = directory();
        JSONArray out = new JSONArray();
        String kw = keyword == null ? "" : keyword.trim();
        /* 同名线路上下行各一条，按 lineName + direction 去重 */
        java.util.Set<String> seen = new java.util.HashSet<>();
        for (int i = 0; i < lines.length(); i++) {
            JSONObject line = lines.optJSONObject(i);
            if (line == null) continue;
            String name = line.optString("lineName", "");
            if (name.isEmpty()) continue;
            if (!kw.isEmpty() && !name.contains(kw)) continue;
            int dir = "2".equals(line.optString("upperOrDown")) ? 1 : 0;
            String key = name + "|" + dir;
            if (!seen.add(key)) continue;
            JSONObject item = new JSONObject();
            /* lineId 带方向后缀：上下行必须是不同的 id，否则页面换向时
               dir.lineId === lv.lineId 恒成立，所有方向都被当成当前方向、点不动。
               detail/arrivals 已支持解析「线路名|方向」。 */
            item.put("lineId", name + "|" + dir);
            item.put("name", name);
            item.put("direction", dir);
            item.put("startSn", line.optString("from", ""));
            item.put("endSn", line.optString("to", ""));
            item.put("firstTime", line.optString("beginTime", ""));
            item.put("lastTime", line.optString("endTime", ""));
            out.put(item);
            if (limit > 0 && out.length() >= limit) break;
        }
        return out;
    }

    /**
     * 单个站名的经过线路（CMD=105），返回 {lineNameList:[], arrivals:[]}。
     * 用于车来了主源城市的首页附近站合并掌上公交独有线路（莆田/仙游等）：
     * 车来了目录里没有的线路（601、602…）靠它补进站点卡片。
     */
    public JSONObject stationLines(String stationName) throws Exception {
        JSONObject out = new JSONObject();
        JSONArray names = new JSONArray();
        JSONArray arrs = new JSONArray();
        String sn = stationName == null ? "" : stationName.trim();
        if (sn.isEmpty()) {
            out.put("lineNameList", names);
            out.put("arrivals", arrs);
            return out;
        }
        JSONObject data = cmd(byStation("105", sn));
        JSONArray la = data.optJSONArray("data");
        if (la != null) {
            java.util.Set<String> dedup = new java.util.HashSet<>();
            for (int k = 0; k < la.length(); k++) {
                JSONObject line = la.optJSONObject(k);
                if (line == null) continue;
                String lineName = line.optString("lineName", "");
                if (lineName.isEmpty()) continue;
                if (dedup.add(lineName)) names.put(lineName);
                JSONObject arr = new JSONObject();
                arr.put("stationId", sn);
                arr.put("stationName", sn);
                arr.put("stationOrder", line.optInt("stationOrder", 0));
                int d = "2".equals(line.optString("upperOrDown")) ? 1 : 0;
                arr.put("lineId", lineName + "|" + d);
                arr.put("lineName", lineName);
                arr.put("firstTime", line.optString("beginTime", ""));
                arr.put("lastTime", line.optString("endTime", ""));
                arr.put("toward", line.optString("to", ""));
                String nearText = line.optString("neartext", "");
                int eta = parseEta(nearText);
                int away = parseAway(nearText);
                /* 未知就留 null：前端 Number(null)===0，写 0 会被当成到站 */
                arr.put("stationsAway", away >= 0 ? away : JSONObject.NULL);
                arr.put("etaSeconds", eta > 0 ? eta : JSONObject.NULL);
                arr.put("arrived", nearText.contains("即将到站") || away == 0);
                arrs.put(arr);
            }
        }
        out.put("lineNameList", names);
        out.put("arrivals", arrs);
        return out;
    }

    /** 附近站名 + 距离（CMD=106，最多 limit 个）：给附近站补线路做同名且同位置的校验。 */
    public JSONArray nearbyStations(double lat, double lng, int limit) throws Exception {
        JSONObject p = base("106");
        double[] gcj = Geo.wgsToGcj(lat, lng);
        p.put("LAT", String.valueOf(gcj[0]));
        p.put("LNG", String.valueOf(gcj[1]));
        JSONObject data = cmd(p);
        JSONArray near = data.optJSONArray("data");
        JSONArray out = new JSONArray();
        if (near == null) return out;
        int count = Math.min(near.length(), limit > 0 ? limit : 20);
        for (int i = 0; i < count; i++) {
            JSONObject st = near.optJSONObject(i);
            if (st == null) continue;
            String name = st.optString("name", "");
            if (name.isEmpty()) continue;
            JSONObject item = new JSONObject();
            item.put("name", name);
            item.put("distanceMeters", st.optInt("dis", -1));
            out.put(item);
        }
        return out;
    }

    /** 站名的经过线路名（CMD=105，缓存 12 小时；只返回线路名，不含到站）。 */
    public JSONArray stationLineNames(String stationName) throws Exception {
        String sn = stationName == null ? "" : stationName.trim();
        if (sn.isEmpty()) return new JSONArray();
        JSONArray cached = stationNames.get(sn);
        Long at = stationNamesAt.get(sn);
        if (cached != null && at != null && System.currentTimeMillis() - at < 43200000L) return cached;
        JSONObject data = cmd(byStation("105", sn));
        JSONArray la = data.optJSONArray("data");
        JSONArray names = new JSONArray();
        java.util.Set<String> dedup = new java.util.HashSet<>();
        if (la != null) {
            for (int i = 0; i < la.length(); i++) {
                JSONObject line = la.optJSONObject(i);
                if (line == null) continue;
                String lineName = line.optString("lineName", "");
                if (lineName.isEmpty()) continue;
                if (dedup.add(lineName)) names.put(lineName);
            }
        }
        if (names.length() > 0) {
            stationNames.put(sn, names);
            stationNamesAt.put(sn, System.currentTimeMillis());
        }
        return names;
    }

    /** 站点搜索：CMD=102。 */
    public JSONArray searchStations(String keyword) throws Exception {
        JSONObject p = base("102");
        p.put("KEYWORD", keyword == null ? "" : keyword);
        JSONObject data = cmd(p);
        JSONArray sts = data.optJSONArray("data");
        /* 天津等城市把站名搜索结果放在 busstations，旧字段 data 为空。 */
        if (sts == null) sts = data.optJSONArray("busstations");
        JSONArray out = new JSONArray();
        if (sts == null) return out;
        for (int i = 0; i < sts.length(); i++) {
            JSONObject st = sts.optJSONObject(i);
            if (st == null) continue;
            String name = st.optString("stationName", st.optString("name", ""));
            if (name.isEmpty()) continue;
            JSONObject item = new JSONObject();
            item.put("stationId", st.optString("stationID", name));
            item.put("name", name);
            /* GCJ-02 → WGS84（对外统一 WGS，见类注释） */
            double[] wgs = Geo.gcjToWgs(st.optDouble("lat", st.optDouble("station_lat", 0)),
                    st.optDouble("lon", st.optDouble("lng", st.optDouble("station_lon", 0))));
            item.put("lat", wgs[0]);
            item.put("lng", wgs[1]);
            item.put("distance", st.optDouble("dis", st.optDouble("distance", 0)));
            out.put(item);
        }
        return out;
    }

    /**
     * 附近站点 + 每条线路最近一辆车的到站。
     * 先用 CMD=106 按坐标拿附近站点，再对每个站点用 CMD=105 拿经过的线路与到站文本。
     */
    /** 到站时间整体延后 15 秒（与 ChelaileClient 一致，只给正数加）。 */

    public JSONObject nearby(double lat, double lng, int limit) throws Exception {
        JSONObject p = base("106");
        /* 入口是 WGS84（App 定位），掌上公交要求 GCJ-02：
           不转的话 106 查出来的「附近站」整体偏 500 米（纯掌上公交城市首页也中招）。 */
        double[] gcj = Geo.wgsToGcj(lat, lng);
        p.put("LAT", String.valueOf(gcj[0]));
        p.put("LNG", String.valueOf(gcj[1]));
        JSONObject data = cmd(p);
        JSONArray near = data.optJSONArray("data");
        JSONArray stops = new JSONArray();
        JSONArray allArrivals = new JSONArray();
        if (near == null) {
            JSONObject out = new JSONObject();
            out.put("stops", stops);
            out.put("allArrivals", allArrivals);
            return out;
        }
        int count = Math.min(near.length(), limit);
        for (int i = 0; i < count; i++) {
            JSONObject st = near.optJSONObject(i);
            if (st == null) continue;
            String name = st.optString("name", "");
            JSONObject stop = new JSONObject();
            stop.put("stationId", name);
            stop.put("name", name);
            stop.put("distanceMeters", st.optInt("dis", 0));
            double sla = st.optDouble("lat", 0), slo = st.optDouble("lon", 0);
            /* 返回的站点坐标是 GCJ-02，转成 WGS84 再交给前端（见类注释） */
            double[] stopWgs = Geo.gcjToWgs(sla, slo);
            stop.put("lat", stopWgs[0]);
            stop.put("lng", stopWgs[1]);
            JSONArray names = new JSONArray();
            JSONArray own = new JSONArray();
            try {
                JSONObject lines = cmd(byStation("105", name));
                JSONArray la = lines.optJSONArray("data");
                if (la != null) {
                    java.util.Set<String> dedup = new java.util.HashSet<>();
                    for (int k = 0; k < la.length(); k++) {
                        JSONObject line = la.optJSONObject(k);
                        if (line == null) continue;
                        String lineName = line.optString("lineName", "");
                        if (lineName.isEmpty()) continue;
                        if (dedup.add(lineName)) names.put(lineName);
                        JSONObject arr = new JSONObject();
                        arr.put("stationId", name);
                        arr.put("stationName", name);
                        arr.put("stationOrder", line.optInt("stationOrder", 0));
                        int d = "2".equals(line.optString("upperOrDown")) ? 1 : 0;
                        arr.put("lineId", lineName + "|" + d);
                        arr.put("lineName", lineName);
                        arr.put("firstTime", line.optString("beginTime", ""));
                        arr.put("lastTime", line.optString("endTime", ""));
                        arr.put("toward", line.optString("to", ""));
                        /* neartext 形如「即将到站 [开往 xxx]」/「3站 5分钟」 */
                        String nearText = line.optString("neartext", "");
                        int eta = parseEta(nearText);
                        int away = parseAway(nearText);
                        /* 未知就留 null：前端 Number(null)===0，写 0 会被当成到站 */
                        arr.put("stationsAway", away >= 0 ? away : JSONObject.NULL);
                        arr.put("etaSeconds", eta > 0 ? eta : JSONObject.NULL);
                        arr.put("arrived", nearText.contains("即将到站") || away == 0);
                        own.put(arr);
                        allArrivals.put(arr);
                    }
                }
            } catch (Exception ignored) {
                // 单个站点的线路查询失败不影响其它站点
            }
            stop.put("arrivals", own);
            stop.put("lineNameList", names);
            stops.put(stop);
        }
        JSONObject out = new JSONObject();
        out.put("stops", stops);
        out.put("allArrivals", allArrivals);
        return out;
    }

    /** 线路详情：CMD=103 站表，映射成和车来了 lineDetail 相同的结构。 */
    public JSONObject lineDetail(String lineId) throws Exception {
        /* lineId 里可能带方向后缀（"2路|1"），拆开 */
        String originalLineId = lineId;
        lineId = rawLineId(lineId);
        String name = lineId;
        int dir = 0;
        int bar = lineId.indexOf('|');
        if (bar > 0) {
            name = lineId.substring(0, bar);
            try { dir = Integer.parseInt(lineId.substring(bar + 1)); } catch (Exception ignored) {}
        }
        JSONObject p = base("103");
        p.put("LINENAME", name);
        p.put("DIRECTION", String.valueOf(dir == 1 ? 2 : 1));
        JSONObject data = cmd(p);
        JSONArray sts = data.optJSONArray("data");
        JSONArray outStations = new JSONArray();
        boolean loop = data.optInt("loopType", 0) == 1;
        int loopLen = sts == null ? 0 : sts.length();
        if (sts != null) {
            for (int i = 0; i < sts.length(); i++) {
                JSONObject st = sts.optJSONObject(i);
                if (st == null) continue;
                JSONObject item = new JSONObject();
                int order = st.optInt("stationOrder", i + 1);
                item.put("stationId", st.optString("stationName", String.valueOf(order)));
                item.put("order", order);
                item.put("rawOrder", order);
                item.put("name", st.optString("stationName", st.optString("showName", "")));
                /* GCJ-02 → WGS84：前端 nearestStation 拿它跟 WGS 定位比距离，
                   不转会把隔壁站标成「离我最近」（呼和浩特 18 路截图）。 */
                double[] stWgs = Geo.gcjToWgs(st.optDouble("station_lat", 0),
                        st.optDouble("station_lon", 0));
                item.put("lat", stWgs[0]);
                item.put("lng", stWgs[1]);
                item.put("suspended", false);
                item.put("specialLabel", "");
                item.put("specialNote", "");
                item.put("loop", loop);
                item.put("loopLen", loopLen);
                outStations.put(item);
            }
        }
        /* 首末班在 firstLast[] 里：广元的 beginTime/endTime 恒为空字符串，
           只读它们两个方向都会显示「首末班未知」（用户截图）。 */
        String first = data.optString("beginTime", "");
        String last = data.optString("endTime", "");
        JSONArray firstLast = data.optJSONArray("firstLast");
        if (firstLast != null && firstLast.length() > 0) {
            JSONObject fl = firstLast.optJSONObject(0);
            if (fl != null) {
                if (first.trim().isEmpty()) first = fl.optString("first", "");
                if (last.trim().isEmpty()) last = fl.optString("last", "");
            }
        }
        JSONObject out = new JSONObject();
        out.put("lineId", originalLineId != null ? originalLineId : lineId);
        out.put("name", data.optString("routeName", name));
        out.put("routeId", data.optString("routeId", ""));
        out.put("direction", dir);
        out.put("startSn", outStations.length() > 0 ? outStations.optJSONObject(0).optString("name") : "");
        out.put("endSn", outStations.length() > 0 ? outStations.optJSONObject(outStations.length() - 1).optString("name") : "");
        out.put("firstTime", first);
        out.put("lastTime", last);
        out.put("price", data.optString("commonts", ""));
        out.put("depDesc", "");
        out.put("depIntervalM", -1);
        out.put("departLeft", 0);
        out.put("departRight", 0);
        out.put("intervalLeft", -1);
        out.put("intervalRight", -1);
        out.put("preArrivalTime", data.optString("planTime", ""));
        out.put("stations", outStations);
        return out;
    }

    /**
     * 掌上公交路况：CMD=104 的 speedlist（站间速度/颜色）与 dislist（站间距离）。
     * 转成和车来了 roads 完全一致的格式：roads[i] = 第 i 站到第 i+1 站的分段数组，
     * 每段 {TPC, TVL, mile}。TVL 1 畅通（green）/ 2 缓行（orange）/ 3 拥堵（red）/ 4 非常拥堵。
     * 掌上公交 speedlist 长度 = 站数 - 1，顺序对应 1→2、2→3…，
     * 与站名条逐站连线和大地图线路着色一一对应。
     */
    public JSONArray roads(String lineId) throws Exception {
        JSONArray out = new JSONArray();
        lineId = rawLineId(lineId);
        String name = lineId;
        int dir = 0;
        int bar = lineId == null ? -1 : lineId.indexOf('|');
        if (bar > 0) {
            try { dir = Integer.parseInt(lineId.substring(bar + 1)); } catch (Exception ignored) {}
            name = lineId.substring(0, bar);
        }
        JSONObject p = base("104");
        p.put("LINENAME", name);
        p.put("DIRECTION", String.valueOf(dir == 1 ? 2 : 1));
        p.put("STATIONORDER", "1");
        JSONObject data;
        try { data = cmd(p); } catch (Exception e) { return out; }
        JSONArray speeds = data.optJSONArray("speedlist");
        JSONArray dists = data.optJSONArray("dislist");
        if (speeds == null || speeds.length() == 0) return out;
        for (int i = 0; i < speeds.length(); i++) {
            JSONObject sp = speeds.optJSONObject(i);
            String co = sp == null ? "" : sp.optString("co", "");
            int tvl;
            if ("red".equalsIgnoreCase(co)) tvl = 3;
            else if ("orange".equalsIgnoreCase(co)) tvl = 2;
            else if ("green".equalsIgnoreCase(co)) tvl = 1;
            else tvl = 0;
            double mile = 0;
            if (dists != null && i < dists.length()) {
                JSONObject dd = dists.optJSONObject(i);
                if (dd != null) {
                    try { mile = dd.optDouble("d", 0) / 1000.0; } catch (Exception ignored) {}
                }
            }
            JSONObject piece = new JSONObject();
            piece.put("TPC", 1);
            piece.put("TVL", tvl);
            piece.put("mile", mile);
            piece.put("specialType", 0);
            JSONArray seg = new JSONArray();
            seg.put(piece);
            out.put(seg);
        }
        return out;
    }

    /** CMD=207：首站发车时刻表。需要先用 CMD=103 拿 routeId。 */
    public JSONObject timetable(String lineId) throws Exception {
        lineId = rawLineId(lineId);
        String name = lineId;
        int dir = 0;
        int bar = lineId == null ? -1 : lineId.indexOf('|');
        if (bar > 0) {
            name = lineId.substring(0, bar);
            try { dir = Integer.parseInt(lineId.substring(bar + 1)); } catch (Exception ignored) {}
        }
        JSONObject detail = lineDetail(lineId);
        String routeId = detail.optString("routeId", "");
        JSONObject out = new JSONObject();
        out.put("lineId", detail.optString("lineId", lineId));
        out.put("name", detail.optString("name", name));
        out.put("startSn", detail.optString("startSn", ""));
        out.put("endSn", detail.optString("endSn", ""));
        out.put("direction", dir);
        JSONArray segments = new JSONArray();
        String title = "";
        String tip = "该线路暂不提供首站发车时刻表";
        String source = "";
        if (!routeId.isEmpty()) {
            JSONObject p = base("207");
            p.put("DIRECTION", dir == 1 ? "2" : "1");
            p.put("ROUTEID", routeId);
            p.put("CITYKEY", "");
            JSONObject data = cmd(p);
            boolean planned = "1".equals(data.optString("special", "0"));
            title = planned ? "计划发车时刻" : "历史推算班次";
            source = planned ? "计划时刻" : "历史推算";
            tip = planned ? "本时刻表为计划发车时间，可能临时调整，仅供参考"
                    : "本时刻表数据根据历史数据计算得出，仅供参考";
            JSONArray groups = data.optJSONArray("list");
            if (groups != null) {
                for (int i = 0; i < groups.length(); i++) {
                    JSONObject g = groups.optJSONObject(i);
                    if (g == null) continue;
                    String group = g.optString("group", "");
                    String from = group, to = "";
                    int sep = group.indexOf('~');
                    if (sep < 0) sep = group.indexOf('～');
                    if (sep >= 0) {
                        from = group.substring(0, sep);
                        to = group.substring(sep + 1);
                    }
                    int peak = g.optInt("peak", 0);
                    String label = peak == 1 ? "早高峰" : (peak == 2 ? "晚高峰" : "");
                    JSONArray rawTimes = g.optJSONArray("times");
                    java.util.TreeSet<String> sorted = new java.util.TreeSet<>();
                    if (rawTimes != null) {
                        for (int k = 0; k < rawTimes.length(); k++) {
                            JSONObject t = rawTimes.optJSONObject(k);
                            if (t == null || t.optInt("isDelete", 0) == 1) continue;
                            String clock = normalizeClock(t.optString("time", ""));
                            if (!clock.isEmpty()) sorted.add(clock);
                        }
                    }
                    if (sorted.isEmpty() && from.trim().isEmpty() && label.isEmpty()) continue;
                    JSONArray times = new JSONArray();
                    for (String clock : sorted) times.put(clock);
                    JSONObject item = new JSONObject();
                    item.put("from", from.trim());
                    item.put("to", to.trim());
                    item.put("interval", label);
                    item.put("times", times);
                    segments.put(item);
                }
            }
            if (segments.length() == 0) tip = "该线路暂不提供首站发车时刻表";
        }
        out.put("mode", segments.length() > 0 ? "scheduled" : "none");
        out.put("source", source);
        out.put("title", title);
        out.put("tip", tip);
        out.put("segments", segments);
        return out;
    }

    private static String normalizeClock(String value) {
        String v = value == null ? "" : value.trim();
        int i = v.indexOf(':');
        if (i <= 0) return "";
        try {
            int h = Integer.parseInt(v.substring(0, i).trim());
            int m = Integer.parseInt(v.substring(i + 1).trim());
            if (h < 0 || h > 23 || m < 0 || m > 59) return "";
            return (h < 10 ? "0" : "") + h + ":" + (m < 10 ? "0" : "") + m;
        } catch (Exception e) {
            return "";
        }
    }

    /** CMD=104 不可用时的兜底：用附近车辆(103)的站序 × 平均站间时间估算。 */
    private JSONArray estimateFromNearby(String lineId, JSONObject station,
                                         String name, int dir, int order) throws Exception {
        JSONArray out = new JSONArray();
        try {
            JSONObject near = nearby(station.optDouble("lat", 0), station.optDouble("lng", 0), 50);
            JSONArray stops = near.optJSONArray("stops");
            if (stops == null) return out;
            int targetOrder = order;
            for (int i = 0; i < stops.length(); i++) {
                JSONObject stop = stops.optJSONObject(i);
                if (stop == null) continue;
                String sid = stop.optString("stationId", "");
                if (!sid.isEmpty() && !sid.equals(station.optString("stationId", ""))) continue;
                JSONArray arrivals = stop.optJSONArray("arrivals");
                if (arrivals == null) continue;
                for (int j = 0; j < arrivals.length(); j++) {
                    JSONObject a = arrivals.optJSONObject(j);
                    if (a == null || !name.equals(a.optString("lineName", ""))) continue;
                    int away = a.optInt("stationsAway", -1);
                    if (away < 0) continue;
                    JSONObject item = new JSONObject();
                    String plate = a.optString("plate", a.optString("busId", ""));
                    item.put("busId", plate); item.put("plate", plate);
                    item.put("stationsAway", away);
                    item.put("etaSeconds", estimateEtaSeconds(away));
                    item.put("distanceMeters", -1);
                    item.put("estimated", true);
                    out.put(item);
                }
            }
        } catch (Exception e) { Log.w("CdBusMyGolbs", "本地估时失败", e); }
        return out;
    }

    /** 本地估时：站数 × 每站平均秒数。只在官方预测不可用时使用，并标注「预计」。 */
    static int estimateEtaSeconds(int stationsAway) {
        if (stationsAway <= 0) return 0;
        /* 市区公交每站约 2 分钟（含停靠），与全国常见均值一致；仅作粗略参考。 */
        return stationsAway * 120;
    }

    /** 到站：CMD=104，把 mygolbs 的车辆和预测映射成和车来了 arrivals 相同的结构。 */
    public JSONArray arrivals(String lineId, JSONObject station) throws Exception {
        lineId = rawLineId(lineId);
        String name = lineId;
        int dir = 0;
        int bar = lineId.indexOf('|');
        if (bar > 0) {
            name = lineId.substring(0, bar);
            try { dir = Integer.parseInt(lineId.substring(bar + 1)); } catch (Exception ignored) {}
        }
        int order = station.optInt("order", 1);
        JSONObject p = base("104");
        p.put("LINENAME", name);
        p.put("DIRECTION", String.valueOf(dir == 1 ? 2 : 1));
        p.put("STATIONORDER", String.valueOf(order));
        JSONObject data;
        try { data = cmd(p); }
        catch (Exception e) {
            /* 部分城市（如广元）的 CMD=104 预测接口服务端 500 不可用。
               退到 CMD=103（附近车辆）拿站序，用本地估时兜底，不返回空。 */
            Log.w("CdBusMyGolbs", "到站预测接口不可用，改用本地估时：" + e.getMessage());
            return estimateFromNearby(lineId, station, name, dir, order);
        }

        /* list[]：每辆车的当前位置，index 就是车所在的站序（和 CMD=103 的 stationOrder 同量纲）。
           按车牌建索引，给下面的预测补上「车当前在第几站」。 */
        java.util.HashMap<String, Integer> busOrder = new java.util.HashMap<>();
        java.util.HashMap<String, Double> busDist = new java.util.HashMap<>();
        java.util.HashMap<String, Double> busLat = new java.util.HashMap<>();
        java.util.HashMap<String, Double> busLng = new java.util.HashMap<>();
        JSONArray positions = data.optJSONArray("list");
        if (positions != null) {
            for (int i = 0; i < positions.length(); i++) {
                JSONObject b = positions.optJSONObject(i);
                if (b == null) continue;
                String plate = b.optString("busNumber", "");
                if (plate.isEmpty()) continue;
                busOrder.put(plate, b.optInt("index", 0));
                busDist.put(plate, b.optDouble("busToStationNiheDistance", -1));
                /* bus_lat / bus_lng 是 GCJ-02，类内约定对外统一输出 WGS84 */
                double blat = b.optDouble("bus_lat", 0), blng = b.optDouble("bus_lng", 0);
                if (blat != 0 && blng != 0) {
                    double[] wgs = Geo.gcjToWgs(blat, blng);
                    busLat.put(plate, wgs[0]);
                    busLng.put(plate, wgs[1]);
                }
            }
        }

        /* routeOnStationRTimeInfoList：每辆车到「目标站」的预测 */
        JSONArray forecasts = data.optJSONArray("routeOnStationRTimeInfoList");
        JSONArray out = new JSONArray();
        List<JSONObject> list = new ArrayList<>();
        if (forecasts != null) {
            for (int i = 0; i < forecasts.length(); i++) {
                JSONObject f = forecasts.optJSONObject(i);
                if (f == null) continue;
                String plate = f.optString("busNumber", "");
                if (plate.isEmpty()) continue;
                int away = parseAway(f.optString("busToStationTips", ""));
                if (f.has("busToStationCount")) away = f.optInt("busToStationCount", away);
                int etaMin = f.optInt("busToStationTime", -1);
                int curOrder;
                if (busOrder.containsKey(plate)) {
                    curOrder = busOrder.get(plate);
                } else if (away >= 0) {
                    curOrder = Math.max(0, order - away);
                } else {
                    /* 站数未知、车辆列表里也没这辆车：这一条预测没法定位，跳过。
                       以前用 Math.max(0, order - 0) 得到 order 本身，于是
                       「order == curOrder」→ 距离给 0 → 界面判成已到站。 */
                    continue;
                }
                JSONObject item = new JSONObject();
                item.put("busId", plate);
                item.put("plate", plate);
                /* order = 车当前所在站序（不是距目标站站数），和车来了语义一致 */
                item.put("order", curOrder);
                /* 车标位置：掌上公交 order 是「车当前所在站」，车来了语义是
                   「车正开往的站」。单独给 moveTo，前端画 🚌 用它，
                   卡片上的「当前在第 N 站」仍读 order，两边都不偏。 */
                item.put("moveTo", curOrder + 1);
                if (busLat.containsKey(plate)) {
                    item.put("lat", busLat.get(plate));
                    item.put("lng", busLng.get(plate));
                }
                item.put("stationsAway", Math.max(0, order - curOrder));
                /* 到本站的米数：上游常给 0 或缺失。这里三级兜底：
                   ① busToStationDistance；② 若本站就是车的下一站，用车辆列表里
                   的「到下一站拟合距离」；③ 车已经在本站 → 0（可立即贴站）。 */
                int distM = f.optInt("busToStationDistance", -1);
                if (distM <= 0) {
                    if (order == curOrder) distM = 0;
                    else if (order == curOrder + 1) {
                        Double nd = busDist.get(plate);
                        if (nd != null && nd > 0) distM = (int) Math.round(nd);
                    }
                }
                item.put("distanceMeters", distM);
                /* 分钟级数据先换秒，再统一加 15 秒偏移 */
                item.put("etaSeconds", etaMin > 0 ? (etaMin * 60) : JSONObject.NULL);
                item.put("arrivalAt", JSONObject.NULL);
                list.add(item);
            }
        }
        java.util.Collections.sort(list, new Comparator<JSONObject>() {
            @Override public int compare(JSONObject a, JSONObject b) {
                return Integer.compare(a.optInt("order"), b.optInt("order"));
            }
        });
        for (JSONObject item : list) out.put(item);
        return out;
    }

    /**
     * 这条线路在掌上公交有没有实时数据。
     * 只看 CMD=104 的 hasReal / 实时车辆列表，不把「到站列表为空」误当成
     * 「无实时」——泸州 101、天津 5 路等 list 为空但 routeOnStationRTimeInfoList 有预测。
     */
    public boolean hasRealtime(String lineId, JSONObject detail) throws Exception {
        lineId = rawLineId(lineId);
        String name = lineId;
        int dir = 0;
        int bar = lineId == null ? -1 : lineId.indexOf('|');
        if (bar > 0) {
            name = lineId.substring(0, bar);
            try { dir = Integer.parseInt(lineId.substring(bar + 1)); } catch (Exception ignored) {}
        }
        int order = 1;
        JSONArray sts = detail == null ? null : detail.optJSONArray("stations");
        if (sts != null && sts.length() > 0) {
            JSONObject st = sts.optJSONObject(sts.length() / 2);
            if (st != null) order = st.optInt("order", 1);
        }
        JSONObject p = base("104");
        p.put("LINENAME", name);
        p.put("DIRECTION", String.valueOf(dir == 1 ? 2 : 1));
        p.put("STATIONORDER", String.valueOf(order));
        JSONObject data = cmd(p);
        if (data.optInt("hasReal", 0) == 1) return true;
        JSONArray positions = data.optJSONArray("list");
        if (positions != null && positions.length() > 0) return true;
        JSONArray forecasts = data.optJSONArray("routeOnStationRTimeInfoList");
        return forecasts != null && forecasts.length() > 0;
    }

    /** 单车逐站矩阵：按站表逐站查 arrivals，按车牌串起来。
     *  输出结构必须和 ChelaileClient.stationMatrix 完全一致（line/stations/buses/queriedFrom/queriedTo），
     *  页面会读 data.line.firstTime 等字段——缺了会直接报 undefined.firstTime。 */
    public JSONObject stationMatrix(String lineId, int fromOrder, int window) throws Exception {
        String originalLineId = lineId;
        lineId = rawLineId(lineId);
        JSONObject detail = lineDetail(lineId);
        JSONArray all = detail.getJSONArray("stations");
        /* 掌上公交每次只能查一个站。以前串行发 80 个请求必然超时（时间全空），
        /* 必须查**整条线路**，不能只从选中站往后。
           以前 targets 从 fromOrder 开始取：选中第 23 站时只查 23~38，
           站名条往前滑到 3~9 站全是空白（用户截图：「换向后只有第一辆车有时间」）。
           每站一次请求，38 站 / 8 并发约 5 批，代价可以接受。 */
        final String arrivalLineId = lineId;
        List<JSONObject> targets = new ArrayList<>();
        for (int i = 0; i < all.length(); i++) {
            JSONObject st = all.optJSONObject(i);
            if (st != null) targets.add(st);
        }
        if (targets.isEmpty()) throw new ApiException("这条线路上没有可查询的站点");

        LinkedHashMap<String, JSONObject> buses = new LinkedHashMap<>();
        LinkedHashMap<String, java.util.TreeMap<Integer, JSONObject>> times = new LinkedHashMap<>();
        /* 并发查（最多 6 路）：单站失败不影响整体，和车来了矩阵同一策略。 */
        java.util.concurrent.ExecutorService pool =
                java.util.concurrent.Executors.newFixedThreadPool(Math.min(8, Math.max(1, targets.size())));
        java.util.List<java.util.concurrent.Future<JSONArray>> futures = new ArrayList<>();
        for (final JSONObject st : targets) {
            futures.add(pool.submit(new java.util.concurrent.Callable<JSONArray>() {
                @Override public JSONArray call() throws Exception {
                    try { return arrivals(arrivalLineId, st); } catch (Exception e) { return new JSONArray(); }
                }
            }));
        }
        for (int fi = 0; fi < targets.size(); fi++) {
            JSONObject st = targets.get(fi);
            JSONArray arr;
            try { arr = futures.get(fi).get(); } catch (Exception e) { continue; }
            for (int k = 0; k < arr.length(); k++) {
                JSONObject bus = arr.optJSONObject(k);
                if (bus == null) continue;
                String key = bus.optString("busId", "");
                if (key.isEmpty()) continue;
                if (!buses.containsKey(key)) {
                    JSONObject meta = new JSONObject();
                    meta.put("busId", key);
                    meta.put("plate", bus.optString("plate"));
                    meta.put("order", bus.optInt("order"));
                    meta.put("moveTo", bus.optInt("moveTo", bus.optInt("order") + 1));
                    if (bus.has("lat") && bus.has("lng")) {
                        meta.put("lat", bus.optDouble("lat", 0));
                        meta.put("lng", bus.optDouble("lng", 0));
                    }
                    buses.put(key, meta);
                    times.put(key, new java.util.TreeMap<Integer, JSONObject>());
                }
                JSONObject slice = new JSONObject();
                slice.put("order", st.optInt("order"));
                slice.put("name", st.optString("name"));
                slice.put("etaSeconds", bus.optInt("etaSeconds", -1));
                /* 车到这一站的米数：前端画 🚌 / 显示距离要用 */
                slice.put("distanceMeters", bus.optInt("distanceMeters", -1));
                slice.put("arrivalAt", bus.opt("arrivalAt"));
                times.get(key).put(st.optInt("order"), slice);
            }
        }

        try { pool.shutdown(); } catch (Throwable ignored) {}
        int terminusOrder = all.optJSONObject(all.length() - 1).optInt("order", 0);
        int queriedFrom = targets.get(0).optInt("order", 0);
        int queriedTo = targets.get(targets.size() - 1).optInt("order", 0);

        List<JSONObject> busList = new ArrayList<>(buses.values());
        java.util.Collections.sort(busList, new Comparator<JSONObject>() {
            @Override public int compare(JSONObject a, JSONObject b) {
                return Integer.compare(b.optInt("order"), a.optInt("order"));
            }
        });
        JSONArray busesOut = new JSONArray();
        for (JSONObject meta : busList) {
            JSONObject item = new JSONObject(meta.toString());
            int busOrder = meta.optInt("order");
            java.util.TreeMap<Integer, JSONObject> map = times.get(meta.optString("busId"));
            JSONArray slices = new JSONArray();
            for (JSONObject st : targets) {
                int order = st.optInt("order");
                JSONObject slice = map == null ? null : map.get(order);
                if (slice == null) {
                    slice = new JSONObject();
                    slice.put("order", order);
                    slice.put("name", st.optString("name"));
                    slice.put("etaSeconds", JSONObject.NULL);
                    slice.put("arrivalAt", JSONObject.NULL);
                }
                slice.put("passed", order < busOrder);
                slices.put(slice);
            }
            item.put("times", slices);
            item.put("stationsAway", Math.max(0, fromOrder - busOrder));
            item.put("stationsToEnd", Math.max(0, terminusOrder - busOrder));
            item.put("passedSelected", busOrder > fromOrder);
            item.put("terminusOrder", terminusOrder);
            busesOut.put(item);
        }

        JSONArray stationsOut = new JSONArray();
        for (int i = 0; i < all.length(); i++) {
            JSONObject st = all.optJSONObject(i);
            stationsOut.put(new JSONObject()
                    .put("order", st.optInt("order"))
                    .put("name", st.optString("name"))
                    .put("stationId", st.optString("stationId"))
                    .put("lat", st.optDouble("lat", 0))
                    .put("lng", st.optDouble("lng", 0))
                    .put("suspended", st.optBoolean("suspended", false))
                    .put("loop", st.optBoolean("loop", false))
                    .put("loopLen", st.optInt("loopLen", 0)));
        }
        JSONArray roadsOut = roads(lineId);
        JSONObject lineOut = new JSONObject();
        lineOut.put("lineId", originalLineId != null ? originalLineId : detail.optString("lineId"));
        lineOut.put("name", detail.optString("name"));
        lineOut.put("startSn", detail.optString("startSn"));
        lineOut.put("endSn", detail.optString("endSn"));
        lineOut.put("firstTime", detail.optString("firstTime"));
        lineOut.put("lastTime", detail.optString("lastTime"));
        lineOut.put("depDesc", detail.optString("depDesc", ""));
        lineOut.put("depIntervalM", detail.optInt("depIntervalM", -1));
        lineOut.put("departLeft", detail.optLong("departLeft", 0));
        lineOut.put("departRight", detail.optLong("departRight", 0));
        lineOut.put("intervalLeft", detail.optInt("intervalLeft", -1));
        lineOut.put("intervalRight", detail.optInt("intervalRight", -1));
        lineOut.put("preArrivalTime", detail.optString("preArrivalTime", ""));

        JSONObject out = new JSONObject();
        out.put("line", lineOut);
        out.put("roads", roadsOut);
        out.put("stations", stationsOut);
        out.put("buses", busesOut);
        out.put("queriedFrom", queriedFrom);
        out.put("queriedTo", queriedTo);
        return out;
    }

    /** 从 neartext / busToStationTips 里抠站数，如「3站」→ 3。 */
    private static int parseAway(String text) {
        /* 解析不出来必须返回 -1（未知），不能返回 0。
           0 站在全链路里的含义是「车已到站」：neartext 不含「N站」
           （如「等待发车」「已过站」）时会被当成到站，后台上车提醒直接播
           「已到站」并结束，前端也会显示 0 米。 */
        if (text == null) return -1;
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("(\\d+)\\s*站").matcher(text);
        if (m.find()) {
            try { return Integer.parseInt(m.group(1)); } catch (Exception ignored) {}
        }
        return -1;
    }

    /** 从 neartext 里抠分钟数，如「5分钟」→ 300 秒。 */
    private static int parseEta(String text) {
        if (text == null) return -1;
        if (text.contains("即将到站")) return 0;
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("(\\d+)\\s*分钟").matcher(text);
        if (m.find()) {
            try { return Integer.parseInt(m.group(1)) * 60; } catch (Exception ignored) {}
        }
        return -1;
    }

    private JSONObject byStation(String cmd, String stationName) throws Exception {
        JSONObject p = base(cmd);
        p.put("STATIONNAME", stationName);
        p.put("MYLAT", "");
        p.put("MYLNG", "");
        return p;
    }

    /** 轻量异常，和普通 Exception 一样往上抛，由 BusBridge 统一转错误。 */
    public static class ApiException extends Exception {
        public ApiException(String msg) { super(msg); }
    }
}
