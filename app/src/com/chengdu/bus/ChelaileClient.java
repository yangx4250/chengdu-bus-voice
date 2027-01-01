package com.chengdu.bus;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.concurrent.Callable;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import javax.crypto.Cipher;
import javax.crypto.spec.SecretKeySpec;

/**
 * 车来了小程序接口（四川全省多城市，用哪个城市由 cityId 决定）。
 *
 * 签名 cryptoSign = md5(`"k"="v"&…` + "qwihrnbtmj")
 * 返回体 encryptResult = base64(AES-256-ECB(json))
 */
public final class ChelaileClient {

    /** 默认城市（成都）。实际用哪个城市由 cityId 字段决定，见 setCity / 构造函数。 */
    public static final String CITY_ID = "007";
    public static final String CITY_NAME = "成都";

    /**
     * 城市节点表：cityId → {名称, 所属市州}。
     *
     * 与 lib/cities.mjs 保持一致，全部用真实线路站点坐标核对过。
     * 注意几个坑：
     *   - 257「东兴」在广西防城港、325「沙湾」在新疆，不是四川的，所以没有收录；
     *   - 291「甘孜」是甘孜县，不是州府康定，所以叫「甘孜县」；
     *   - 眉山节点（557）实际只有仁寿的数据，与 11004 完全相同，所以统一走 11004。
     */
    private static final String[][] CITY_TABLE = {
        {"007", "成都", "成都"},
        {"371", "自贡", "自贡"},
        {"192", "攀枝花", "攀枝花"},
        {"344", "泸州", "泸州"},
        {"133", "绵阳", "绵阳"},
        {"609", "遂宁", "遂宁"},
        {"130", "内江", "内江"},
        {"191", "乐山", "乐山"},
        {"526", "南充", "南充"},
        {"193", "宜宾", "宜宾"},
        {"320", "达州", "达州"},
        {"194", "雅安", "雅安"},
        {"282", "巴中", "巴中"},
        {"263", "资阳", "资阳"},
        // 省外城市：广东珠海、内蒙古呼和浩特/包头、湖北武汉
        {"242", "珠海", "珠海"},
        {"049", "呼和浩特", "呼和浩特"},
        {"067", "包头", "包头"},
        {"000", "武汉", "武汉"},
        {"006", "天津", "天津"},
        {"005", "合肥", "合肥"},
        {"566", "西宁", "西宁"},
        // 区县节点
        {"271", "都江堰", "成都"},
        {"516", "崇州", "成都"},
        {"11054", "彭州", "成都"},
        {"11057", "简阳", "成都"},
        {"11043", "温江", "成都"},
        {"11051", "双流", "成都"},
        {"135", "广汉", "德阳"},
        {"136", "江油", "绵阳"},
        {"523", "隆昌", "内江"},
        {"272", "荣县", "自贡"},
        {"11004", "仁寿", "眉山"},
        {"547", "荥经", "雅安"},
        {"399", "岳池", "广安"},
        {"369", "道孚", "甘孜"},
        {"291", "甘孜县", "甘孜"},
    };

    /** 眉山节点 557 与 11004 数据相同，统一用 11004。 */
    private static final String[][] CITY_ALIAS = { {"557", "11004"} };

    /**
     * 没有实时数据覆盖的市州 → 备注 + 可替代的区县 cityId（空串表示没有替代）。
     * 定位到这些地方时给一句明确的说明，而不是报「不支持」。
     */
    private static final String[][] UNCOVERED = {
        {"德阳", "德阳市区暂无实时数据；广汉可用", "135"},
        {"广元", "广元全市暂无实时数据", ""},
        {"广安", "广安市区暂无实时数据；岳池可用", "399"},
        {"阿坝", "阿坝州全域暂无实时数据", ""},
        {"甘孜", "康定暂无数据；道孚、甘孜县可用", "369"},
        {"凉山", "凉山州全域暂无实时数据", ""},
    };

    /** 当前客户端绑定的城市。换城市用 setCity()。 */
    private String cityId = CITY_ID;
    /* 车来了两个接口的站序口径不同：lineDetail 里 station.order 是原始站序
       （跳过不停靠站，停靠站随后会 +1 偏移），line!encryptedBusDetail 的
       buses[].order/targetOrder 用原始站序，而前端显示用 continuous 的
       specialOrder。这里缓存 raw↔real 映射，把两边对齐，避免 K17 这种带
       「不停靠」站的线路时间整体错位一站、终点站空白。 */
    private final ConcurrentHashMap<String, Map<Integer, Integer>> rawToRealOrders = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, Map<Integer, Integer>> realToRawOrders = new ConcurrentHashMap<>();
    private String cityName = CITY_NAME;

    /** 离终点站多少米以内算「跑完全程」（米）。 */
    private static final int TERMINUS_ARRIVE_M = 80;

    /**
     * 这辆车是不是已经跑完全程（该从在途列表里消失）。
     *
     * 上游只给「车在第几站（order）」+「离该站还有多少米」，而这里查的是
     * 终点站的到站，所以 order 撞上终点站序只说明**车正开往终点**，它可能
     * 还有好几公里。以前直接拿 order >= 终点站序 就剔除，用户看到的就是
     * 「过了倒数第二站，车凭空消失」。现在必须再看离终点还有多远。
     *
     * @param busOrder      车辆站序
     * @param terminusOrder 终点站站序
     * @param busTimes      该车逐站切片（取终点站那一片的距离），可为 null
     * @return true 表示这趟已经结束，不该再算在途
     */
    private static boolean busFinishedLine(int busOrder, int terminusOrder,
                                           TreeMap<Integer, JSONObject> busTimes) {
        if (busOrder > terminusOrder) return true;      /* 越过终点：脏数据 */
        if (busOrder < terminusOrder) return false;     /* 还没到终点 */
        /* order 正好等于终点站序：看还差多远。没数据就保守保留 —— 
           宁可多显示一辆车，也不能让它凭空消失。 */
        if (busTimes == null) return false;
        JSONObject slice = busTimes.get(terminusOrder);
        if (slice == null) return false;
        int dist = slice.optInt("distanceMeters", -1);
        if (dist < 0) return false;
        return dist <= TERMINUS_ARRIVE_M;
    }

    private static final String BASE = "https://web.chelaile.net.cn/api/bus/";
    /** 换乘规划在独立的 /api/transfer/ 路径下，签名协议相同但路径不同。 */
    private static final String TRANSIT_BASE = "https://web.chelaile.net.cn/api/transfer/";
    private static final String SALT = "qwihrnbtmj";
    private static final String AES_KEY = "FF32AE65FBFD19414EAAFF6291A54B42";
    private static final String UA =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) "
            + "Chrome/132.0.0.0 Safari/537.36 MicroMessenger/7.0.20.1781(0x6700143B) "
            + "NetType/WIFI MiniProgramEnv/Windows WindowsWechat/WMPF WindowsWechat(0x63090a13) "
            + "UnifiedPCWindowsWechat(0xf254160a) XWEB/18055";

    private static final LinkedHashMap<String, String> BASE_PARAMS = new LinkedHashMap<>();
    static {
        BASE_PARAMS.put("s", "h5");
        BASE_PARAMS.put("wxs", "wx_app");
        BASE_PARAMS.put("sign", "1");
        BASE_PARAMS.put("h5RealData", "1");
        BASE_PARAMS.put("v", "3.11.28");
        BASE_PARAMS.put("src", "weixinapp_cx");
        BASE_PARAMS.put("ctm_mp", "mp_wx");
        BASE_PARAMS.put("vc", "2");
        BASE_PARAMS.put("favoriteGray", "1");
        BASE_PARAMS.put("gpstype", "wgs");
        BASE_PARAMS.put("geo_type", "wgs");
        BASE_PARAMS.put("scene", "1256");
    }

    public static final class ApiException extends Exception {
        ApiException(String message) { super(message); }
    }

    // ---------------------------------------------------------------- 接口

    /**
     * 用坐标判断当前位置属于哪个城市。
     *
     * 返回 { cityId, city, covered } ；covered=false 表示该地没有实时数据，
     * 此时可能带 fallback（可替代的区县节点）和 note（说明）。
     * 旧名字 assertChengdu 保留做别名，行为一致。
     */
    public JSONObject assertCity(double lat, double lng) throws Exception {
        String url = "https://web.chelaile.net.cn/cdatasource/citylist"
                + "?type=gpsRealtimeCity&lat=" + lat + "&lng=" + lng
                + "&gpstype=wgs&s=android&v=3.80.0&src=webapp_default";
        JSONObject root = new JSONObject(httpGet(url));
        JSONObject city = root.optJSONObject("data") == null
                ? null : root.getJSONObject("data").optJSONObject("gpsRealtimeCity");
        if (city == null) throw new ApiException("城市定位服务不可用");
        String officialId = city.optString("cityId");
        String officialName = city.optString("cityName");

        // 1) 官方给了 cityId，且节点表里有 → 直接用
        String nodeId = normalizeCityId(officialId);
        if (!nodeId.isEmpty()) {
            JSONObject out = new JSONObject();
            out.put("cityId", nodeId);
            out.put("city", cityNameOf(nodeId));
            out.put("covered", true);
            return out;
        }

        // 1.5) 全国动态表：官方给的 cityId 在车来了全国列表里就算覆盖
        //      （精选节点表只维护了四川+已接城市，全国 500 城都在这里认领）
        if (officialId != null && !officialId.isEmpty()) {
            JSONArray nat = allCities();
            for (int i = 0; i < nat.length(); i++) {
                JSONObject c = nat.optJSONObject(i);
                if (c != null && officialId.equals(c.optString("cityId", ""))) {
                    JSONObject out = new JSONObject();
                    out.put("cityId", officialId);
                    out.put("city", c.optString("name", officialName));
                    out.put("covered", true);
                    out.put("source", "chelaile");
                    return out;
                }
            }
        }

        // 1.6) 车来了不覆盖、掌上公交覆盖 → 掌上公交（全国表，mg-城市名）
        //      凉山除外：州里只有西昌有数据，走 xc- 数据源（见 UNCOVERED/BusBridge）
        if (officialName == null || !officialName.contains("凉山")) {
            String mgId = MyGolbsClient.cityIdOfName(officialName);
            if (!mgId.isEmpty()) {
                JSONObject out = new JSONObject();
                out.put("cityId", mgId);
                out.put("city", officialName);
                out.put("covered", true);
                out.put("source", "mygolbs");
                return out;
            }
        }

        // 2) 官方只给了名字（「德阳」「凉山彝族自治州」）→ 可能是无数据市州
        for (String[] entry : UNCOVERED) {
            if (officialName != null && !officialName.isEmpty() && officialName.contains(entry[0])) {
                String fallbackId = entry[2];
                JSONObject out = new JSONObject();
                out.put("cityId", JSONObject.NULL);
                out.put("city", entry[0]);
                out.put("covered", false);
                out.put("note", entry[1]);
                if (!fallbackId.isEmpty()) {
                    JSONArray fb = new JSONArray();
                    fb.put(new JSONObject().put("cityId", fallbackId).put("name", cityNameOf(fallbackId)));
                    out.put("fallback", fb);
                }
                return out;
            }
        }

        // 3) 官方只给名字、没有 cityId：本地城市表有同名节点就直接认（天津 006 实测城市列表省略 cityId）
        String nameCityId = cityIdOf(officialName);
        if (!nameCityId.isEmpty()) {
            JSONObject out = new JSONObject();
            out.put("cityId", nameCityId);
            out.put("city", cityNameOf(nameCityId));
            out.put("covered", true);
            return out;
        }

        // 4) 什么都没给 → 报错（前端会退到默认城市）
        throw new ApiException("城市定位服务未返回所属城市");
    }

    /** 旧名字兼容：等价于 assertCity。 */
    public JSONObject assertChengdu(double lat, double lng) throws Exception {
        return assertCity(lat, lng);
    }

    /** cityId 归一化：别名归到真实节点；不认识的返回空串。 */
    private static String normalizeCityId(String raw) {
        if (raw == null) return "";
        String id = raw.trim();
        if (id.isEmpty()) return "";
        for (String[] alias : CITY_ALIAS) {
            if (alias[0].equals(id)) return alias[1];
        }
        for (String[] entry : CITY_TABLE) {
            if (entry[0].equals(id)) return id;
        }
        /* 全国动态表：车来了支持的任意 cityId 都放行（城市选择器 / 定位给的） */
        JSONArray all = allCities();
        for (int i = 0; i < all.length(); i++) {
            JSONObject c = all.optJSONObject(i);
            if (c != null && id.equals(c.optString("cityId", ""))) return id;
        }
        return "";
    }

    /** cityId → 显示名（不认识的返回 cityId 本身）。 */
    public static String cityNameOf(String id) {
        if (id == null) return CITY_NAME;
        String t = id.trim();
        for (String[] entry : CITY_TABLE) {
            if (entry[0].equals(t)) return entry[1];
        }
        for (String[] alias : CITY_ALIAS) {
            if (alias[0].equals(t)) return cityNameOf(alias[1]);
        }
        /* 全国动态表：cityId → 城市名 */
        JSONArray all = allCities();
        for (int i = 0; i < all.length(); i++) {
            JSONObject c = all.optJSONObject(i);
            if (c != null && t.equals(c.optString("cityId", ""))) return c.optString("name", t);
        }
        return id;
    }

    /** 按名字找 cityId（找不到返回空串）。 */
    public static String cityIdOf(String name) {
        if (name == null) return "";
        String key = name.trim().replaceAll("[市县]$", "");
        for (String[] entry : CITY_TABLE) {
            if (entry[1].equals(key) || entry[1].equals(name.trim())) return entry[0];
        }
        for (String[] alias : CITY_ALIAS) {
            if (cityNameOf(alias[1]).equals(key)) return alias[1];
        }
        return "";
    }

    /** 城市所属省级区域（用于前端城市选择器按省份分组）。 */
    private static String provinceOf(String cityId) {
        if ("242".equals(cityId)) return "广东";
        if ("049".equals(cityId) || "067".equals(cityId)) return "内蒙古自治区";
        if ("000".equals(cityId)) return "湖北";
        if ("006".equals(cityId)) return "天津";
        if ("005".equals(cityId)) return "安徽";
        if ("566".equals(cityId)) return "青海";
        return "四川";
    }

    private static volatile JSONArray allCitiesCache;
    private static volatile long allCitiesAt;

    /** 车来了全国支持城市（citylist?type=all，缓存 1 天）。
     *  返回 [{cityId, name, pinyin}]；拉不到就返回空表（调用方各自兜底）。 */
    public static JSONArray allCities() {
        JSONArray cache = allCitiesCache;
        if (cache != null && System.currentTimeMillis() - allCitiesAt < 86400000L) return cache;
        try {
            String url = "https://web.chelaile.net.cn/cdatasource/citylist"
                    + "?type=all&s=android&v=3.80.0&src=webapp_default";
            JSONObject root = new JSONObject(httpGet(url));
            JSONObject data = root.optJSONObject("data");
            JSONArray list = data == null ? null : data.optJSONArray("allRealtimeCity");
            JSONArray out = new JSONArray();
            if (list != null) {
                for (int i = 0; i < list.length(); i++) {
                    JSONObject c = list.optJSONObject(i);
                    if (c == null) continue;
                    String cid = c.optString("cityId", "").trim();
                    String nm = c.optString("cityName", "").trim();
                    if (cid.isEmpty() || nm.isEmpty()) continue;
                    JSONObject item = new JSONObject();
                    item.put("cityId", cid);
                    item.put("name", nm);
                    item.put("pinyin", c.optString("pinyin", ""));
                    out.put(item);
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

    /** 城市名（或「城市名去市」）是否在车来了全国表里；是就返回 cityId。 */
    public static String chelaileCityIdOfName(String name) {
        if (name == null || name.trim().isEmpty()) return "";
        String key = name.trim();
        JSONArray all = allCities();
        for (int i = 0; i < all.length(); i++) {
            JSONObject c = all.optJSONObject(i);
            if (c == null) continue;
            String nm = c.optString("name", "");
            if (nm.equals(key) || nm.replace("市", "").equals(key)) return c.optString("cityId", "");
        }
        return "";
    }

    /** 完整城市表（给前端城市选择器用）。 */
    public static JSONArray cityTable() {
        JSONArray out = new JSONArray();
        try {
            for (String[] entry : CITY_TABLE) {
                JSONObject item = new JSONObject();
                item.put("cityId", entry[0]);
                item.put("name", entry[1]);
                item.put("group", entry[2]);
                item.put("province", provinceOf(entry[0]));
                item.put("level", entry[0].length() <= 3 ? "city" : "county");
                out.put(item);
            }
            for (String[] entry : UNCOVERED) {
                JSONObject item = new JSONObject();
                item.put("cityId", JSONObject.NULL);
                item.put("name", entry[0]);
                item.put("group", entry[0]);
                item.put("province", "四川");
                item.put("level", "city");
                item.put("covered", false);
                item.put("note", entry[1]);
                if (!entry[2].isEmpty()) {
                    item.put("fallback", entry[2]);
                    item.put("fallbackName", cityNameOf(entry[2]));
                }
                out.put(item);
            }
        } catch (Exception ignored) {
            // JSON 写入不会真的失败，这里只是兜底
        }
        return out;
    }

    /** 换城市（返回 this，方便链式调用）。传 null/空串视为不改变。 */
    public ChelaileClient setCity(String idOrName) {
        if (idOrName == null || idOrName.trim().isEmpty()) return this;
        String id = normalizeCityId(idOrName);
        if (id.isEmpty()) id = cityIdOf(idOrName);
        if (id.isEmpty()) return this;
        this.cityId = id;
        this.cityName = cityNameOf(id);
        return this;
    }

    public String cityId() { return cityId; }

    public String cityName() { return cityName; }

    /** 线路搜索，过滤掉地铁。区县线路是纯数字 lineId，不能按前缀过滤。 */
    public JSONArray searchLines(String keyword) throws Exception {
        LinkedHashMap<String, String> extra = new LinkedHashMap<>();
        extra.put("key", keyword);
        extra.put("supportPhyStn", "true");
        JSONObject data = call("query!nSearch.action", extra);
        JSONArray lines = data.optJSONObject("result") == null
                ? new JSONArray() : data.getJSONObject("result").optJSONArray("lines");
        JSONArray out = new JSONArray();
        if (lines == null) return out;
        for (int i = 0; i < lines.length(); i++) {
            JSONObject line = lines.getJSONObject(i);
            if (line.optInt("subwayV2", 0) == 1) continue;
            String lineId = line.optString("lineId");
            String lineName = line.optString("name");
            if (lineName != null && lineName.startsWith("地铁")) continue;
            JSONObject item = new JSONObject();
            item.put("lineId", lineId);
            item.put("name", line.optString("name"));
            item.put("direction", line.optInt("direction"));
            item.put("startSn", line.optString("startSn"));
            item.put("endSn", line.optString("endSn"));
            item.put("firstTime", line.optString("firstTime"));
            item.put("lastTime", line.optString("lastTime"));
            out.put(item);
        }
        return out;
    }

    /** 站点搜索：query!nSearch 的 result.stations（服务端最多给 3 条）。 */
    public JSONArray searchStations(String keyword) throws Exception {
        LinkedHashMap<String, String> extra = new LinkedHashMap<>();
        extra.put("key", keyword);
        extra.put("supportPhyStn", "true");
        JSONObject data = call("query!nSearch.action", extra);
        JSONObject result = data.optJSONObject("result");
        JSONArray out = new JSONArray();
        if (result == null) return out;
        JSONArray stations = result.optJSONArray("stations");
        if (stations == null) return out;
        for (int i = 0; i < stations.length(); i++) {
            JSONObject st = stations.getJSONObject(i);
            String name = st.optString("sn");
            if (name == null || name.length() == 0) continue;
            if (st.optInt("subwayV2", 0) == 1) continue;
            JSONObject item = new JSONObject();
            item.put("stationId", st.optString("sId"));
            item.put("name", name);
            item.put("lat", st.optDouble("lat", 0));
            item.put("lng", st.optDouble("lng", 0));
            item.put("distance", st.optDouble("distance", 0));
            out.put(item);
        }
        return out;
    }

    /** 目的地（POI）搜索：query!nSearch 的 result.pois（服务端最多给 3 条）。
     *  POI 名称在 sn / sn1，坐标是 GCJ-02。 */
    public JSONArray searchPois(String keyword) throws Exception {
        LinkedHashMap<String, String> extra = new LinkedHashMap<>();
        extra.put("key", keyword);
        extra.put("supportPhyStn", "true");
        JSONObject data = call("query!nSearch.action", extra);
        JSONObject result = data.optJSONObject("result");
        JSONArray out = new JSONArray();
        if (result == null) return out;
        JSONArray pois = result.optJSONArray("pois");
        if (pois == null) return out;
        for (int i = 0; i < pois.length(); i++) {
            JSONObject p = pois.getJSONObject(i);
            String name = p.optString("sn1");
            if (name == null || name.length() == 0) name = p.optString("sn");
            if (name == null || name.length() == 0) continue;
            JSONObject item = new JSONObject();
            item.put("name", name);
            item.put("address", p.optString("sn1Address", p.optString("address", "")));
            item.put("lat", p.optDouble("lat", 0));
            item.put("lng", p.optDouble("lng", 0));
            out.put(item);
        }
        return out;
    }

    /** 公交/地铁换乘规划。起点是 WGS84（state.fix），内部转 GCJ-02；终点已是 GCJ-02。
     *  返回 { transits:[...], answer, message }。方案字段保留车来了的 tag/routeId/
     *  showRefresh/outOpTime/cc 以及每段线路的 polyline、上下车站点、可选线路等。 */
    public JSONObject transit(double fromLat, double fromLng, String fromName,
                              double destLat, double destLng, String destName,
                              String strategy) throws Exception {
        return transit(fromLat, fromLng, fromName, destLat, destLng, destName, strategy,
                false, System.currentTimeMillis());
    }

    public JSONObject transit(double fromLat, double fromLng, String fromName,
                              double destLat, double destLng, String destName,
                              String strategy, boolean isSelectTime, long departureTime) throws Exception {
        return transit(fromLat, fromLng, fromName, destLat, destLng, destName, strategy,
                isSelectTime, departureTime, "wgs84", "gcj02");
    }

    /** 起点/终点坐标类型可指定：交换起终点后，起点可能是 GCJ-02 POI、终点是 WGS84 我的位置。 */
    public JSONObject transit(double fromLat, double fromLng, String fromName,
                              double destLat, double destLng, String destName,
                              String strategy, boolean isSelectTime, long departureTime,
                              String fromCoordType, String destCoordType) throws Exception {
        boolean fromGcjAlready = "gcj02".equalsIgnoreCase(fromCoordType) || "gcj".equalsIgnoreCase(fromCoordType);
        double[] fromGcj = fromGcjAlready ? new double[]{fromLat, fromLng} : Geo.wgsToGcj(fromLat, fromLng);
        double destLatUse = destLat, destLngUse = destLng;
        if ("wgs84".equalsIgnoreCase(destCoordType)) {
            double[] destGcj = Geo.wgsToGcj(destLat, destLng);
            destLatUse = destGcj[0]; destLngUse = destGcj[1];
        }
        LinkedHashMap<String, String> extra = new LinkedHashMap<>();
        extra.put("origin_name", fromName == null ? "我的位置" : fromName);
        extra.put("origin_lat", fmt(fromGcj[0]));
        extra.put("origin_lng", fmt(fromGcj[1]));
        extra.put("dest_name", destName == null ? "目的地" : destName);
        extra.put("dest_lat", fmt(destLatUse));
        extra.put("dest_lng", fmt(destLngUse));
        extra.put("gpstype", "gcj");
        extra.put("geo_type", "gcj");
        extra.put("strategy", strategy == null ? "0" : strategy);
        extra.put("isSelectTime", isSelectTime ? "1" : "0");
        extra.put("departure_time", String.valueOf(departureTime > 0 ? departureTime : System.currentTimeMillis()));

        JSONObject data = call(TRANSIT_BASE, "transit!integrate.action", extra);
        JSONObject route = data.optJSONObject("route");
        JSONArray out = new JSONArray();
        if (route != null) {
            JSONArray transits = route.optJSONArray("transits");
            if (transits != null) {
                for (int t = 0; t < transits.length(); t++) {
                    JSONObject tr = transits.getJSONObject(t);
                    JSONObject plan = new JSONObject();
                    plan.put("duration", tr.optInt("duration", 0));
                    plan.put("walkingDistance", tr.optInt("walking_distance", 0));
                    int cc = tr.optInt("cc", 0);
                    /* 车来了 cc 是「乘车段数」：直达=1、一次换乘=2，前端展示的换乘次数要 -1 */
                    plan.put("transferCount", Math.max(0, cc - 1));
                    plan.put("cc", cc);
                    plan.put("tag", tr.optString("tag", ""));
                    plan.put("routeId", tr.optString("routeId", ""));
                    plan.put("routeIndex", tr.optInt("routeIndex", t));
                    plan.put("showRefresh", tr.optString("showRefresh", ""));
                    plan.put("outOpTime", tr.optInt("outOpTime", 0));
                    plan.put("mappingStatus", tr.optString("mapping_status", ""));
                    plan.put("viaNumTotal", tr.optInt("via_num_total", 0));
                    plan.put("distance", tr.optInt("distance", 0));
                    JSONObject emergency = tr.optJSONObject("emergency");
                    if (emergency != null) {
                        JSONObject em = new JSONObject();
                        em.put("busname", emergency.optString("busname", ""));
                        em.put("ldescription", emergency.optString("ldescription", ""));
                        plan.put("emergency", em);
                    }
                    JSONArray segsOut = new JSONArray();
                    JSONArray segs = tr.optJSONArray("segments");
                    if (segs != null) {
                        for (int s = 0; s < segs.length(); s++) {
                            JSONObject seg = segs.getJSONObject(s);
                            // 步行段（进入站台/出站到目的地）
                            JSONObject walk = seg.optJSONObject("walking");
                            if (walk == null) walk = seg.optJSONObject("walk");
                            if (walk != null) {
                                int wd = walk.optInt("distance", 0);
                                int wdur = walk.optInt("duration", 0);
                                if (wd > 0 || wdur > 0) {
                                    JSONObject ws = new JSONObject();
                                    ws.put("mode", "walk");
                                    ws.put("walkDistance", wd);
                                    ws.put("duration", wdur);
                                    ws.put("origin", walk.optString("origin", ""));
                                    ws.put("destination", walk.optString("destination", ""));
                                    ws.put("polyline", transitPolyline(walk.opt("polyline")));
                                    JSONArray steps = walk.optJSONArray("steps");
                                    if (steps != null && steps.length() > 0) {
                                        JSONArray stepsOut = new JSONArray();
                                        for (int si = 0; si < steps.length(); si++) {
                                            JSONObject st = steps.optJSONObject(si);
                                            if (st == null) continue;
                                            JSONObject so = new JSONObject();
                                            so.put("distance", st.optInt("distance", 0));
                                            so.put("road", st.optString("road", ""));
                                            so.put("instruction", st.optString("instruction", ""));
                                            so.put("action", st.optString("action", ""));
                                            so.put("assistantAction", st.optString("assistant_action", ""));
                                            so.put("polyline", transitPolyline(st.opt("polyline")));
                                            stepsOut.put(so);
                                        }
                                        ws.put("steps", stepsOut);
                                    }
                                    segsOut.put(ws);
                                }
                            }
                            // 乘车段（公交 / 地铁）
                            JSONObject bus = seg.optJSONObject("bus");
                            if (bus != null) {
                                JSONArray lines = bus.optJSONArray("buslines");
                                if (lines != null && lines.length() > 0) {
                                    JSONObject first = lines.optJSONObject(0);
                                    if (first == null) continue;
                                    JSONObject rs = transitBuslineJson(first);
                                    rs.put("entrance", transitDoorName(seg.optJSONObject("entrance"),
                                            first.optJSONObject("entrance"), "name", "door", "exitName"));
                                    rs.put("exit", transitDoorName(seg.optJSONObject("exit"),
                                            first.optJSONObject("exit"), "name", "door", "exitName"));
                                    if (lines.length() > 1) {
                                        JSONArray alts = new JSONArray();
                                        for (int li = 1; li < lines.length(); li++) {
                                            JSONObject l2 = lines.optJSONObject(li);
                                            if (l2 != null) alts.put(transitBuslineJson(l2));
                                        }
                                        rs.put("alternatives", alts);
                                    }
                                    segsOut.put(rs);
                                }
                            }
                        }
                    }
                    plan.put("segments", segsOut);
                    out.put(plan);
                }
            }
        }
        JSONObject result = new JSONObject();
        result.put("transits", out);
        result.put("answer", data.optString("answer", ""));
        result.put("message", data.optString("msg", ""));
        result.put("traceId", data.optString("traceId", ""));
        return result;
    }

    /** 把一条车来了 busline 转成前端换乘方案段，同时保留线路几何与站点。 */
    private static JSONObject transitBuslineJson(JSONObject ln) throws Exception {
        JSONObject rs = new JSONObject();
        int lineType = ln.optInt("lineType", 0);
        rs.put("mode", lineType == 1 ? "metro" : "bus");
        rs.put("name", ln.optString("name", ""));
        rs.put("lineId", ln.optString("lineId", ""));
        rs.put("id", ln.optString("id", ""));
        rs.put("lineType", lineType);
        rs.put("type", ln.optString("type", ""));
        rs.put("color", ln.optString("color", ""));
        JSONObject from = ln.optJSONObject("departure_stop");
        JSONObject to = ln.optJSONObject("arrival_stop");
        rs.put("from", from == null ? "" : from.optString("name", ""));
        rs.put("to", to == null ? "" : to.optString("name", ""));
        if (from != null) {
            rs.put("fromId", from.optString("id", ""));
            rs.put("fromSId", from.optString("sId", from.optString("id", "")));
            rs.put("fromOrder", from.optInt("order", 0));
        }
        if (to != null) {
            rs.put("toId", to.optString("id", ""));
            rs.put("toSId", to.optString("sId", to.optString("id", "")));
            rs.put("toOrder", to.optInt("order", 0));
        }
        putTransitStopCoordinates(rs, "from", from);
        putTransitStopCoordinates(rs, "to", to);
        rs.put("viaNum", ln.optInt("via_num", 0));
        rs.put("duration", ln.optInt("duration", 0));
        rs.put("firstTime", ln.optString("start_time", ln.optString("firstTime", "")));
        rs.put("lastTime", ln.optString("end_time", ln.optString("lastTime", "")));
        rs.put("finalStation", ln.optString("final_station", ln.optString("endSn", "")));
        rs.put("polyline", transitPolyline(ln.opt("polyline")));
        JSONArray via = ln.optJSONArray("via_stops");
        if (via != null && via.length() > 0) {
            JSONArray viaOut = new JSONArray();
            for (int vi = 0; vi < via.length(); vi++) {
                JSONObject st = via.optJSONObject(vi);
                if (st == null) continue;
                JSONObject so = new JSONObject();
                so.put("name", st.optString("name", ""));
                so.put("id", st.optString("id", ""));
                so.put("sId", st.optString("sId", ""));
                putTransitStopCoordinates(so, "stop", st);
                viaOut.put(so);
            }
            rs.put("viaStops", viaOut);
        }
        return rs;
    }

    private static String transitPolyline(Object raw) {
        if (raw == null) return "";
        if (raw instanceof String) return (String) raw;
        if (raw instanceof JSONArray) {
            JSONArray arr = (JSONArray) raw;
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < arr.length(); i++) {
                Object it = arr.opt(i);
                String part = it == null ? "" : String.valueOf(it);
                if (part.length() == 0) continue;
                if (sb.length() > 0) sb.append(';');
                sb.append(part);
            }
            return sb.toString();
        }
        return String.valueOf(raw);
    }

    private static String transitDoorName(JSONObject a, JSONObject b, String... keys) {
        JSONObject src = a != null ? a : b;
        if (src == null) return "";
        for (String k : keys) {
            String v = src.optString(k, "");
            if (v.length() > 0) return v;
        }
        return "";
    }

    /** 规划接口请求 gcj，以下明确字段对返回的站点坐标也按 GCJ-02 使用。 */
    private static void putTransitStopCoordinates(JSONObject out, String prefix,
                                                   JSONObject stop) throws Exception {
        if (stop == null) return;
        double[][] candidates = {
                {stop.optDouble("lat", Double.NaN), stop.optDouble("lng", Double.NaN)},
                {Double.NaN, Double.NaN},
                {stop.optDouble("latitude", Double.NaN), stop.optDouble("longitude", Double.NaN)}
        };
        Object location = stop.opt("location");
        if (location instanceof String) {
            String[] pair = ((String) location).split(",", -1);
            if (pair.length == 2) {
                try {
                    // location 的约定格式固定为 "lng,lat"，不推测或交换顺序。
                    candidates[1][0] = Double.parseDouble(pair[1].trim());
                    candidates[1][1] = Double.parseDouble(pair[0].trim());
                } catch (NumberFormatException ignored) {
                    // 空值/非数值无效，继续检查明确命名的字段对。
                }
            }
        }
        for (double[] coordinate : candidates) {
            double lat = coordinate[0], lng = coordinate[1];
            if (Double.isNaN(lat) || Double.isInfinite(lat)
                    || Double.isNaN(lng) || Double.isInfinite(lng)
                    || lat == 0 || lng == 0 || Math.abs(lat) > 90 || Math.abs(lng) > 180) continue;
            out.put(prefix + "Lat", lat);
            out.put(prefix + "Lng", lng);
            out.put(prefix + "CoordType", "gcj02");
            return;
        }
    }

    private static String fmt(double v) {
        return String.format(java.util.Locale.US, "%.6f", v);
    }

    /** 路况分段：roads[i] 是第 i 站到第 i+1 站之间的路况细分数组。
     *  TVL 0 无数据 / 1 畅通 / 2 缓行 / 3 拥堵 / 4 非常拥堵；TPC 是该段占比。 */
    private static JSONObject normalizeRoadPiece(JSONObject p) throws Exception {
        JSONObject o = new JSONObject();
        double tpc = p.optDouble("TPC", 1);
        if (Double.isNaN(tpc) || Double.isInfinite(tpc) || tpc <= 0) tpc = 1;
        int tvl = p.optInt("TVL", 0);
        if (tvl < 0) tvl = 0;
        if (tvl > 4) tvl = 4;
        o.put("TPC", tpc);
        o.put("TVL", tvl);
        double mile = p.optDouble("mile", 0);
        if (Double.isNaN(mile) || Double.isInfinite(mile) || mile < 0) mile = 0;
        o.put("mile", mile);
        o.put("specialType", p.optInt("specialType", 0));
        return o;
    }

    private static JSONArray normalizeRoads(JSONArray raw) throws Exception {
        JSONArray out = new JSONArray();
        if (raw == null) return out;
        for (int i = 0; i < raw.length(); i++) {
            JSONArray pieces = new JSONArray();
            JSONArray arr = raw.optJSONArray(i);
            if (arr != null) {
                for (int j = 0; j < arr.length(); j++) {
                    JSONObject p = arr.optJSONObject(j);
                    if (p != null) pieces.put(normalizeRoadPiece(p));
                }
            } else {
                JSONObject p = raw.optJSONObject(i);
                if (p != null) pieces.put(normalizeRoadPiece(p));
            }
            out.put(pieces);
        }
        return out;
    }

    /** 线路详情 + 站点表。 */
    public JSONObject lineDetail(String lineId) throws Exception {
        LinkedHashMap<String, String> extra = new LinkedHashMap<>();
        extra.put("lineId", lineId);
        extra.put("lat", "");
        extra.put("lng", "");
        extra.put("geo_lat", "");
        extra.put("geo_lng", "");
        JSONObject data = call("line!encryptedLineDetail.action", extra);

        JSONObject line = data.optJSONObject("line") == null ? new JSONObject() : data.getJSONObject("line");
        JSONArray stations = data.optJSONArray("stations");
        JSONArray outStations = new JSONArray();
        /* 环线判定：首站和末站是同一个物理站（stationId 相同）。
           环线是一圈跑回起点，接口按 1..N 线性给站序，末站就是首站。
           这条信息要带到 arrivals 里做「绕环」计算：环线上早段的站，
           所有车都「已过站」，接口返回空，其实司机还会绕一圈回来。 */
        boolean loop = false;
        int loopLen = stations == null ? 0 : stations.length();
        if (stations != null && loopLen >= 3) {
            String firstId = stations.optJSONObject(0) == null ? "" : stations.getJSONObject(0).optString("sId");
            String lastId = stations.optJSONObject(loopLen - 1) == null
                    ? "" : stations.getJSONObject(loopLen - 1).optString("sId");
            loop = firstId != null && firstId.length() > 0 && firstId.equals(lastId);
        }
        if (stations != null) {
            for (int i = 0; i < stations.length(); i++) {
                JSONObject st = stations.getJSONObject(i);
                JSONObject item = new JSONObject();
                int specialType = st.optInt("specialType", 0);
                int rawOrder = st.optInt("order", 0);
                /* 「临时不停靠」的站：车来了给 order=999、坐标 (0,0)，
                   真实站序放在 specialOrder 里。直接用 order 会让它排到终点之后
                   （P02 的「子云村」、P10 的「石羊村」都是这样）。
                   整条线统一用 specialOrder，它始终是连续的 1..N。 */
                boolean suspended = specialType == 2 || rawOrder >= 999;
                int realOrder = st.has("specialOrder") && !st.isNull("specialOrder")
                        ? st.optInt("specialOrder", rawOrder)
                        : rawOrder;
                item.put("stationId", st.optString("sId"));
                item.put("order", realOrder);
                item.put("rawOrder", rawOrder);
                item.put("name", st.optString("sn"));
                item.put("lat", st.optDouble("wgsLat"));
                item.put("lng", st.optDouble("wgsLng"));
                item.put("suspended", suspended);
                item.put("specialLabel", suspended
                        ? st.optString("specialLabel", "该站不停靠") : "");
                item.put("specialNote", suspended ? st.optString("fakeDesc", "") : "");
                /* 车来了原样给出的换乘信息：metros 是准确的地铁线路，
                   stationTags 里带 BRT（以及「该站不停靠」等状态标签）。
                   静态 metroData 匹配会漏标/误标，前端优先用这两个字段。 */
                JSONArray metas = st.optJSONArray("metros");
                item.put("metros", metas == null ? new JSONArray() : metas);
                JSONArray sTags = st.optJSONArray("stationTags");
                item.put("stationTags", sTags == null ? new JSONArray() : sTags);
                item.put("loop", loop);
                item.put("loopLen", loopLen);
                outStations.put(item);
            }
        }
        Map<Integer, Integer> rawToReal = new HashMap<>();
        Map<Integer, Integer> realToRaw = new HashMap<>();
        for (int i = 0; i < outStations.length(); i++) {
            JSONObject si = outStations.getJSONObject(i);
            int rawO = si.optInt("rawOrder", si.optInt("order", 0));
            int realO = si.optInt("order", 0);
            rawToReal.put(rawO, realO);
            realToRaw.put(realO, rawO);
        }
        String actualLineId = line.optString("lineId", lineId);
        rawToRealOrders.put(actualLineId, rawToReal);
        realToRawOrders.put(actualLineId, realToRaw);
        if (lineId != null && !lineId.equals(actualLineId)) {
            rawToRealOrders.put(lineId, rawToReal);
            realToRawOrders.put(lineId, realToRaw);
        }
        JSONObject out = new JSONObject();
        out.put("lineId", actualLineId);
        out.put("name", line.optString("name"));
        out.put("lineNo", line.optString("lineNo"));
        out.put("direction", line.optInt("direction", 0));
        out.put("startSn", line.optString("startSn"));
        out.put("endSn", line.optString("endSn"));
        out.put("firstTime", line.optString("firstTime"));
        out.put("lastTime", line.optString("lastTime"));
        out.put("price", line.optString("price"));
        out.put("depDesc", data.optString("depDesc", ""));
        out.put("depIntervalM", data.optInt("depIntervalM", -1));
        out.put("departLeft", data.optLong("departLeft", 0));
        out.put("departRight", data.optLong("departRight", 0));
        out.put("intervalLeft", data.optInt("intervalLeft", -1));
        out.put("intervalRight", data.optInt("intervalRight", -1));
        out.put("preArrivalTime", data.optString("preArrivalTime", ""));
        /* 车来了对没有实时数据的线路会标 state<0 / sfNotOpen；
           武汉蔡甸等线路据此回退到掌上公交（保留原 lineId）。 */
        out.put("state", line.optInt("state", 0));
        out.put("sfNotOpen", line.optBoolean("sfNotOpen", false));
        out.put("roads", normalizeRoads(data.optJSONArray("roads")));
        out.put("traffic", data.optInt("traffic", 0));
        /* 车来了给的道路几何地址（ljx 路径接口，含真实经纬度点串） */
        out.put("jxPath", data.optString("jxPath", ""));
        out.put("realCityId", line.optString("realCityId", ""));
        out.put("stations", outStations);
        return out;
    }

    /**
     * 线路道路几何（车来了 ljx 路径接口）。
     * 返回 {lineId, gpsType, points:[{lat,lng}], source}；没有几何时 points 为空数组。
     * 路径点串是 WGS84，和站点 wgsLat/wgsLng 同一坐标系。
     */
    public JSONObject linePath(String lineId) throws Exception {
        String key = lineId == null ? "" : lineId;
        Object[] hit = LINE_PATH_CACHE.get(key);
        if (hit != null && System.currentTimeMillis() - (Long) hit[0] < 12 * 3600 * 1000L) {
            return (JSONObject) hit[1];
        }
        JSONObject detail = lineDetail(lineId);
        String jxPath = detail.optString("jxPath", "");
        JSONObject out = new JSONObject();
        out.put("lineId", detail.optString("lineId", lineId));
        out.put("gpsType", "wgs");
        out.put("source", "chelaile");
        if (jxPath == null || jxPath.isEmpty()) {
            out.put("points", new JSONArray());
            LINE_PATH_CACHE.put(key, new Object[]{System.currentTimeMillis(), out});
            return out;
        }
        String url = jxPath.replaceFirst("^http://", "https://");
        JSONObject data = null;
        Exception last = null;
        for (int attempt = 0; attempt <= RETRIES; attempt++) {
            try {
                JSONObject env = extractJson(httpGet(url));
                JSONObject jsonr = env.optJSONObject("jsonr");
                if (jsonr == null) throw new ApiException("线路路径返回异常");
                String status = jsonr.optString("status", "");
                if (!status.isEmpty() && !"00".equals(status) && !"0".equals(status) && !"0000".equals(status)) {
                    throw new ApiException(jsonr.optString("errmsg", "线路路径状态 " + status));
                }
                data = jsonr.optJSONObject("data");
                if (data != null) break;
            } catch (Exception e) {
                last = e;
                if (attempt < RETRIES) {
                    try { Thread.sleep(400L * (attempt + 1)); } catch (InterruptedException ie) {
                        Thread.currentThread().interrupt();
                        break;
                    }
                }
            }
        }
        if (data == null) throw last == null ? new ApiException("线路道路几何为空") : last;
        JSONArray points = new JSONArray();
        String tra = data.optString("tra", "");
        if (!tra.isEmpty()) {
            String[] segs = tra.split(";");
            for (int i = 0; i < segs.length; i++) {
                String[] parts = segs[i].split(",");
                if (parts.length < 2) continue;
                try {
                    double lng = Double.parseDouble(parts[0]);
                    double lat = Double.parseDouble(parts[1]);
                    if (Double.isNaN(lat) || Double.isNaN(lng) || Double.isInfinite(lat) || Double.isInfinite(lng)) continue;
                    if (lat == 0 && lng == 0) continue;
                    if (lat < -85 || lat > 85 || lng < -180 || lng > 180) continue;
                    points.put(new JSONObject().put("lat", lat).put("lng", lng));
                } catch (Exception ignored) {}
            }
        }
        out.put("gpsType", data.optString("gpsType", "wgs"));
        out.put("points", points);
        LINE_PATH_CACHE.put(key, new Object[]{System.currentTimeMillis(), out});
        return out;
    }

    /**
     * 首站发车时刻表（车来了 preStartTimetableNew）。
     * 车来了按「时段 → 班次时间」返回，今日预测缺失时退到昨日/前日实际班次。
     */
    public JSONObject timetable(String lineId) throws Exception {
        JSONObject detail = lineDetail(lineId);
        LinkedHashMap<String, String> extra = new LinkedHashMap<>();
        extra.put("lineId", detail.optString("lineId", lineId));
        extra.put("lineNo", detail.optString("lineNo", ""));
        extra.put("direction", String.valueOf(detail.optInt("direction", 0)));
        extra.put("tabType", "0");
        JSONObject data = call("line!preStartTimetableNew.action", extra);

        JSONObject today = data.optJSONObject("timetable");
        JSONObject yesterday = data.optJSONObject("yesterdayTimetable");
        JSONObject before = data.optJSONObject("beforeYesterdayTimetable");
        JSONObject block = null;
        String source = "";
        if (hasTimetableSegments(today)) { block = today; source = "今日预测"; }
        else if (hasTimetableSegments(yesterday)) { block = yesterday; source = "昨日实际"; }
        else if (hasTimetableSegments(before)) { block = before; source = "前日实际"; }
        else {
            /* tabType=0 只回当天预测（无时刻表时 timetable 为空/type=2），不会带
               yesterdayTimetable。没有当天时刻表时改为请求 tabType=1 历史班次：
               先用昨日实际，其次前日实际，最后才用今日已跑出来的实际班次。 */
            extra.put("tabType", "1");
            JSONObject hist = null;
            try {
                hist = call("line!preStartTimetableNew.action", extra);
            } catch (Exception ignored) {
                /* 历史接口失败就保留当天响应（下面退回 interval/none 提示） */
            }
            if (hist != null) {
                JSONObject hToday = hist.optJSONObject("timetable");
                JSONObject hYest = hist.optJSONObject("yesterdayTimetable");
                JSONObject hBefore = hist.optJSONObject("beforeYesterdayTimetable");
                if (hasTimetableSegments(hYest)) {
                    block = hYest;
                    source = "昨日实际";
                    data = hist;
                } else if (hasTimetableSegments(hBefore)) {
                    block = hBefore;
                    source = "前日实际";
                    data = hist;
                } else if (hasTimetableSegments(hToday)) {
                    block = hToday;
                    source = "今日实际";
                    data = hist;
                }
            }
            if (block == null) {
                if (today != null) block = today;
                else if (yesterday != null) block = yesterday;
            }
        }

        JSONArray segments = new JSONArray();
        JSONArray rawSegments = block == null ? data.optJSONArray("timetable")
                : block.optJSONArray("timetable");
        if (rawSegments != null) {
            for (int i = 0; i < rawSegments.length(); i++) {
                JSONObject seg = rawSegments.optJSONObject(i);
                if (seg == null) continue;
                JSONArray times = new JSONArray();
                JSONArray rawTimes = seg.optJSONArray("times");
                if (rawTimes != null) {
                    for (int k = 0; k < rawTimes.length(); k++) {
                        Object t = rawTimes.opt(k);
                        String clock = t instanceof JSONObject
                                ? ((JSONObject) t).optString("time", "") : String.valueOf(t);
                        if (clock != null && !clock.isEmpty()) times.put(clock);
                    }
                }
                if (times.length() == 0) {
                    JSONArray schedules = seg.optJSONArray("schedules");
                    if (schedules != null) {
                        for (int k = 0; k < schedules.length(); k++) {
                            JSONObject t = schedules.optJSONObject(k);
                            if (t == null) continue;
                            String clock = t.optString("time", "");
                            if (!clock.isEmpty()) times.put(clock);
                        }
                    }
                }
                String interval = seg.optString("depIntervalTips", "");
                String from = seg.optString("fTime", "");
                String to = seg.optString("eTime", "");
                if (times.length() == 0 && interval.isEmpty() && from.isEmpty() && to.isEmpty()) continue;
                JSONObject item = new JSONObject();
                item.put("from", from);
                item.put("to", to);
                item.put("interval", interval);
                item.put("times", times);
                segments.put(item);
            }
        }

        JSONObject line = data.optJSONObject("line");
        JSONObject out = new JSONObject();
        out.put("lineId", line == null ? detail.optString("lineId", lineId)
                : line.optString("lineId", detail.optString("lineId", lineId)));
        out.put("name", detail.optString("name", line == null ? "" : line.optString("name", "")));
        out.put("startSn", detail.optString("startSn", line == null ? "" : line.optString("startSn", "")));
        out.put("endSn", detail.optString("endSn", line == null ? "" : line.optString("endSn", "")));
        out.put("direction", detail.optInt("direction", 0));
        int tableType = data.optInt("timeTableType", block == null ? 0 : block.optInt("timeTableType", 0));
        out.put("mode", segments.length() > 0 ? "scheduled" : (tableType == 2 ? "interval" : "none"));
        out.put("source", source);
        out.put("title", block == null ? "" : block.optString("depTitle", ""));
        out.put("desc", block == null ? "" : block.optString("depDesc", ""));
        out.put("tip", block == null ? data.optString("tip", "") : block.optString("tip", ""));
        out.put("intervalM", block == null ? data.optInt("stnDepIntervalM", 0)
                : block.optInt("stnDepIntervalM", 0));
        out.put("segments", segments);
        return out;
    }

    /** 时刻表块里是否真的有班次（不能把「只有空分组」当成有数据）。 */
    private static boolean hasTimetableSegments(JSONObject block) {
        if (block == null) return false;
        JSONArray segs = block.optJSONArray("timetable");
        if (segs == null) return false;
        for (int i = 0; i < segs.length(); i++) {
            JSONObject seg = segs.optJSONObject(i);
            if (seg == null) continue;
            JSONArray times = seg.optJSONArray("times");
            JSONArray schedules = seg.optJSONArray("schedules");
            if ((times != null && times.length() > 0)
                    || (schedules != null && schedules.length() > 0)) return true;
        }
        return false;
    }

    /** 指定线路 + 站点的实时到站。 */
    /**
     * 到站时间整体延后 15 秒。
     *
     * <p>车来了/掌上公交给的 ETA 实测偏早 10~30 秒（车其实还没到，界面已经显示
     * 「即将进站」）。这里在**数据层**统一加 15 秒，所有消费方（站点卡、到站表、
     * 上车提醒播报、语音）都自动一致，不用在十几处文案里各改一遍。</p>
     *
     * <p>只给**正数** ETA 加偏移：{@code eta <= 0} 表示已经到站/无预测，
     * 加了会把「已到站」变成「还有 15 秒」，反而错。</p>
     */

    /** ETA 加偏移（正数才加，0 和负数原样保留语义）。 */

    private void ensureOrderMaps(String lineId) {
        if (lineId == null || lineId.isEmpty()) return;
        if (realToRawOrders.containsKey(lineId)) return;
        try { lineDetail(lineId); } catch (Exception ignored) {}
    }

    /** 上游 targetOrder 用的是原始站序；页面传进来的 order 是连续 specialOrder。 */
    private int rawTargetOrder(String lineId, JSONObject station) {
        int display = station.optInt("order", 0);
        int raw = station.optInt("rawOrder", 0);
        if (raw > 0 && raw < 999) return raw;
        if (station.optBoolean("suspended", false)) return display;
        ensureOrderMaps(lineId);
        Map<Integer, Integer> m = realToRawOrders.get(lineId);
        if (m != null) {
            Integer mapped = m.get(display);
            if (mapped != null && mapped > 0 && mapped < 999) return mapped;
        }
        return raw > 0 ? raw : display;
    }

    /** 上游 buses[].order 是原始站序，换成页面连续站序后再交给前端。 */
    private int realBusOrder(String lineId, int rawOrder) {
        if (rawOrder <= 0 || rawOrder >= 999) return rawOrder;
        ensureOrderMaps(lineId);
        Map<Integer, Integer> m = rawToRealOrders.get(lineId);
        if (m != null) {
            Integer mapped = m.get(rawOrder);
            if (mapped != null) return mapped;
        }
        return rawOrder;
    }

    public JSONArray arrivals(String lineId, JSONObject station) throws Exception {
        /* 「不停靠」站不会再有车到，别再把相邻站的预测挂到它下面。 */
        if (station.optBoolean("suspended", false)) return new JSONArray();
        int displayOrder = station.getInt("order");
        int targetOrder = rawTargetOrder(lineId, station);
        LinkedHashMap<String, String> extra = new LinkedHashMap<>();
        extra.put("cshow", "busDetail");
        extra.put("specail", "0");
        extra.put("specialType", "undefined");
        extra.put("lineId", lineId);
        extra.put("targetOrder", String.valueOf(targetOrder));
        extra.put("specialTargetOrder", String.valueOf(displayOrder));
        extra.put("stationId", station.optString("stationId"));
        String lat = String.valueOf(station.optDouble("lat", 0));
        String lng = String.valueOf(station.optDouble("lng", 0));
        extra.put("lat", lat);
        extra.put("lng", lng);
        extra.put("geo_lat", lat);
        extra.put("geo_lng", lng);
        extra.put("userId", "");
        extra.put("h5Id", "");
        extra.put("unionId", "");
        extra.put("accountId", "");
        extra.put("secret", "");

        JSONObject data = call("line!encryptedBusDetail.action", extra);
        return parseArrivals(lineId, station, data);
    }

    /** 把 encryptedBusDetail 的 buses 解析成前端用的到站列表（arrivals / stationStatus 共用）。 */
    private JSONArray parseArrivals(String lineId, JSONObject station, JSONObject data) throws Exception {
        int displayOrder = station.optInt("order", 0);
        JSONArray buses = data.optJSONArray("buses");
        JSONArray out = new JSONArray();
        if (buses == null) return out;

        List<JSONObject> list = new ArrayList<>();
        /* 环线上「已过站」的车不算真的过去了：绕一圈还会回来。
           先把它们的站序记下来，所有车都"已过站"时用绕环距离兜底。 */
        List<Integer> behind = new ArrayList<>();
        for (int i = 0; i < buses.length(); i++) {
            JSONObject bus = buses.getJSONObject(i);
            double distance = bus.optDouble("distanceToWaitStn", -1);
            if (distance < 0) {           // 已过站
                int passedRaw = bus.optInt("order", 0);
                if (passedRaw > 0) behind.add(realBusOrder(lineId, passedRaw));
                continue;
            }
            int busOrder = realBusOrder(lineId, bus.optInt("order", 0));
            JSONObject travel = new JSONObject();
            JSONArray travels = bus.optJSONArray("travels");
            if (travels != null && travels.length() > 0) travel = travels.getJSONObject(0);

            JSONObject item = new JSONObject();
            item.put("busId", bus.optString("busId"));
            item.put("plate", bus.optString("licence"));
            item.put("order", busOrder);
            /* 车的真实 GPS 位置：前端用它算「车到每一站还有多少米」，
               不再只靠离散 order 判「已过」——堵车时 order 会先跳。 */
            item.put("lat", bus.optDouble("lat", 0));
            item.put("lng", bus.optDouble("lng", 0));
            item.put("stationsAway", Math.max(0, displayOrder - busOrder));
            item.put("distanceMeters", Math.round(distance));
            int eta = travel.optInt("travelTime", -1);
            item.put("etaSeconds", eta > 0 ? eta : JSONObject.NULL);
            item.put("arrivalAt", travel.has("arrivalTime") ? travel.optLong("arrivalTime") : JSONObject.NULL);
            list.add(item);
        }
        java.util.Collections.sort(list, new java.util.Comparator<JSONObject>() {
            @Override
            public int compare(JSONObject a, JSONObject b) {
                return Integer.compare(a.optInt("stationsAway"), b.optInt("stationsAway"));
            }
        });
        for (JSONObject item : list) out.put(item);

        /* 环线兜底：这一站前面一辆车都没有（环线上早段的站常态），
           按「绕一圈还要几站」找最近的一辆车。
           例：K1 线 30 站，车在第 28 站，你在第 2 站 → (2-28+30)%30 = 4 站。
           没有 ETA（接口不给），stationsAway 照给，wrapped=true 供界面区分。 */
        if (out.length() == 0 && station.optBoolean("loop", false) && !behind.isEmpty()) {
            int loopLen = station.optInt("loopLen", 0);
            if (loopLen > 1 && displayOrder > 0) {
                int bestOrder = 0;
                int bestAway = Integer.MAX_VALUE;
                for (int i = 0; i < behind.size(); i++) {
                    int busOrder = behind.get(i);
                    int away = ((displayOrder - busOrder) % loopLen + loopLen) % loopLen;
                    if (away == 0) away = loopLen;      // 同一站 = 一整圈
                    if (away < bestAway) { bestAway = away; bestOrder = busOrder; }
                }
                if (bestOrder > 0) {
                    JSONObject item = new JSONObject();
                    item.put("busId", "");
                    item.put("plate", "");
                    item.put("order", bestOrder);
                    item.put("stationsAway", bestAway);
                    item.put("distanceMeters", -1);
                    item.put("etaSeconds", JSONObject.NULL);
                    item.put("arrivalAt", JSONObject.NULL);
                    item.put("wrapped", true);
                    out.put(item);
                }
            }
        }
        return out;
    }

    /**
     * 某一站的完整状态：车辆列表 + 车来了自己的「上一班…前过站」文案。
     *
     * 车来了的 line!encryptedBusDetail.action 在 buses 之外还返回：
     *   depDesc         "上一班20分钟前过站"（已过站时才有）
     *   preArrivalTime  "03:26~03:36"（下一班发车区间，等待发车时）
     *   departLeft      下一班发车时刻（epoch ms）
     * arrivals() 只把 buses 挑出来，这些文案就丢了 —— 前端因此显示不出
     * 「上一辆开走多久」。这里原样带出去。
     */
    public JSONObject stationStatus(String lineId, JSONObject station) throws Exception {
        int displayOrder = station.getInt("order");
        int targetOrder = rawTargetOrder(lineId, station);
        LinkedHashMap<String, String> extra = new LinkedHashMap<>();
        extra.put("cshow", "busDetail");
        extra.put("specail", "0");
        extra.put("specialType", "undefined");
        extra.put("lineId", lineId);
        extra.put("targetOrder", String.valueOf(targetOrder));
        extra.put("specialTargetOrder", String.valueOf(displayOrder));
        extra.put("stationId", station.optString("stationId"));
        String lat = String.valueOf(station.optDouble("lat", 0));
        String lng = String.valueOf(station.optDouble("lng", 0));
        extra.put("lat", lat);
        extra.put("lng", lng);
        extra.put("geo_lat", lat);
        extra.put("geo_lng", lng);
        extra.put("userId", "");
        extra.put("h5Id", "");
        extra.put("unionId", "");
        extra.put("accountId", "");
        extra.put("secret", "");

        JSONObject data = call("line!encryptedBusDetail.action", extra);
        JSONObject out = new JSONObject();
        out.put("depDesc", data.optString("depDesc", ""));
        out.put("preArrivalTime", data.optString("preArrivalTime", ""));
        out.put("departLeft", data.optLong("departLeft", 0));
        out.put("departRight", data.optLong("departRight", 0));
        out.put("depIntervalM", data.optInt("depIntervalM", -1));
        out.put("intervalLeft", data.optInt("intervalLeft", -1));
        out.put("intervalRight", data.optInt("intervalRight", -1));
        out.put("preStartTime", data.optString("preStartTime", ""));
        out.put("predictionText", data.optString("predictionText", ""));
        /* 首末班：前端据此判「不在运营时段」和「首班前半小时显示发车时间」。 */
        JSONObject lineObj = data.optJSONObject("line");
        out.put("firstTime", lineObj == null ? "" : lineObj.optString("firstTime", ""));
        out.put("lastTime", lineObj == null ? "" : lineObj.optString("lastTime", ""));
        out.put("buses", parseArrivals(lineId, station, data));
        return out;
    }

    /**
     * 附近**物理**站点（和车来了 App 首页一致）。
     *
     * 关键区别：`stop!homePageInfo` 只回最近 3 个站，而且同名站（「招呼站」
     * 这种整条线共用一个 sId）无法区分物理位置；车来了 App 用的是
     * `stop!nearPhysicalStns`，一次回全部附近站点，并用 physicalStId
     * 唯一标识每一个物理站台。实测同一坐标下 22 个站点，其中「招呼站」
     * 一个 sId 对应 6 个不同坐标 —— 这就是之前线路混进错误卡片的根源。
     *
     * 返回：[{physicalStId, sId, name, lat, lng, distanceMeters, namesakeStId}]
     */
    public JSONObject nearbyPhysical(double lat, double lng) throws Exception {
        LinkedHashMap<String, String> extra = new LinkedHashMap<>();
        extra.put("lat", String.valueOf(lat));
        extra.put("lng", String.valueOf(lng));
        extra.put("geo_lat", String.valueOf(lat));
        extra.put("geo_lng", String.valueOf(lng));
        JSONObject data = call("stop!nearPhysicalStns.action", extra);

        JSONArray list = new JSONArray();
        JSONArray raw = data.optJSONArray("nearStations");
        if (raw != null) {
            for (int i = 0; i < raw.length(); i++) {
                JSONObject st = raw.optJSONObject(i);
                if (st == null) continue;
                JSONObject item = new JSONObject();
                /* physicalStId 是物理站台唯一键；老接口没有就退回 sId+坐标 */
                String pid = st.optString("physicalStId", "");
                if (pid.isEmpty()) {
                    pid = st.optString("sId", "") + "@"
                            + st.optDouble("lat", 0) + "," + st.optDouble("lng", 0);
                }
                item.put("physicalStId", pid);
                item.put("stationId", st.optString("sId", ""));
                item.put("name", st.optString("sn", ""));
                item.put("lat", st.optDouble("lat", 0));
                item.put("lng", st.optDouble("lng", 0));
                item.put("distanceMeters", st.optInt("distance", -1));
                item.put("namesakeStId", st.optString("namesakeStId", ""));
                list.put(item);
            }
        }
        JSONObject out = new JSONObject();
        out.put("stops", list);
        out.put("userLat", data.optDouble("userLat", lat));
        out.put("userLng", data.optDouble("userLng", lng));
        return out;
    }

    /**
     * 附近站点 + 各线路最近一辆车的到站。
     *
     * 数据源对齐参考 App（Trackr）：{@code stop!encryptedHomePage.action}
     * （type=5、permission=0）。和旧接口的区别很关键：
     * 旧 stop!homePageInfo.action（type=1）的 nearSts[].lines 是空数组，
     * 只有顶层 lines 里「有实时车」的线路才带 endSn（方向）；
     * encryptedHomePage 的 nearSts[].lines[] 每条都带完整 line 对象
     * （endSn/startSn/firstTime/lastTime/direction）和 stnStates（最多 3 辆，
     * travelTime 秒、value 站数）—— 首页每条线路的方向直接来自这里，
     * 没实时车的线路也能显示方向，不用再按站名去反查。
     */
    public JSONObject nearby(double lat, double lng, int limit) throws Exception {
        try {
            JSONObject r = nearbyFromHomePage(lat, lng);
            if (r != null && r.optJSONArray("stops") != null && r.optJSONArray("stops").length() > 0) {
                return r;
            }
        } catch (Exception ignored) {
            /* 个别城市/接口抖动：退回旧接口，保证首页不是空白 */
        }
        return nearbyLegacy(lat, lng);
    }

    /** 线路站序 → 站点 sId 缓存：校验 nearby 里「这条线是不是真的停这一站」。 */
    private static final ConcurrentHashMap<String, LineStationIndex> LINE_STATION_CACHE =
            new ConcurrentHashMap<>();
    private static final long LINE_STATION_TTL = 6 * 3600 * 1000L;

    /** 线路道路几何缓存：lineId → {时间, JSONObject}（12 小时） */
    private static final ConcurrentHashMap<String, Object[]> LINE_PATH_CACHE = new ConcurrentHashMap<>();

    private static final class LineStationIndex {
        final long at;
        final HashMap<Integer, String> sidByOrder;
        final HashMap<Integer, double[]> coordByOrder;
        LineStationIndex(long at, HashMap<Integer, String> sidByOrder, HashMap<Integer, double[]> coordByOrder) {
            this.at = at;
            this.sidByOrder = sidByOrder;
            this.coordByOrder = coordByOrder;
        }
    }

    /**
     * 取一条线「站序 → 站点 sId」表（缓存 6 小时）。
     *
     * encryptedHomePage 的 nearSts[].lines[] 会把线路挂到名字相近的站上
     * （实测都江堰201A 被挂到「龙溪村委会」，它真正的站在 sId 028-23801
     * 「龙溪村村委会」），拿线路自己的站表按 targetStation.order 核对 sId
     * 才能发现串线。取不到返回 null，调用方保留原样（宁可多显示，不能删真线路）。
     */
    private HashMap<Integer, String> lineStationSids(String lineId) {
        LineStationIndex hit = LINE_STATION_CACHE.get(lineId);
        if (hit != null && System.currentTimeMillis() - hit.at < LINE_STATION_TTL) {
            return hit.sidByOrder;
        }
        try {
            LinkedHashMap<String, String> extra = new LinkedHashMap<>();
            extra.put("lineId", lineId);
            extra.put("lat", "");
            extra.put("lng", "");
            extra.put("geo_lat", "");
            extra.put("geo_lng", "");
            JSONObject data = call("line!encryptedLineDetail.action", extra);
            JSONArray stations = data.optJSONArray("stations");
            HashMap<Integer, String> map = new HashMap<>();
            HashMap<Integer, double[]> coords = new HashMap<>();
            HashMap<Integer, Integer> rawToReal = new HashMap<>();
            HashMap<Integer, Integer> realToRaw = new HashMap<>();
            if (stations != null) {
                for (int i = 0; i < stations.length(); i++) {
                    JSONObject st = stations.optJSONObject(i);
                    if (st == null) continue;
                    String sid = st.optString("sId", "");
                    int raw = st.optInt("order", 0);
                    int real = st.has("specialOrder") && !st.isNull("specialOrder")
                            ? st.optInt("specialOrder", raw) : raw;
                    if (raw > 0 && raw < 999) {
                        rawToReal.put(raw, real);
                        realToRaw.put(real, raw);
                    }
                    if (!sid.isEmpty()) {
                        map.put(real, sid);
                        if (raw != real) map.put(raw, sid);
                    }
                    double wlat = st.optDouble("wgsLat", 0);
                    double wlng = st.optDouble("wgsLng", 0);
                    if ((wlat != 0 || wlng != 0) && !Double.isNaN(wlat) && !Double.isNaN(wlng)) {
                        double[] c = new double[]{wlat, wlng};
                        coords.put(real, c);
                        if (raw != real) coords.put(raw, c);
                    }
                }
            }
            if (map.isEmpty()) return null;
            /* 顺手把 raw/special 站序映射补齐：首页 stationStatus 的 rawTargetOrder
               就不用再为每条线单独拉一次线路详情，冷启动补到站时间会快很多。 */
            if (!realToRaw.isEmpty()) {
                rawToRealOrders.putIfAbsent(lineId, rawToReal);
                realToRawOrders.putIfAbsent(lineId, realToRaw);
            }
            LINE_STATION_CACHE.put(lineId, new LineStationIndex(System.currentTimeMillis(), map, coords));
            return map;
        } catch (Exception e) {
            return null;
        }
    }

    /**
     * 剔除串到别的站的线路。
     *
     * 车来了 nearSts[].lines[] 会把同名 / 名字只差一个字的站的线路混在一起
     * （都江堰201A 挂到「龙溪村委会」卡上，实际它停的是「龙溪村村委会」）。
     * 用线路自己的站表核对 targetStation.order 对应的 sId：对不上就剔除，
     * 同时重算该站的 lineNameList / lineNames。站表拿不到、站序对不上时保留原样。
     */
    private void filterMisattributedLines(JSONArray stops) throws Exception {
        LinkedHashSet<String> ids = new LinkedHashSet<>();
        for (int i = 0; i < stops.length(); i++) {
            JSONObject stop = stops.optJSONObject(i);
            JSONArray arr = stop == null ? null : stop.optJSONArray("arrivals");
            if (arr == null) continue;
            for (int k = 0; k < arr.length(); k++) {
                JSONObject item = arr.optJSONObject(k);
                String lid = item == null ? "" : item.optString("lineId", "");
                if (!lid.isEmpty()) ids.add(lid);
            }
        }
        if (ids.isEmpty()) return;

        List<String> need = new ArrayList<>();
        for (String lid : ids) {
            LineStationIndex hit = LINE_STATION_CACHE.get(lid);
            if (hit == null || System.currentTimeMillis() - hit.at >= LINE_STATION_TTL) need.add(lid);
        }
        if (need.size() == 1) {
            lineStationSids(need.get(0));
        } else if (need.size() > 1) {
            ExecutorService pool = Executors.newFixedThreadPool(Math.min(6, need.size()));
            List<Future<?>> futures = new ArrayList<>();
            for (final String lid : need) {
                futures.add(pool.submit(new Runnable() {
                    @Override
                    public void run() {
                        lineStationSids(lid);
                    }
                }));
            }
            for (Future<?> f : futures) {
                try { f.get(); } catch (Exception ignored) {}
            }
            pool.shutdown();
        }

        for (int i = 0; i < stops.length(); i++) {
            JSONObject stop = stops.optJSONObject(i);
            if (stop == null) continue;
            JSONArray arr = stop.optJSONArray("arrivals");
            if (arr == null || arr.length() == 0) continue;
            String sid = stop.optString("stationId", "");
            JSONArray kept = new JSONArray();
            JSONArray names = new JSONArray();
            LinkedHashSet<String> seenName = new LinkedHashSet<>();
            StringBuilder join = new StringBuilder();
            for (int k = 0; k < arr.length(); k++) {
                JSONObject item = arr.optJSONObject(k);
                if (item == null) continue;
                LineStationIndex idx = LINE_STATION_CACHE.get(item.optString("lineId", ""));
                String realSid = idx == null ? null
                        : idx.sidByOrder.get(item.optInt("stationOrder", 0));
                if (realSid != null && !sid.isEmpty() && !realSid.equals(sid)) continue;
                kept.put(item);
                String nm = item.optString("lineName", "");
                if (!nm.isEmpty() && seenName.add(nm)) {
                    names.put(nm);
                    if (join.length() > 0) join.append("、");
                    join.append(nm);
                }
            }
            stop.put("arrivals", kept);
            stop.put("lineNameList", names);
            stop.put("lineNames", join.toString());
        }
    }

    private static boolean isGenericStopName(String name) {
        String n = name == null ? "" : name.trim();
        return "招呼站".equals(n) || "临时上下客处".equals(n) || "临时站".equals(n) || "招呼".equals(n);
    }

    private static double haversineMeters(double lat1, double lng1, double lat2, double lng2) {
        double R = 6371000;
        double dLat = Math.toRadians(lat2 - lat1);
        double dLng = Math.toRadians(lng2 - lng1);
        double a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
                Math.cos(Math.toRadians(lat1)) * Math.cos(Math.toRadians(lat2)) *
                        Math.sin(dLng / 2) * Math.sin(dLng / 2);
        return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
    }

    /**
     * 「招呼站」这类通用站名在接口里按站名 + 共享 sId 归成一张卡（namesakeStSize=27），
     * 但同一条线多个招呼站坐标不同。按每条线 targetStation.order 在自家站表里的坐标
     * 拆成独立卡片：同一坐标的线路放同一张卡，距离按用户坐标重算，不再按站名归类。
     */
    private void splitGenericStopsByCoord(JSONArray stops, double userLat, double userLng) throws Exception {
        JSONArray out = new JSONArray();
        for (int i = 0; i < stops.length(); i++) {
            JSONObject stop = stops.optJSONObject(i);
            if (stop == null) continue;
            String name = stop.optString("name", "");
            JSONArray arr = stop.optJSONArray("arrivals");
            if (!isGenericStopName(name) || arr == null || arr.length() < 2) {
                out.put(stop);
                continue;
            }
            LinkedHashMap<String, JSONArray> groups = new LinkedHashMap<>();
            LinkedHashMap<String, double[]> groupCoords = new LinkedHashMap<>();
            JSONArray unknown = new JSONArray();
            for (int k = 0; k < arr.length(); k++) {
                JSONObject item = arr.optJSONObject(k);
                if (item == null) continue;
                String lineId = item.optString("lineId", "");
                LineStationIndex idx = LINE_STATION_CACHE.get(lineId);
                if (idx == null) {
                    lineStationSids(lineId);
                    idx = LINE_STATION_CACHE.get(lineId);
                }
                double[] c = idx == null ? null : idx.coordByOrder.get(item.optInt("stationOrder", 0));
                if (c == null || (c[0] == 0 && c[1] == 0)) {
                    unknown.put(item);
                    continue;
                }
                String key = Math.round(c[0] * 100000) + "," + Math.round(c[1] * 100000);
                JSONArray g = groups.get(key);
                if (g == null) {
                    g = new JSONArray();
                    groups.put(key, g);
                    groupCoords.put(key, c);
                }
                g.put(item);
            }
            if (groups.isEmpty()) {
                out.put(stop);
                continue;
            }
            int originalDist = stop.optInt("distanceMeters", -1);
            double limit = Math.max(1000, (originalDist > 0 ? originalDist : 0) + 300);
            List<JSONObject> split = new ArrayList<>();
            for (Map.Entry<String, JSONArray> e : groups.entrySet()) {
                double[] c = groupCoords.get(e.getKey());
                double dist = haversineMeters(userLat, userLng, c[0], c[1]);
                JSONObject ns = new JSONObject();
                ns.put("stationId", stop.optString("stationId", ""));
                ns.put("name", name);
                ns.put("distanceMeters", (int) Math.round(dist));
                ns.put("namesakeStSize", 1);
                ns.put("dispLineSize", e.getValue().length());
                ns.put("sortPolicy", stop.optString("sortPolicy", ""));
                ns.put("hasBusInfo", stop.optBoolean("hasBusInfo", false));
                ns.put("lat", c[0]);
                ns.put("lng", c[1]);
                JSONArray names = new JSONArray();
                LinkedHashSet<String> seenName = new LinkedHashSet<>();
                StringBuilder join = new StringBuilder();
                JSONArray gArr = e.getValue();
                for (int z = 0; z < gArr.length(); z++) {
                    JSONObject it = gArr.optJSONObject(z);
                    if (it == null) continue;
                    String nm = it.optString("lineName", "");
                    if (!nm.isEmpty() && seenName.add(nm)) {
                        names.put(nm);
                        if (join.length() > 0) join.append("、");
                        join.append(nm);
                    }
                }
                ns.put("lineNameList", names);
                ns.put("lineNames", join.toString());
                ns.put("arrivals", gArr);
                if (dist <= limit) split.add(ns);
            }
            if (split.isEmpty()) {
                out.put(stop);
                continue;
            }
            Collections.sort(split, new Comparator<JSONObject>() {
                @Override public int compare(JSONObject a, JSONObject b) {
                    return a.optInt("distanceMeters", 0) - b.optInt("distanceMeters", 0);
                }
            });
            for (JSONObject ns : split) out.put(ns);
            /* 查不到坐标的线路仍保留在一张兜底卡里，宁可多显示也不吞线路 */
            if (unknown.length() > 0) {
                JSONObject us = new JSONObject();
                us.put("stationId", stop.optString("stationId", ""));
                us.put("name", name);
                us.put("distanceMeters", stop.optInt("distanceMeters", -1));
                us.put("namesakeStSize", 1);
                us.put("dispLineSize", stop.optInt("dispLineSize", 0));
                us.put("sortPolicy", stop.optString("sortPolicy", ""));
                us.put("hasBusInfo", stop.optBoolean("hasBusInfo", false));
                us.put("lat", stop.optDouble("lat", 0));
                us.put("lng", stop.optDouble("lng", 0));
                JSONArray names = new JSONArray();
                LinkedHashSet<String> seenName = new LinkedHashSet<>();
                StringBuilder join = new StringBuilder();
                for (int z = 0; z < unknown.length(); z++) {
                    JSONObject it = unknown.optJSONObject(z);
                    if (it == null) continue;
                    String nm = it.optString("lineName", "");
                    if (!nm.isEmpty() && seenName.add(nm)) {
                        names.put(nm);
                        if (join.length() > 0) join.append("、");
                        join.append(nm);
                    }
                }
                us.put("lineNameList", names);
                us.put("lineNames", join.toString());
                us.put("arrivals", unknown);
                out.put(us);
            }
        }
        while (stops.length() > 0) stops.remove(0);
        for (int i = 0; i < out.length(); i++) stops.put(out.opt(i));
    }

    /** 新首页接口：每个站点带 full lines（含 endSn 方向）和 stnStates（实时）。 */
    private JSONObject nearbyFromHomePage(double lat, double lng) throws Exception {
        LinkedHashMap<String, String> extra = new LinkedHashMap<>();
        extra.put("type", "5");
        extra.put("act", "2");
        extra.put("permission", "0");
        extra.put("lat", String.valueOf(lat));
        extra.put("lng", String.valueOf(lng));
        extra.put("geo_lat", String.valueOf(lat));
        extra.put("geo_lng", String.valueOf(lng));
        JSONObject data = call("stop!encryptedHomePage.action", extra);
        JSONArray nearSts = data.optJSONArray("nearSts");
        if (nearSts == null) return null;

        JSONArray stops = new JSONArray();
        for (int i = 0; i < nearSts.length(); i++) {
            JSONObject st = nearSts.optJSONObject(i);
            if (st == null) continue;
            /* 地铁站不进公交首页（参考 App 同款过滤） */
            if (st.optInt("isSubway", 0) == 1) continue;

            JSONObject stop = new JSONObject();
            stop.put("stationId", st.optString("sId"));
            stop.put("name", st.optString("sn"));
            stop.put("distanceMeters", st.optInt("distance"));
            stop.put("namesakeStSize", st.optInt("namesakeStSize", 0));
            stop.put("dispLineSize", st.optInt("dispLineSize", 0));
            stop.put("sortPolicy", st.optString("sortPolicy", ""));
            stop.put("hasBusInfo", st.optBoolean("hasBusInfo", false));
            stop.put("lat", st.optDouble("lat", 0));
            stop.put("lng", st.optDouble("lng", 0));

            JSONArray lines = st.optJSONArray("lines");
            JSONArray own = new JSONArray();
            JSONArray names = new JSONArray();
            java.util.LinkedHashSet<String> seen = new java.util.LinkedHashSet<>();
            StringBuilder nameJoin = new StringBuilder();
            if (lines != null) {
                for (int k = 0; k < lines.length(); k++) {
                    JSONObject entry = lines.optJSONObject(k);
                    if (entry == null) continue;
                    JSONObject line = entry.optJSONObject("line");
                    if (line == null) continue;
                    String nm = line.optString("name", "");
                    if (nm.isEmpty()) continue;
                    if (seen.add(nm)) {
                        names.put(nm);
                        if (nameJoin.length() > 0) nameJoin.append("、");
                        nameJoin.append(nm);
                    }
                    JSONObject target = entry.optJSONObject("targetStation");
                    JSONObject item = new JSONObject();
                    item.put("stationId", st.optString("sId"));
                    item.put("stationName", st.optString("sn"));
                    item.put("stationOrder", target == null ? 0 : target.optInt("order", 0));
                    item.put("lineId", line.optString("lineId", ""));
                    item.put("lineName", nm);
                    item.put("toward", line.optString("endSn", ""));
                    item.put("firstTime", line.optString("firstTime", ""));
                    item.put("lastTime", line.optString("lastTime", ""));
                    /* 车来了在「等待发车」时给预测发车区间（entry.preStartTime
                       如 "13:55~14:05"，preArrivalTime 是到本站的预测），
                       以前这里写死空串，首页「暂无到站时间」就没得显示。
                       没车的线路靠这两个字段显示「预计下一辆发车时间」。 */
                    item.put("preStartTime", entry.optString("preStartTime", ""));
                    item.put("preArrivalTime", entry.optString("preArrivalTime",
                            line.optString("preArrivalTime", "")));
                    /* stnStates 按到站顺序排最多 3 辆车：挑最近一辆有效状态
                       （travelTime 秒 / value 还有几站）。全是 -1 就是没实时，
                       但 toward 照样有，首页能显示方向 +「暂无到站时间」。 */
                    JSONArray states = entry.optJSONArray("stnStates");
                    int away = -1;
                    int eta = -1;
                    if (states != null) {
                        for (int z = 0; z < states.length(); z++) {
                            JSONObject ss = states.optJSONObject(z);
                            if (ss == null) continue;
                            int v = ss.optInt("value", -1);
                            int t = ss.optInt("travelTime", -1);
                            if (v >= 0 || t > 0) { away = v; eta = t; break; }
                        }
                    }
                    if (away >= 0 || eta > 0) {
                        item.put("stationsAway", away >= 0 ? away : JSONObject.NULL);
                        item.put("etaSeconds", eta > 0 ? eta : JSONObject.NULL);
                        item.put("arrived", away == 0);
                    } else {
                        item.put("stationsAway", JSONObject.NULL);
                        item.put("etaSeconds", JSONObject.NULL);
                        item.put("arrived", false);
                    }
                    own.put(item);
                }
            }
            stop.put("lineNameList", names);
            stop.put("lineNames", nameJoin.toString());
            stop.put("arrivals", own);
            stops.put(stop);
        }
        /* 串线校验：把挂错站的线路剔掉（都江堰201A 不再出现在龙溪村委会） */
        filterMisattributedLines(stops);
        /* 招呼站等通用站名会共用一个 sId（一条线多个招呼站都是 028-4519），
           接口把它们按站名归成一张卡。这里按每条线 targetStation.order 的坐标拆成
           多个物理站台卡，不再按站名归类。 */
        splitGenericStopsByCoord(stops, lat, lng);
        JSONArray allArrivals = new JSONArray();
        for (int i = 0; i < stops.length(); i++) {
            JSONObject stop = stops.optJSONObject(i);
            JSONArray arr = stop == null ? null : stop.optJSONArray("arrivals");
            if (arr == null) continue;
            for (int k = 0; k < arr.length(); k++) {
                JSONObject item = arr.optJSONObject(k);
                if (item != null) allArrivals.put(item);
            }
        }
        JSONObject out = new JSONObject();
        out.put("stops", stops);
        out.put("allArrivals", allArrivals);
        return out;
    }

    /** 旧首页接口：个别城市 encryptedHomePage 没数据时兜底（type=1）。 */
    private JSONObject nearbyLegacy(double lat, double lng) throws Exception {
        LinkedHashMap<String, String> extra = new LinkedHashMap<>();
        extra.put("type", "1");
        extra.put("act", "2");
        extra.put("lat", String.valueOf(lat));
        extra.put("lng", String.valueOf(lng));
        extra.put("geo_lat", String.valueOf(lat));
        extra.put("geo_lng", String.valueOf(lng));
        JSONObject data = call("stop!homePageInfo.action", extra);

        JSONArray lines = data.optJSONArray("lines");
        JSONArray arrivals = new JSONArray();
        if (lines != null) {
            for (int i = 0; i < lines.length(); i++) {
                JSONObject entry = lines.getJSONObject(i);
                JSONObject target = entry.optJSONObject("targetStation");
                JSONObject state = entry.optJSONObject("stnState");
                if (target == null || state == null) continue;
                int stationsAway = Math.max(0, target.optInt("order", 0) - state.optInt("order", 0));
                JSONObject item = new JSONObject();
                item.put("stationId", target.optString("sId"));
                item.put("stationName", target.optString("sn"));
                item.put("stationOrder", target.optInt("order", 0));
                JSONObject line = entry.optJSONObject("line");
                item.put("lineId", line == null ? "" : line.optString("lineId"));
                item.put("lineName", line == null ? "" : line.optString("name"));
                item.put("firstTime", line == null ? "" : line.optString("firstTime"));
                item.put("lastTime", line == null ? "" : line.optString("lastTime"));
                item.put("preStartTime", entry.optString("preStartTime", ""));
                item.put("preArrivalTime", entry.optString("preArrivalTime", ""));
                item.put("toward", line == null ? "" : line.optString("endSn"));
                item.put("stationsAway", stationsAway);
                int eta = state.optInt("travelTime", -1);
                item.put("etaSeconds", eta > 0 ? eta : JSONObject.NULL);
                item.put("arrived", stationsAway == 0);
                arrivals.put(item);
            }
        }

        JSONArray nearSts = data.optJSONArray("nearSts");
        JSONArray stops = new JSONArray();
        if (nearSts != null) {
            /* 完全按车来了：nearSts 是服务端排好序的站点数组，每个元素就是
               官方首页一张卡。**不截断**——limit 是旧版自己加的，会把官方
               返回的站点砍掉，导致首页和车来了对不上。 */
            for (int i = 0; i < nearSts.length(); i++) {
                JSONObject st = nearSts.getJSONObject(i);
                JSONObject stop = new JSONObject();
                stop.put("stationId", st.optString("sId"));
                stop.put("name", st.optString("sn"));
                stop.put("distanceMeters", st.optInt("distance"));
                stop.put("lineNames", st.optString("lineNames"));
                /* 透传车来了官方的分组/排序元信息，前端据此还原官方首页 */
                stop.put("namesakeStSize", st.optInt("namesakeStSize", 0));
                stop.put("dispLineSize", st.optInt("dispLineSize", 0));
                stop.put("sortPolicy", st.optString("sortPolicy", ""));
                stop.put("hasBusInfo", st.optBoolean("hasBusInfo", false));
                /* 该站全部线路名（含没有实时数据的那几条）：
                   首页三列网格要靠它把「这个站的所有线路」都列出来。 */
                JSONArray nameList = st.optJSONArray("lineNameList");
                JSONArray names = new JSONArray();
                if (nameList != null) {
                    for (int q = 0; q < nameList.length(); q++) names.put(nameList.optString(q));
                }
                /* 站点经纬度：首页的 🧭 导航按钮要用（没有就点不了） */
                stop.put("lat", st.optDouble("lat", 0));
                stop.put("lng", st.optDouble("lng", 0));
                JSONArray own = new JSONArray();
                for (int k = 0; k < arrivals.length(); k++) {
                    JSONObject a = arrivals.getJSONObject(k);
                    if (st.optString("sId").equals(a.optString("stationId"))) own.put(a);
                }
                stop.put("arrivals", own);
                stop.put("lineNameList", names);
                stops.put(stop);
            }
        }
        splitGenericStopsByCoord(stops, lat, lng);
        JSONObject out = new JSONObject();
        out.put("stops", stops);
        out.put("allArrivals", arrivals);
        return out;
    }

    /**
     * 单车逐站时间矩阵。
     *
     * 接口只给「某站即将到站的车」，不直接给某辆车到后续各站的时间；
     * 所以对 fromOrder 之后的每一站分别查一次，再按 busId 把同一辆车串起来。
     * window 控制往后看几站（每站一次请求，4 路并发）。
     */
    public JSONObject stationMatrix(String lineId, int fromOrder, int window) throws Exception {
        JSONObject detail = lineDetail(lineId);
        JSONArray allStations = detail.getJSONArray("stations");

        // 先探一次「你点的这一站」，看车已经开到哪了：
        // 窗口要以车的位置为起点，而不是以你点的那站为起点，
        // 否则点终点站就等于只能看到终点站。
        int startOrder = fromOrder;
        JSONObject probeStation = null;
        for (int i = 0; i < allStations.length(); i++) {
            JSONObject station = allStations.getJSONObject(i);
            if (station.getInt("order") == fromOrder) { probeStation = station; break; }
        }
        if (probeStation != null) {
            try {
                JSONArray probe = arrivals(lineId, probeStation);
                for (int i = 0; i < probe.length(); i++) {
                    int busOrder = probe.getJSONObject(i).optInt("order", Integer.MAX_VALUE);
                    if (busOrder > 0) startOrder = Math.min(startOrder, busOrder);
                }
            } catch (Exception ignored) {
                // 探测失败就退回用你点的站
            }
        }
        startOrder = Math.max(1, startOrder);

        final int windowStart = startOrder;
        List<JSONObject> targets = new ArrayList<>();
        for (int i = 0; i < allStations.length() && targets.size() < window; i++) {
            JSONObject station = allStations.getJSONObject(i);
            if (station.getInt("order") >= windowStart) targets.add(station);
        }
        if (targets.isEmpty()) throw new ApiException("这条线路上没有可查询的站点");

        ExecutorService pool = Executors.newFixedThreadPool(Math.min(6, targets.size()));
        List<Future<JSONArray>> futures = new ArrayList<>();
        for (final JSONObject station : targets) {
            futures.add(pool.submit(new Callable<JSONArray>() {
                @Override
                public JSONArray call() throws Exception {
                    return arrivals(lineId, station);
                }
            }));
        }

        // busId → (stationOrder → 该车在这一站的到站信息)
        LinkedHashMap<String, JSONObject> buses = new LinkedHashMap<>();
        LinkedHashMap<String, TreeMap<Integer, JSONObject>> times = new LinkedHashMap<>();

        for (int i = 0; i < futures.size(); i++) {
            JSONObject station = targets.get(i);
            JSONArray busesAtStation;
            try {
                busesAtStation = futures.get(i).get();
            } catch (Exception e) {
                continue; // 单站失败不影响整体
            }
            for (int k = 0; k < busesAtStation.length(); k++) {
                JSONObject bus = busesAtStation.getJSONObject(k);
                /* 环线兜底造出来的「绕环车」没有真实 busId 和时间，不能进逐站矩阵 */
                if (bus.optBoolean("wrapped", false)) continue;
                String key = bus.optString("busId", "");
                if (key.isEmpty()) key = "order-" + bus.optInt("order");
                if (!buses.containsKey(key)) {
                    JSONObject meta = new JSONObject();
                    meta.put("busId", key);
                    meta.put("plate", bus.optString("plate"));
                    meta.put("order", bus.optInt("order"));
                    meta.put("lat", bus.optDouble("lat", 0));
                    meta.put("lng", bus.optDouble("lng", 0));
                    buses.put(key, meta);
                    times.put(key, new TreeMap<Integer, JSONObject>());
                }
                JSONObject slice = new JSONObject();
                slice.put("order", station.getInt("order"));
                slice.put("name", station.getString("name"));
                slice.put("etaSeconds", bus.optInt("etaSeconds", -1));
                slice.put("arrivalAt", bus.opt("arrivalAt"));
                /* 车到**这一站**还有多少米（车来了的 distanceToWaitStn）。
                   以前只在 arrivals 里带出去、没进逐站矩阵，所以到站表拿不到米数。
                   车已经驶过本站时该值是负的，前端据此判断「已过」。 */
                slice.put("distanceMeters", bus.optInt("distanceMeters", -1));
                times.get(key).put(station.getInt("order"), slice);
            }
        }
        pool.shutdown();

        JSONArray stationsOut = new JSONArray();
        for (int i = 0; i < allStations.length(); i++) {
            JSONObject station = allStations.getJSONObject(i);
            stationsOut.put(new JSONObject()
                    .put("order", station.getInt("order"))
                    .put("name", station.getString("name"))
                    .put("stationId", station.optString("stationId"))
                    .put("rawOrder", station.optInt("rawOrder", station.optInt("order", 0)))
                    .put("metros", station.optJSONArray("metros") == null
                            ? new JSONArray() : station.optJSONArray("metros"))
                    .put("stationTags", station.optJSONArray("stationTags") == null
                            ? new JSONArray() : station.optJSONArray("stationTags"))
                    .put("lat", station.optDouble("lat", 0))
                    .put("lng", station.optDouble("lng", 0))
                    .put("suspended", station.optBoolean("suspended", false))
                    .put("loop", station.optBoolean("loop", false))
                    .put("loopLen", station.optInt("loopLen", 0)));
        }
        int terminusOrder = allStations.getJSONObject(allStations.length() - 1).getInt("order");
        /* 环线：首末站是同一站，车到「终点」会继续绕回去，不能剔除。
           只看首个站点的 loop 标记即可（同一个站表，标记一致）。 */
        boolean isLoopLine = allStations.length() > 0
                && allStations.getJSONObject(0).optBoolean("loop", false);
        int queriedFrom = targets.get(0).getInt("order");
        int queriedTo = targets.get(targets.size() - 1).getInt("order");

        List<JSONObject> busList = new ArrayList<>(buses.values());
        // 车序小的（离起点近、刚过站）排在后面，离当前站最近的排前面
        Collections.sort(busList, new Comparator<JSONObject>() {
            @Override
            public int compare(JSONObject a, JSONObject b) {
                return Integer.compare(b.optInt("order"), a.optInt("order"));
            }
        });

        JSONArray busesOut = new JSONArray();
        for (JSONObject meta : busList) {
            int busOrderPre = meta.optInt("order");
            TreeMap<Integer, JSONObject> map = times.get(meta.getString("busId"));
            /* 车真的跑完全程才结束运营，不再算「在途车辆」。
               注意不能用 order >= 终点站序 —— 车刚过倒数第二站时 order 就已经
               等于终点站序了，那样会让它在路上凭空消失（见 busFinishedLine）。
               环线例外：绕回去还会再开，保留。 */
            if (!isLoopLine && busFinishedLine(busOrderPre, terminusOrder, map)) continue;

            JSONObject item = new JSONObject(meta.toString());
            int busOrder = meta.optInt("order");
            JSONArray slices = new JSONArray();
            for (JSONObject station : targets) {
                int order = station.getInt("order");
                JSONObject slice = map.get(order);
                if (slice == null) {
                    slice = new JSONObject()
                            .put("order", order)
                            .put("name", station.getString("name"))
                            .put("etaSeconds", JSONObject.NULL)
                            .put("arrivalAt", JSONObject.NULL);
                }
                /* 「已过」不能只看 order < busOrder：车来了对「还没到的站」才给
                   travels（travelTime/arrivalTime），对已过站返回空的 travels。
                   所以判据是「这一站有没有真实预测」：
                     - travels 有数据（etaSeconds >= 0）→ 车会到，没到过
                     - distanceToWaitStn >= 0（车还在这一站或之前）→ 没到过
                     - 两者都没有、且 order 比车序小 → 才真的已过。
                   以前只看 order，车堵在路上时 order 被上游记大了就误标「已过」，
                   本 APP 显示已过、车来了却还显示「1 分钟」，两边对不上。 */
                /* etaSeconds = -1 是「这一轮没给预测」的哨兵，不是有效预测。
                   以前写成 >= 0 把 -1 也算成有预测，于是已过站被标成「没预测」
                   而不是「已过」（用户截图里 13 站显示「—」就是这个）。 */
                int etaVal = slice.optInt("etaSeconds", -1);
                int distVal = slice.optInt("distanceMeters", -1);
                /* 有预测 = 还给了正 ETA，或距离是正数（车还在这一站之前）。
                   dist == 0 时车就停在站上，算「到了」不算「还没到」；
                   对已过的站上游给的是 -1，不会误判。 */
                boolean hasPrediction = etaVal > 0 || distVal > 0;
                slice.put("passed", (order < busOrder) && !hasPrediction);
                slices.put(slice);
            }
            item.put("times", slices);
            item.put("stationsAway", Math.max(0, fromOrder - busOrder));
            item.put("stationsToEnd", Math.max(0, terminusOrder - busOrder));
            item.put("passedSelected", busOrder > fromOrder);
            item.put("terminusOrder", terminusOrder);
            busesOut.put(item);
        }

        JSONObject lineOut = new JSONObject();
        lineOut.put("lineId", detail.optString("lineId"));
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
        out.put("stations", stationsOut);
        out.put("buses", busesOut);
        out.put("queriedFrom", queriedFrom);
        out.put("queriedTo", queriedTo);
        /* 车来了路况分段跟着矩阵一起回前端（stationMatrix 每次都重新拉 lineDetail） */
        JSONArray roadsOut = detail.optJSONArray("roads");
        out.put("roads", roadsOut == null ? new JSONArray() : roadsOut);
        out.put("traffic", detail.optInt("traffic", 0));
        return out;
    }

    // ---------------------------------------------------------------- 协议底层

    private JSONObject call(String endpoint, LinkedHashMap<String, String> extra) throws Exception {
        return call(BASE, endpoint, extra);
    }

    /** 网络/上游临时故障的重试次数（业务错误码也算，见下面的注释）。 */
    private static final int RETRIES = 2;

    /**
     * 支持自定义域名前缀（换乘规划在 /api/transfer/ 下）。
     *
     * <p>带重试：车来了的业务错误码（status=01/02）实测是**上游临时故障**
     * （常见于短时间请求过密被限流），隔几百毫秒再问多半就正常了。
     * 以前这里一次就抛，导致界面上「偶发失败」，用户只能手动点刷新。</p>
     */
    private JSONObject call(String base, String endpoint, LinkedHashMap<String, String> extra) throws Exception {
        Exception last = null;
        for (int attempt = 0; attempt <= RETRIES; attempt++) {
            try {
                return callOnce(base, endpoint, extra);
            } catch (ApiException e) {
                last = e;
                /* 明确的「查无此项」不值得重试（业务上就是没有） */
                String msg = e.getMessage() == null ? "" : e.getMessage();
                if (msg.contains("无结果") || msg.contains("没有")) break;
                if (attempt < RETRIES) {
                    try { Thread.sleep(400L * (attempt + 1)); } catch (InterruptedException ie) {
                        Thread.currentThread().interrupt();
                        break;
                    }
                }
            } catch (IOException e) {
                /* 连接/读超时、DNS 临时失败也属于「偶发失败」：
                   以前只 catch ApiException，网络异常直接抛给页面，
                   首页就停在「正在获取附近站点」十几秒后弹一段英文并停住。
                   这类异常重试一次通常就能恢复。 */
                last = e;
                if (attempt < RETRIES) {
                    try { Thread.sleep(400L * (attempt + 1)); } catch (InterruptedException ie) {
                        Thread.currentThread().interrupt();
                        break;
                    }
                }
            }
        }
        throw last == null ? new ApiException("接口请求失败") : last;
    }

    private JSONObject callOnce(String base, String endpoint, LinkedHashMap<String, String> extra) throws Exception {
        LinkedHashMap<String, String> params = new LinkedHashMap<>(BASE_PARAMS);
        params.put("cityId", cityId);
        params.put("localCityId", cityId);
        if (extra != null) params.putAll(extra);
        params.put("cryptoSign", sign(params));

        String raw = httpGet(base + endpoint + "?" + buildQuery(params));
        JSONObject envelope = extractJson(raw);
        JSONObject jsonr = envelope.optJSONObject("jsonr");
        if (jsonr == null) throw new ApiException("接口返回异常");
        String status = jsonr.optString("status", "");
        if (!status.isEmpty() && !"00".equals(status) && !"0".equals(status) && !"0000".equals(status)) {
            throw new ApiException(jsonr.optString("errmsg", "接口状态 " + status));
        }
        JSONObject data = jsonr.optJSONObject("data");
        if (data == null) return new JSONObject();
        String encrypted = data.optString("encryptResult", "");
        if (!encrypted.isEmpty()) return new JSONObject(decrypt(encrypted));
        return data;
    }

    private static String buildQuery(LinkedHashMap<String, String> params) throws Exception {
        StringBuilder sb = new StringBuilder();
        for (Map.Entry<String, String> entry : params.entrySet()) {
            if (sb.length() > 0) sb.append('&');
            sb.append(URLEncoder.encode(entry.getKey(), "UTF-8"));
            sb.append('=');
            sb.append(URLEncoder.encode(entry.getValue() == null ? "" : entry.getValue(), "UTF-8"));
        }
        return sb.toString();
    }

    private static String sign(LinkedHashMap<String, String> params) throws Exception {
        StringBuilder sb = new StringBuilder();
        for (Map.Entry<String, String> entry : params.entrySet()) {
            if (sb.length() > 0) sb.append('&');
            sb.append('"').append(entry.getKey()).append("\"=\"")
              .append(entry.getValue() == null ? "" : entry.getValue()).append('"');
        }
        sb.append(SALT);
        MessageDigest md5 = MessageDigest.getInstance("MD5");
        byte[] digest = md5.digest(sb.toString().getBytes(StandardCharsets.UTF_8));
        StringBuilder hex = new StringBuilder();
        for (byte b : digest) hex.append(String.format("%02x", b));
        return hex.toString();
    }

    private static String decrypt(String base64) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/ECB/PKCS5Padding");
        SecretKeySpec key = new SecretKeySpec(AES_KEY.getBytes(StandardCharsets.UTF_8), "AES");
        cipher.init(Cipher.DECRYPT_MODE, key);
        /* 必须用 android.util.Base64：java.util.Base64 是 API 26 才有的类，
           minSdk 24（Android 7.0）上用会 NoClassDefFoundError 直接闪退。
           编译能过是因为 sdk/android.jar 是 API 33 的 jar，含这个类。 */
        byte[] plain = cipher.doFinal(android.util.Base64.decode(base64, android.util.Base64.DEFAULT));
        return new String(plain, StandardCharsets.UTF_8);
    }

    /** 响应外层有 **YGKJ…YGKJ## 广告前缀，取第一个完整 JSON。 */
    private static JSONObject extractJson(String raw) throws Exception {
        int start = raw.indexOf('{');
        if (start < 0) throw new ApiException("响应不是 JSON：" + raw.substring(0, Math.min(80, raw.length())));
        int depth = 0;
        for (int i = start; i < raw.length(); i++) {
            char ch = raw.charAt(i);
            if (ch == '{') depth++;
            else if (ch == '}') {
                depth--;
                if (depth == 0) return new JSONObject(raw.substring(start, i + 1));
            }
        }
        throw new ApiException("响应 JSON 被截断");
    }

    private static String httpGet(String url) throws Exception {
        HttpURLConnection conn = null;
        InputStream stream = null;
        try {
            conn = (HttpURLConnection) new URL(url).openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(12000);
            conn.setReadTimeout(15000);
            conn.setRequestProperty("User-Agent", UA);
            conn.setRequestProperty("xweb_xhr", "1");
            conn.setRequestProperty("Content-Type", "text");
            conn.setRequestProperty("Accept", "*/*");
            conn.setRequestProperty("Referer", "https://servicewechat.com/wx71d589ea01ce3321/814/page-frame.html");
            conn.setRequestProperty("Accept-Language", "zh-CN,zh;q=0.9");
            int code = conn.getResponseCode();
            stream = code >= 400 ? conn.getErrorStream() : conn.getInputStream();
            if (stream == null) throw new ApiException("HTTP " + code);
            ByteArrayOutputStream buffer = new ByteArrayOutputStream();
            byte[] chunk = new byte[8192];
            int read;
            while ((read = stream.read(chunk)) > 0) buffer.write(chunk, 0, read);
            return new String(buffer.toByteArray(), StandardCharsets.UTF_8);
        } finally {
            /* 读超时/中途抛异常时也要关：以前只在正常路径 close，
               网络抖动一次就漏一个连接和流，长时间轮询会积累 socket。 */
            if (stream != null) try { stream.close(); } catch (Throwable ignored) {}
            if (conn != null) try { conn.disconnect(); } catch (Throwable ignored) {}
        }
    }
}
