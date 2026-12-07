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
 *   /op/urgent-limit-stations   车站限流（实时）
 *   /op/get-station-notice      车站公告
 *   /op/station-time            首末班（tools/fetch-metro-times.py 早就在用）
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