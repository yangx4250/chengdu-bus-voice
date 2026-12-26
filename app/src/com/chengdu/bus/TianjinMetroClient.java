package com.chengdu.bus;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;

/**
 * 天津地铁实时到站。
 *
 * 高德的 m5.amap.com/ws/archive/bus/railway_depart_time_v2 需要抓包得到的
 * 加密查询串（in）。查询串按线路方向 + 站点固定，前端从内置的天津地铁数据里
 * 取出对应项再交给这里请求。返回的是高德的实时到站预测，
 * 和官方 App 内的“下一班/下下班”同源。
 *
 * 目前数据源只覆盖抓到查询串的站点，页面会如实显示“暂无数据”。
 */
final class TianjinMetroClient {

    private static final String API =
            "https://m5.amap.com/ws/archive/bus/railway_depart_time_v2";
    private static final String UA = "Android 16";

    JSONObject arrivals(String in) throws Exception {
        JSONObject out = new JSONObject();
        if (in == null || in.isEmpty()) {
            return out.put("ok", false).put("error", "没有该站的实时查询参数");
        }
        JSONObject payload = get(in);
        JSONArray trips = new JSONArray();
        try {
            JSONObject data = payload.optJSONObject("data");
            JSONObject railway = data == null ? null : data.optJSONObject("railwayDepartTime");
            JSONObject depart = railway == null ? null : railway.optJSONObject("departTime");
            JSONArray stations = depart == null ? null : depart.optJSONArray("stationDepartTime");
            if (stations == null || stations.length() == 0) {
                String message = depart == null ? "" : depart.optString("message", "");
                return out.put("ok", false).put("error",
                        message.isEmpty() ? "该站暂无实时到站数据" : message);
            }
            JSONObject station = stations.optJSONObject(0);
            JSONArray raw = station == null ? null : station.optJSONArray("tripTime");
            if (raw != null) {
                for (int i = 0; i < raw.length(); i++) {
                    JSONObject trip = raw.optJSONObject(i);
                    if (trip == null) continue;
                    String text = trip.optString("mainTitle", "").trim();
                    if (text.isEmpty()) continue;
                    trips.put(new JSONObject()
                            .put("text", text)
                            .put("status", trip.optInt("status", -1))
                            .put("subTitle", trip.optString("subTitle", "")));
                }
            }
            out.put("ok", true).put("trips", trips);
            long ts = payload.optLong("timestamp", 0);
            if (ts > 0) out.put("timestamp", ts);
            String sub = station == null ? "" : station.optString("subTitle", "");
            if (!sub.isEmpty()) out.put("subTitle", sub);
        } catch (Exception e) {
            return out.put("ok", false).put("error", e.getMessage());
        }
        if (!out.optBoolean("ok", false)) return out;
        return out;
    }

    private JSONObject get(String in) throws Exception {
        HttpURLConnection conn = null;
        try {
            String url = API + "?ent=2&in=" + URLEncoder.encode(in, "UTF-8");
            conn = (HttpURLConnection) new URL(url).openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(12000);
            conn.setRequestProperty("User-Agent", UA);
            conn.setRequestProperty("Accept", "application/json");
            int code = conn.getResponseCode();
            InputStream stream = code >= 400 ? conn.getErrorStream() : conn.getInputStream();
            if (stream == null) throw new Exception("HTTP " + code);
            byte[] buf = new byte[8192];
            java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
            int n;
            while ((n = stream.read(buf)) > 0) out.write(buf, 0, n);
            stream.close();
            String text = new String(out.toByteArray(), StandardCharsets.UTF_8);
            int start = text.indexOf('{');
            if (start < 0) throw new Exception("响应不是 JSON");
            return new JSONObject(text.substring(start));
        } finally {
            if (conn != null) conn.disconnect();
        }
    }
}
