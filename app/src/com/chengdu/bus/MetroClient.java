package com.chengdu.bus;

import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * 成都地铁的公开接口（app.cdmetro.chengdurail.cn）。
 *
 * 这些端点是官方乘客端 H5（/op/page/）自己在用的，无需登录、
 * 无需签名，直接 GET 就有数据 —— 比抓包省事得多：
 *
 *   /op/trains/all-locations    **实时列车位置**（全部在途车）
 *   /op/trains/direction-nearby-station  某站某方向的到站预测
 *   /op/station-distance        站间距离（米）
 *   /op/urgent-limit-stations   车站限流（实时）
 *   /op/get-station-notice      车站公告
 *   /op/station-time            首末班（tools/fetch-metro-times.py 早就在用）
 *
 * 这三个列车接口**不需要 token、不需要登录、不需要签名**，直接 GET 就有数据
 * （2026-12-08 用 Reqable 抓官方 App 的 HAR 确认，带不带 token 返回一致）。
 *
 * 挖这些接口的过程记在这里，免得下次重找：
 *   APK 是 cderg.cocc.cocc_cdids（城轨易行 SDK 封的），DexHelper 加固，
 *   方法体解不出来，但 dex 里的字符串是明文，域名就是从那儿捞到的。
 */
final class MetroClient {

    private static final String TAG = "CdMetro";

    private static final String BASE = "https://app.cdmetro.chengdurail.cn";
    /** 乘客端 H5 的地址，Referer 带上更稳（实测不带给也返回，但别惹麻烦）。 */
    private static final String PAGE = BASE + "/op/page/";
    private static final String UA =
            "Mozilla/5.0 (Linux; Android 13; 2211133C) AppleWebKit/537.36 "
                    + "(KHTML, like Gecko) Version/4.0 Chrome/120 Mobile Safari/537.36";

    /** 限流数据的字段名各家不一样，这里列出来给前端做兜底用。 */
    private static final String[] STATION_KEYS = {
            "stationName", "station", "name", "stationCnName", "stopName"
    };
    private static final String[] LINE_KEYS = {
            "lineName", "line", "lineNo", "lineCode", "lineCnName"
    };
    private static final String[] TIME_KEYS = {
            "limitTime", "time", "period", "startTime", "beginTime", "controlTime"
    };
    private static final String[] DESC_KEYS = {
            "remark", "desc", "description", "notice", "reason", "content"
    };

    private final String baseUrl;

    MetroClient() {
        this(BASE);
    }

    /** 测试用：可以指向别的环境。 */
    MetroClient(String baseUrl) {
        this.baseUrl = baseUrl == null || baseUrl.isEmpty() ? BASE : baseUrl;
    }

    /**
     * 当前限流的车站。
     *
     * 接口原样返回 {@code {"code":0,"data":[...]}}，没限流时 data 是空数组。
     * 各字段名不确定（限流时才可能有内容，平时抓不到样本），所以这里不写死，
     * 把能认出来的字段都摊平，认不出的原样带回去给前端兜底显示。
     */
    JSONObject limitStations() throws Exception {
        JSONObject out = new JSONObject();
        JSONObject res = get("/op/urgent-limit-stations");
        JSONObject data = res.optJSONObject("data");
        if (data != null) res = data;          /* 少数接口把数组包在 data 对象里 */
        JSONArray raw = res.optJSONArray("data");
        if (raw == null) raw = res.optJSONArray("list");
        if (raw == null) raw = res.optJSONArray("rows");

        JSONArray list = new JSONArray();
        if (raw != null) {
            for (int i = 0; i < raw.length(); i++) {
                JSONObject item = raw.optJSONObject(i);
                if (item == null) continue;
                JSONObject flat = new JSONObject();
                flat.put("station", pick(item, STATION_KEYS));
                flat.put("line", pick(item, LINE_KEYS));
                flat.put("time", pick(item, TIME_KEYS));
                flat.put("desc", pick(item, DESC_KEYS));
                /* 认不出的字段原样留着：万一上游换了 key，界面上还能看出点东西 */
                flat.put("raw", item.toString());
                list.put(flat);
            }
        }
        return out.put("stations", list)
                .put("count", list.length())
                .put("updatedAt", System.currentTimeMillis());
    }

    /** 车站公告（取不到就返回空数组，不抛错）。 */
    JSONObject stationNotices() {
        JSONObject out = new JSONObject();
        JSONArray list = new JSONArray();
        try {
            JSONObject res = get("/op/get-station-notice");
            Object data = res.opt("data");
            if (data instanceof JSONArray) {
                list = (JSONArray) data;
            } else if (data instanceof JSONObject) {
                JSONObject obj = (JSONObject) data;
                JSONArray arr = obj.optJSONArray("list");
                if (arr == null) arr = obj.optJSONArray("rows");
                if (arr != null) list = arr;
            }
        } catch (Exception e) {
            Log.w(TAG, "车站公告获取失败：" + e.getMessage());
        }
        try {
            return out.put("notices", list).put("count", list.length());
        } catch (Exception e) {
            return out;
        }
    }

    private static String pick(JSONObject item, String[] keys) {
        for (String k : keys) {
            String v = item.optString(k, "");
            if (v != null && !v.isEmpty() && !"null".equals(v)) return v;
        }
        return "";
    }

    /**
     * 实时列车位置：整条线所有在途车。
     *
     * 返回结构（官方原生页同源）：
     * <pre>
     * {"code":0,"data":{"list":[
     *    {"direction":"01","trainsLos":[
     *        {"trainNo":"10123","trainStationNo":"0151","trainStationName":"西博城",
     *         "trainNextStationNo":"0152","trainNextStationName":"广州路",
     *         "themeName":"普通列车","expressType":0}
     *    ]}
     * ]}}
     * </pre>
     * direction 是方向编号，trainStationNo 是车当前所在站号，
     * trainNextStationNo 是下一站 —— 有这两个就能画出车在两站之间的位置。
     */
    JSONObject trainLocations(String lineNo) throws Exception {
        JSONObject res = get("/op/trains/all-locations?lineNo=" + enc(lineNo));
        JSONObject out = new JSONObject();
        JSONArray trains = new JSONArray();
        JSONObject data = res.optJSONObject("data");
        JSONArray groups = data == null ? null : data.optJSONArray("list");
        if (groups != null) {
            for (int i = 0; i < groups.length(); i++) {
                JSONObject g = groups.optJSONObject(i);
                if (g == null) continue;
                String dir = g.optString("direction", "");
                JSONArray los = g.optJSONArray("trainsLos");
                if (los == null) continue;
                for (int j = 0; j < los.length(); j++) {
                    JSONObject t = los.optJSONObject(j);
                    if (t == null) continue;
                    trains.put(new JSONObject()
                            .put("direction", dir)
                            .put("trainNo", t.optString("trainNo", ""))
                            .put("stationNo", t.optString("trainStationNo", ""))
                            .put("stationName", t.optString("trainStationName", ""))
                            .put("nextStationNo", t.optString("trainNextStationNo", ""))
                            .put("nextStationName", t.optString("trainNextStationName", ""))
                            .put("themeName", t.optString("themeName", ""))
                            .put("expressType", t.optInt("expressType", 0))
                            .put("trainType", t.optInt("trainType", 0)));
                }
            }
        }
        return out.put("lineNo", lineNo)
                .put("trains", trains)
                .put("count", trains.length());
    }

    /**
     * 某站某方向的到站预测（官方「到站信息」弹窗用的就是这个）。
     *
     * duration 是该车到「查询站」还要多久（秒），status 语义不明不要用。
     * 前端要的「第一辆车/第二辆车/第三辆车」就是 trainList 的前三项。
     */
    JSONObject nearbyStation(String lineNo, String direction, String stationNo) throws Exception {
        JSONObject res = get("/op/trains/direction-nearby-station?lineNo=" + enc(lineNo)
                + "&direction=" + enc(direction) + "&stationNo=" + enc(stationNo));
        JSONObject out = new JSONObject();
        JSONArray list = new JSONArray();
        JSONObject data = res.optJSONObject("data");
        JSONArray raw = data == null ? null : data.optJSONArray("list");
        if (raw != null) {
            for (int i = 0; i < raw.length(); i++) {
                JSONObject g = raw.optJSONObject(i);
                if (g == null) continue;
                String dir = g.optString("direction", "");
                String endName = g.optString("endStationName", "");
                JSONArray tl = g.optJSONArray("trainList");
                JSONArray cars = new JSONArray();
                if (tl != null) {
                    for (int j = 0; j < tl.length(); j++) {
                        JSONObject c = tl.optJSONObject(j);
                        if (c == null) continue;
                        /* duration = 这辆车到「查询站」还有多少秒（实测确认：
                           在文殊院的车到人民北路 120s，中间隔 1 站，对得上）。
                           status 字段语义不明（同站三辆车有 1 有 2，但都还没到站），
                           不能拿它判断「已进站」，所以不再输出 arrived。 */
                        cars.put(new JSONObject()
                                .put("trainNo", c.optString("trainNo", ""))
                                .put("atStation", c.optString("trainStationName", ""))
                                .put("nextStation", c.optString("trainNextStationName", ""))
                                .put("duration", c.optInt("duration", -1))
                                .put("themeName", c.optString("themeName", "")));
                    }
                }
                list.put(new JSONObject()
                        .put("direction", dir)
                        .put("endStationName", endName)
                        .put("cars", cars));
            }
        }
        return out.put("lineNo", lineNo)
                .put("stationNo", stationNo)
                .put("groups", list);
    }

    /** 站间距离（米），给前端算「车在两站之间的位置」用。 */
    JSONObject stationDistances(String lineNo) throws Exception {
        JSONObject res = get("/op/station-distance?lineNo=" + enc(lineNo));
        JSONObject out = new JSONObject();
        JSONArray seg = new JSONArray();
        JSONArray raw = res.optJSONArray("data");
        if (raw != null) {
            for (int i = 0; i < raw.length(); i++) {
                JSONObject s = raw.optJSONObject(i);
                if (s == null) continue;
                seg.put(new JSONObject()
                        .put("from", s.optString("startStation", ""))
                        .put("to", s.optString("endStation", ""))
                        .put("distance", s.optInt("distance", 0)));
            }
        }
        return out.put("lineNo", lineNo).put("segments", seg);
    }

    /**
     * 站号 → 站名映射（来自 station-time 的 subLine.stationList）。
     *
     * station-distance 只给站号不给站名，而且站号链会跳过支线站
     * （1号线 0141 四河之后直接跳到 0144 华阳，跳过 0142/0143），
     * 所以「按列表下标取站号」会错位。前端改用这个映射按站名取站号。
     */
    JSONObject stationNames(String lineNo) throws Exception {
        JSONObject res = get("/op/station-time?lineNo=" + enc(lineNo));
        JSONObject out = new JSONObject();
        JSONArray data = res.optJSONArray("data");
        if (data != null) {
            for (int i = 0; i < data.length(); i++) {
                JSONObject item = data.optJSONObject(i);
                if (item == null || !lineNo.equals(item.optString("lineNo", ""))) continue;
                JSONArray subs = item.optJSONArray("subLine");
                if (subs == null) continue;
                for (int j = 0; j < subs.length(); j++) {
                    JSONObject sb = subs.optJSONObject(j);
                    if (sb == null) continue;
                    JSONArray sts = sb.optJSONArray("stationList");
                    if (sts == null) continue;
                    for (int k = 0; k < sts.length(); k++) {
                        JSONObject st = sts.optJSONObject(k);
                        if (st == null) continue;
                        String no = st.optString("stationNo", "");
                        String name = st.optString("stationName", "");
                        if (!no.isEmpty() && !name.isEmpty()) out.put(name, no);
                    }
                }
            }
        }
        return out;
    }

    /** 极简 URL 编码，参数只可能是站号/线路号这类短字符串。 */
    private static String enc(String s) {
        if (s == null) return "";
        try {
            return java.net.URLEncoder.encode(s, "UTF-8");
        } catch (Exception e) {
            return s;
        }
    }

    private JSONObject get(String path) throws Exception {
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(baseUrl + path).openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(12000);
            conn.setRequestProperty("User-Agent", UA);
            conn.setRequestProperty("Accept", "application/json, text/plain, */*");
            conn.setRequestProperty("Referer", PAGE);
            conn.setRequestProperty("Accept-Language", "zh-CN,zh;q=0.9");
            int code = conn.getResponseCode();
            InputStream stream = code >= 400 ? conn.getErrorStream() : conn.getInputStream();
            if (stream == null) throw new Exception("HTTP " + code);
            ByteArrayOutputStream buf = new ByteArrayOutputStream();
            byte[] chunk = new byte[8192];
            int read;
            while ((read = stream.read(chunk)) > 0) buf.write(chunk, 0, read);
            stream.close();
            String text = new String(buf.toByteArray(), StandardCharsets.UTF_8);
            int start = text.indexOf('{');
            if (start < 0) throw new Exception("响应不是 JSON");
            return new JSONObject(text.substring(start));
        } finally {
            if (conn != null) conn.disconnect();
        }
    }
}