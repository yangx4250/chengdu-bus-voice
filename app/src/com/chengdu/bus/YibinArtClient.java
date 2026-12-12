package com.chengdu.bus;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.ParsePosition;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;

/**
 * 宜宾智轨乘客端公开只读数据。独立于当前公交城市，不带 token、设备或定位资料。
 * 车辆仅提供兼容字段别名，原方向/线路编码/站点编号全部保留；不猜测成都线路映射或 ETA。
 */
final class YibinArtClient {
    private static final String BASE = "https://www.shudaozhigui.com:19013";
    private static final int CONNECT_TIMEOUT_MS = 6000;
    private static final int READ_TIMEOUT_MS = 10000;
    private static final int MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
    private static final long SITES_CACHE_MS = 10 * 60 * 1000L;
    private static final long STALE_MS = 120 * 1000L;
    private static final long FUTURE_TOLERANCE_MS = 30 * 1000L;

    private final String baseUrl;
    // 只缓存站序数组，不缓存接口附带的整张票价表；每次返回新的 JSON 对象。
    private String cachedLineInfo;
    private long sitesFetchedAt;
    private long sitesCacheAtNanos;

    YibinArtClient() {
        this(BASE);
    }

    /** 与 MetroClient 相同的包内测试入口，生产默认固定 HTTPS 主机。 */
    YibinArtClient(String baseUrl) {
        this.baseUrl = baseUrl == null || baseUrl.isEmpty() ? BASE : baseUrl;
    }

    /** T1/T2/T4 的实时车辆，data 支持上游 JSON 字符串数组及直接数组。 */
    JSONObject trains(String lineName) throws Exception {
        String requested = checkedLineName(lineName);
        JSONObject response = post("/realTimeTram/v1/getTramStatus",
                new JSONObject().put("lineName", requested));
        long fetchedAt = System.currentTimeMillis();
        JSONArray raw = decodeTrams(response.opt("data"));
        JSONArray trains = new JSONArray();
        for (int i = 0; i < raw.length(); i++) {
            JSONObject tram = raw.optJSONObject(i);
            if (tram == null) continue;
            trains.put(normalizeTram(tram, fetchedAt));
        }
        return new JSONObject()
                .put("source", "yibin-art")
                .put("lineNo", requested)
                .put("lineName", requested)
                .put("trains", trains)
                .put("trams", raw)
                .put("count", trains.length())
                .put("updatedAt", fetchedAt)
                .put("staleAfterSeconds", STALE_MS / 1000);
    }

    /** 返回 data.lineInfo 原结构；保留分支、原站名拼写 STAION_NAME 和上下行距离。 */
    synchronized JSONObject stations() throws Exception {
        long nowNanos = System.nanoTime();
        if (cachedLineInfo != null && nowNanos - sitesCacheAtNanos >= 0
                && nowNanos - sitesCacheAtNanos < SITES_CACHE_MS * 1000000L) {
            return sitesResult(new JSONArray(cachedLineInfo), sitesFetchedAt, true);
        }
        JSONObject response = post("/travel/v2/querySites", new JSONObject());
        JSONObject data = response.optJSONObject("data");
        JSONArray lines = data == null ? null : data.optJSONArray("lineInfo");
        if (lines == null) throw new IllegalStateException("宜宾智轨站序响应缺少 lineInfo");
        cachedLineInfo = lines.toString();
        sitesFetchedAt = System.currentTimeMillis();
        sitesCacheAtNanos = System.nanoTime();
        return sitesResult(new JSONArray(cachedLineInfo), sitesFetchedAt, false);
    }

    private static JSONObject sitesResult(JSONArray lines, long fetchedAt, boolean cached) throws Exception {
        return new JSONObject().put("source", "yibin-art")
                .put("lineInfo", lines).put("count", lines.length())
                .put("updatedAt", fetchedAt).put("cached", cached);
    }

    private static String checkedLineName(String lineName) {
        String name = lineName == null ? "" : lineName.trim();
        if (!"T1线".equals(name) && !"T2线".equals(name) && !"T4线".equals(name)) {
            throw new IllegalArgumentException("宜宾智轨线路仅支持 T1线、T2线、T4线");
        }
        return name;
    }

    static JSONArray decodeTrams(Object data) throws Exception {
        if (data instanceof JSONArray) return (JSONArray) data;
        if (data instanceof String) return new JSONArray((String) data);
        throw new IllegalStateException("宜宾智轨车辆响应 data 不是数组");
    }

    static JSONObject normalizeTram(JSONObject raw, long fetchedAt) throws Exception {
        // 首先复制全部原字段。414 是原始线路编码，绝不生成成都 trainLineNo。
        JSONObject train = new JSONObject(raw.toString());
        Long updated = parseUpdateTime(raw.optString("infoUpdateTime", ""));
        long ageMs = updated == null ? Long.MAX_VALUE : fetchedAt - updated;
        train.put("trainNo", raw.optString("tramCode", ""));
        train.put("direction", raw.optString("isUpDown", "")); // 原值 up/down，不猜 01/02。
        train.put("stationNo", raw.optString("fromTerminus", ""));
        train.put("stationName", raw.optString("fromTerminusName", ""));
        train.put("nextStationNo", raw.optString("toTerminus", ""));
        train.put("nextStationName", raw.optString("toTerminusName", ""));
        // 以下为 MetroClient 既有展示字段，空文本/0 表示没有额外车型分类资料。
        train.put("themeName", "");
        train.put("expressType", 0);
        train.put("trainType", 0);
        train.put("updatedAt", updated == null ? JSONObject.NULL : updated);
        train.put("ageSeconds", updated == null ? JSONObject.NULL : ageMs / 1000.0);
        train.put("stale", updated == null || ageMs > STALE_MS || ageMs < -FUTURE_TOLERANCE_MS);
        train.put("raw", new JSONObject(raw.toString()));
        return train;
    }

    /** 服务端时间为北京时间，严格解析，非法值不伪装成新鲜数据。 */
    static Long parseUpdateTime(String value) {
        if (value == null || !value.matches("[0-9]{14}")) return null;
        SimpleDateFormat format = new SimpleDateFormat("yyyyMMddHHmmss", Locale.ROOT);
        format.setTimeZone(TimeZone.getTimeZone("Asia/Shanghai"));
        format.setLenient(false);
        ParsePosition position = new ParsePosition(0);
        Date date = format.parse(value, position);
        return date == null || position.getIndex() != value.length() ? null : date.getTime();
    }

    private JSONObject post(String path, JSONObject body) throws Exception {
        HttpURLConnection connection = (HttpURLConnection) new URL(baseUrl + path).openConnection();
        try {
            connection.setRequestMethod("POST");
            connection.setConnectTimeout(CONNECT_TIMEOUT_MS);
            connection.setReadTimeout(READ_TIMEOUT_MS);
            connection.setInstanceFollowRedirects(false);
            connection.setUseCaches(false);
            connection.setDoOutput(true);
            connection.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            connection.setRequestProperty("Accept", "application/json");
            connection.setRequestProperty("User-Agent", "CdBus-YibinArt/1.0");
            byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
            connection.setFixedLengthStreamingMode(bytes.length);
            try (OutputStream out = connection.getOutputStream()) {
                out.write(bytes);
            }
            int status = connection.getResponseCode();
            if (status != 200) throw new IllegalStateException("宜宾智轨接口 HTTP " + status);
            int declaredSize = connection.getContentLength();
            if (declaredSize > MAX_RESPONSE_BYTES) throw new IllegalStateException("宜宾智轨响应超出大小限制");
            byte[] response;
            try (InputStream in = connection.getInputStream();
                 ByteArrayOutputStream out = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[8192];
                int n;
                while ((n = in.read(buffer)) != -1) {
                    if (n > MAX_RESPONSE_BYTES - out.size()) {
                        throw new IllegalStateException("宜宾智轨响应超出大小限制");
                    }
                    out.write(buffer, 0, n);
                }
                response = out.toByteArray();
            }
            JSONObject result = new JSONObject(new String(response, StandardCharsets.UTF_8));
            if (result.optInt("status", -1) != 0 || !result.optBoolean("success", false)) {
                // 不反射整段服务端正文/用户数据进日志。
                throw new IllegalStateException("宜宾智轨接口返回失败");
            }
            return result;
        } finally {
            connection.disconnect();
        }
    }
}
