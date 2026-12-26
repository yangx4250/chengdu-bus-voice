package com.chengdu.bus;

import org.json.JSONArray;
import org.json.JSONObject;

import android.util.Base64;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.MessageDigest;
import java.security.PublicKey;
import java.security.spec.X509EncodedKeySpec;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.Random;

import javax.crypto.Cipher;

/**
 * 合肥轨道实时到站（官方 H5 接口）。
 *
 * 接口：POST https://hfapp-new.hfgdjt.com//bas/smartstation/v1/bas/schedule/station（到站）
 *       POST .../v2/bas/station/detail（站点详情：经纬度/每方向首末班/出口/站区图）
 *       POST .../v1/ipis/station/nearby_bus（附近公交站）
 * 请求头带签名：
 *   signature = base64( RSA_PKCS1( MD5("appid=..&message=<json>&nonce=..&sequence=..&timestamp=..&version=0200").toUpperCase ) )
 *   nonce 32 位、sequence yyyyMMddHHmm + 10 位随机数字、timestamp 毫秒。
 * 返回 result.lines[0].up / down 各最多 3 条（arrival_time_min / destination / near_arrive...）。
 *
 * 数据来源：合肥轨道官方小程序抓包的 appid / 公钥（固定）。
 */
final class HefeiMetroClient {

    private static final String API =
            "https://hfapp-new.hfgdjt.com//bas/smartstation/v1/bas/schedule/station";
    private static final String BASE = "https://hfapp-new.hfgdjt.com//";
    private static final String APPID = "A340120220800001";
    private static final String CITY_ID = "3401";
    private static final String PUBKEY =
            "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEApXpZV8uS8wetuQOAz2tp7vALj4GwLajVgzIxvanpj6TTENUVaMYx/TjS1ihITwLkDIehRZdvq/U7+nCurH9lkFHDNVVlSaW0IRKjbYC0iN1wijGfBVZ/CAJBDOu28mSpWb2Uf1jeZp/ik+Ty7y3JMYuR79kFekrIZf6Nrav5Lt3cQXpuSKwqPEJnjM4oz0w9fFzM0/OQ6jjL6nd257X4fsMcqWQYQAUbUCAqZkr7/SLKDKDSFaUM9tVok/p+O3vyMhgTWVu0uNvxpWoVaoOB0HOqN35Yr45pJYv8f4IVSHXBroJO/vbHy/d0Af1yJf/Vs8RF+nwAVwOlBeLEPE58EQIDAQAB";
    private static final String NONCE_CHARS = "ABCDEFGHJKMNPQRSTWXYZabcdefhijkmnprstwxyz2345678";
    private static final String UA =
            "Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 (KHTML, like Gecko) "
                    + "Version/4.0 Chrome/143.0.7499.192 Mobile Safari/537.36 BWTJSBridge/1.0";

    private static final Random RND = new Random();

    /**
     * 某站实时到站。
     *
     * @param stationNo 站号（如 106）
     * @return { ok, up: [{ min, dest, near }], down: [...] , error? }
     */
    JSONObject arrivals(String stationNo) throws Exception {
        JSONObject out = new JSONObject();
        if (stationNo == null || stationNo.isEmpty()) {
            return out.put("ok", false).put("error", "缺少站号");
        }
        JSONObject data = new JSONObject();
        data.put("station_no", stationNo);
        data.put("city_id", CITY_ID);
        data.put("service_id", "01");

        return post(API, data, out, "arrivals");
    }

    /**
     * 站点详情（官方 App「车站详情」页同款接口）：
     * 站名/经纬度/线路（每方向、每日历首末班）/出口设备/站区地图缩略图/站台 3D 图。
     */
    JSONObject stationDetail(String stationNo) throws Exception {
        JSONObject out = new JSONObject();
        if (stationNo == null || stationNo.isEmpty()) {
            return out.put("ok", false).put("error", "缺少站号");
        }
        JSONObject data = new JSONObject();
        data.put("station_no", stationNo);
        data.put("city_id", CITY_ID);
        JSONObject raw = post(BASE + "bas/smartstation/v2/bas/station/detail",
                data, new JSONObject(), "detail");
        if (!raw.optBoolean("ok", false)) return raw;
        JSONObject result = raw.optJSONObject("result");
        if (result == null) return out.put("ok", false).put("error", "无详情数据");

        out.put("ok", true);
        out.put("name", result.optString("station_name", ""));
        out.put("lon", result.optString("station_lon", ""));
        out.put("lat", result.optString("station_lat", ""));
        String mapUrl = result.optString("station_nearby_map_url", "");
        if (!mapUrl.isEmpty()) out.put("mapUrl", mapUrl);

        /* 站台 3D 图：URL = access_uri 前缀 + media_id（实测拼出来能打开） */
        JSONArray photos = new JSONArray();
        JSONArray imgs = result.optJSONArray("image_3d_list");
        if (imgs != null) {
            for (int i = 0; i < imgs.length(); i++) {
                JSONObject im = imgs.optJSONObject(i);
                if (im == null) continue;
                String uri = im.optString("access_uri", "");
                String mid = im.optString("media_id", "");
                if (!uri.isEmpty() && !mid.isEmpty()) photos.put(uri + mid);
            }
        }
        out.put("photos", photos);

        /* 出口设备（出口A/B… + 运行状态） */
        JSONArray exits = new JSONArray();
        JSONArray devices = result.optJSONArray("device_list");
        if (devices != null) {
            for (int i = 0; i < devices.length(); i++) {
                JSONObject dv = devices.optJSONObject(i);
                if (dv == null) continue;
                String nm = dv.optString("device_name", "");
                if (nm.isEmpty()) continue;
                JSONObject item = new JSONObject();
                item.put("name", nm);
                item.put("status", dv.optInt("run_status", 0));
                exits.put(item);
            }
        }
        out.put("exits", exits);

        /* 每条线每方向的首末班：calendar_sort 1=工作日优先，2=周末另存 */
        JSONArray lineArr = new JSONArray();
        JSONArray lines = result.optJSONArray("lines");
        if (lines != null) {
            for (int i = 0; i < lines.length(); i++) {
                JSONObject ln = lines.optJSONObject(i);
                if (ln == null) continue;
                JSONObject lo = new JSONObject();
                lo.put("lineNo", ln.optString("line_no", ""));
                lo.put("lineName", ln.optString("line_name", ""));
                lo.put("color", ln.optString("line_theme_color", ""));
                JSONArray dirs = new JSONArray();
                JSONArray weekdays = ln.optJSONArray("first_last_weekdays");
                if (weekdays != null) {
                    for (int j = 0; j < weekdays.length(); j++) {
                        JSONObject wd = weekdays.optJSONObject(j);
                        if (wd == null) continue;
                        JSONArray datas = wd.optJSONArray("datas");
                        if (datas == null || datas.length() == 0) continue;
                        JSONObject best = null, weekend = null, bestSort = null;
                        for (int k = 0; k < datas.length(); k++) {
                            JSONObject d = datas.optJSONObject(k);
                            if (d == null) continue;
                            int sort = d.optInt("calendar_sort", 99);
                            if (sort == 1 && best == null) best = d;
                            if (sort == 2 && weekend == null) weekend = d;
                            if (bestSort == null || sort < bestSort.optInt("calendar_sort", 99)) bestSort = d;
                        }
                        if (best == null) best = bestSort != null ? bestSort : datas.optJSONObject(0);
                        JSONObject dirItem = new JSONObject();
                        dirItem.put("end", wd.optString("end_station_name", ""));
                        dirItem.put("first", best.optString("first_time", ""));
                        dirItem.put("last", best.optString("last_time", ""));
                        dirItem.put("type", best.optString("train_type_name", ""));
                        if (weekend != null) {
                            dirItem.put("weekendFirst", weekend.optString("first_time", ""));
                            dirItem.put("weekendLast", weekend.optString("last_time", ""));
                        }
                        dirs.put(dirItem);
                    }
                }
                lo.put("dirs", dirs);
                lineArr.put(lo);
            }
        }
        out.put("lines", lineArr);
        return out;
    }

    /** 附近公交站（官方 App「附近的公交站」同款）：站名 + 距离 + 公交线路名。 */
    JSONObject nearbyBus(String stationNo) throws Exception {
        JSONObject out = new JSONObject();
        if (stationNo == null || stationNo.isEmpty()) {
            return out.put("ok", false).put("error", "缺少站号");
        }
        JSONObject data = new JSONObject();
        data.put("station_no", stationNo);
        data.put("city_id", CITY_ID);
        JSONObject raw = post(BASE + "bas/smartstation/v1/ipis/station/nearby_bus",
                data, new JSONObject(), "nearbyBus");
        if (!raw.optBoolean("ok", false)) return raw;
        JSONObject result = raw.optJSONObject("result");
        JSONArray list = result == null ? null : result.optJSONArray("bus_stations");
        JSONArray stops = new JSONArray();
        if (list != null) {
            for (int i = 0; i < list.length(); i++) {
                JSONObject bs = list.optJSONObject(i);
                if (bs == null) continue;
                JSONObject item = new JSONObject();
                item.put("name", bs.optString("bus_station_name", ""));
                item.put("dist", bs.optInt("bus_station_distance", -1));
                JSONArray busLines = bs.optJSONArray("bus_lines");
                JSONArray lineNames = new JSONArray();
                if (busLines != null) {
                    for (int j = 0; j < busLines.length(); j++) {
                        JSONObject bl = busLines.optJSONObject(j);
                        String nm = bl == null ? "" : bl.optString("bus_line_name", "");
                        if (!nm.isEmpty()) lineNames.put(nm);
                    }
                }
                item.put("lines", lineNames);
                stops.put(item);
            }
        }
        out.put("ok", true).put("stops", stops);
        return out;
    }

    /** 带签名 POST：arrivals / stationDetail / nearbyBus 共用。 */
    private JSONObject post(String api, JSONObject data, JSONObject out, String tag) throws Exception {
        String bodyText = data.toString();
        String nonce = nonce(32);
        long ts = System.currentTimeMillis();
        String seq = new SimpleDateFormat("yyyyMMddHHmm", Locale.US).format(new Date(ts)) + digits(10);

        String signText = "appid=" + APPID
                + "&message=" + bodyText
                + "&nonce=" + nonce
                + "&sequence=" + seq
                + "&timestamp=" + ts
                + "&version=0200";
        String md5 = md5Hex(signText).toUpperCase(Locale.US);
        String signature = Base64.encodeToString(rsaEncrypt(md5), Base64.NO_WRAP);

        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(api).openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(12000);
            conn.setDoOutput(true);
            conn.setRequestProperty("User-Agent", UA);
            conn.setRequestProperty("Referer", "https://hfapp-new.hfgdjt.com/app-h5/msx-metro-pis/");
            conn.setRequestProperty("Origin", "https://hfapp-new.hfgdjt.com");
            conn.setRequestProperty("X-Requested-With", "com.hfgdjt.hfmetro");
            conn.setRequestProperty("Accept", "application/json");
            conn.setRequestProperty("Content-Type", "application/json;charset=UTF-8");
            conn.setRequestProperty("appid", APPID);
            conn.setRequestProperty("cityId", CITY_ID);
            conn.setRequestProperty("version", "0200");
            conn.setRequestProperty("deviceType", "0");
            conn.setRequestProperty("baseUrl", "https://hfapp-new.hfgdjt.com/");
            conn.setRequestProperty("decrypt-body", "");
            conn.setRequestProperty("random", "");
            conn.setRequestProperty("nonce", nonce);
            conn.setRequestProperty("timestamp", String.valueOf(ts));
            conn.setRequestProperty("sequence", seq);
            conn.setRequestProperty("signature", signature);

            byte[] payload = bodyText.getBytes(StandardCharsets.UTF_8);
            conn.setFixedLengthStreamingMode(payload.length);
            OutputStream os = conn.getOutputStream();
            os.write(payload);
            os.flush();
            os.close();

            int code = conn.getResponseCode();
            InputStream in = code >= 400 ? conn.getErrorStream() : conn.getInputStream();
            if (in == null) throw new Exception("HTTP " + code);
            ByteArrayOutputStream buf = new ByteArrayOutputStream();
            byte[] chunk = new byte[4096];
            int n;
            while ((n = in.read(chunk)) > 0) buf.write(chunk, 0, n);
            in.close();

            JSONObject json = new JSONObject(new String(buf.toByteArray(), StandardCharsets.UTF_8));
            if (!json.optBoolean("success", false)) {
                String msg = json.optString("errmsg", "接口返回失败");
                return out.put("ok", false).put("error", msg);
            }
            if ("arrivals".equals(tag)) {
                JSONObject result = json.optJSONObject("result");
                JSONArray lines = result == null ? null : result.optJSONArray("lines");
                JSONArray up = new JSONArray(), down = new JSONArray();
                if (lines != null) {
                    for (int i = 0; i < lines.length(); i++) {
                        JSONObject ln = lines.optJSONObject(i);
                        if (ln == null) continue;
                        collect(ln.optJSONArray("up"), up);
                        collect(ln.optJSONArray("down"), down);
                    }
                }
                out.put("ok", true).put("up", up).put("down", down);
                out.put("at", ts);
                return out;
            }
            return out.put("ok", true).put("result", json.optJSONObject("result"));
        } catch (Exception e) {
            return out.put("ok", false).put("error", e.getMessage() == null ? "请求失败" : e.getMessage());
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static void collect(JSONArray src, JSONArray dst) throws Exception {
        if (src == null) return;
        for (int i = 0; i < src.length() && dst.length() < 3; i++) {
            JSONObject t = src.optJSONObject(i);
            if (t == null) continue;
            JSONObject item = new JSONObject();
            item.put("min", t.optInt("arrival_time_min", -1));
            item.put("dest", t.optString("destination", ""));
            item.put("near", t.optInt("near_arrive", 0));
            /* 绝对到站时间（yyyyMMddHHmmss）：前端拿它把各站的同一班车串起来画车标 */
            item.put("at", t.optString("arrival_time", ""));
            String stName = t.optString("station_name", "");
            if (!stName.isEmpty()) item.put("station", stName);
            dst.put(item);
        }
    }

    private static String nonce(int len) {
        StringBuilder sb = new StringBuilder(len);
        for (int i = 0; i < len; i++) {
            sb.append(NONCE_CHARS.charAt(RND.nextInt(NONCE_CHARS.length())));
        }
        return sb.toString();
    }

    private static String digits(int len) {
        StringBuilder sb = new StringBuilder(len);
        for (int i = 0; i < len; i++) sb.append((char) ('0' + RND.nextInt(10)));
        return sb.toString();
    }

    private static String md5Hex(String s) throws Exception {
        MessageDigest md = MessageDigest.getInstance("MD5");
        byte[] d = md.digest(s.getBytes(StandardCharsets.UTF_8));
        StringBuilder sb = new StringBuilder(d.length * 2);
        for (byte b : d) sb.append(String.format(Locale.US, "%02x", b & 0xff));
        return sb.toString();
    }

    private static byte[] rsaEncrypt(String text) throws Exception {
        byte[] der = Base64.decode(PUBKEY, Base64.DEFAULT);
        PublicKey key = KeyFactory.getInstance("RSA").generatePublic(new X509EncodedKeySpec(der));
        Cipher cipher = Cipher.getInstance("RSA/ECB/PKCS1Padding");
        cipher.init(Cipher.ENCRYPT_MODE, key);
        return cipher.doFinal(text.getBytes(StandardCharsets.UTF_8));
    }
}
