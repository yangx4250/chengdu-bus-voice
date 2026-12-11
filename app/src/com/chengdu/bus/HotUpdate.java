package com.chengdu.bus;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.util.Log;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;

import javax.crypto.Cipher;
import javax.crypto.Mac;
import javax.crypto.spec.IvParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * 加密热更新：从远端拉一份加密的 JS bundle，验签 → 解密 → 缓存 → 注入 WebView 执行。
 *
 * <p>为什么需要它：UI 全在 assets/index.html 里，过去改一行 JS 都要发整包 APK。
 * 有了这个通道，修复 bug / 下发小功能不必再等用户更新安装。启动时会静默检查
 * 一次，也可由页面主动触发（见 BusBridge 的 hotUpdate* 方法）。</p>
 *
 * <h3>安全模型（三层，缺一不可）</h3>
 * <ol>
 *   <li><b>清单验签</b>：manifest 带 HMAC-SHA256，密钥只有 App 和打包工具有。
 *       没有密钥就伪造不了清单（改不了版本号、地址、哈希）。</li>
 *   <li><b>内容校验</b>：bundle 的 SHA-256 写在已验签的清单里，下载后比对，
 *       防止 CDN / 传输途中被替换。</li>
 *   <li><b>内容加密</b>：bundle 本体是 AES-256-CBC 密文，即使被整个拿走也读不懂、
 *       改不动（改了解出来的 JS 就是乱码/语法错，注入会失败）。</li>
 * </ol>
 * 另外还有版本号单调递增校验，防止旧包回滚攻击；以及 minCode 下限，
 * 太老的 App 版本不接受热更（避免新 JS 调用了老宿主不存在的能力）。
 *
 * <p>密钥不硬编码在源码里：构建时由 build-apk.sh 从 keystore/hotupdate.key
 * 注入 assets，运行时读取；打包工具 tools/make_hotupdate.py 也从同一文件读，
 * 两端天然一致。manifest 地址见 {@link #MANIFEST_URL}，换部署位置时改这里。</p>
 */
public final class HotUpdate {

    private static final String TAG = "CdBusHotUpdate";

    /** 远程清单地址。换服务器时改这里，并同步改打包工具输出的路径。 */
    public static final String MANIFEST_URL =
            "https://gitee.com/yangxiao436426/chengdu-bus-voice/raw/main/hotupdate/manifest.json";

    /**
     * 密钥不写死在源码里（反编译/看源码等于公开）。
     * 打包时由 build-apk.sh 从 keystore/hotupdate.key（已 gitignore）注入到
     * assets/hotupdate.key，运行时读取。文件格式：第一行 AES_KEY，第二行 HMAC_KEY。
     * 打包工具 tools/make_hotupdate.py 也从同一个密钥文件读，保证两端一致。
     */
    private static final String KEY_ASSET = "hotupdate.key";
    private static final String USER_AGENT = "Mozilla/5.0 (Linux; Android) CdBus/2.5";

    private volatile String aesKey = "";
    private volatile String hmacKey = "";

    /** 从 assets 读取密钥；只读一次。读不到就禁用热更，绝不用硬编码兜底。 */
    private void loadKeys() throws Exception {
        if (!aesKey.isEmpty() && !hmacKey.isEmpty()) return;
        InputStream in = ctx.getAssets().open(KEY_ASSET);
        byte[] data = readStream(in);
        String[] lines = new String(data, StandardCharsets.UTF_8).split("\\r?\\n");
        if (lines.length < 2 || lines[0].trim().isEmpty() || lines[1].trim().isEmpty()) {
            throw new Exception("密钥文件格式错误");
        }
        aesKey = lines[0].trim();
        hmacKey = lines[1].trim();
    }

    private static final String PREFS = "cdbus_hotupdate";
    private static final String KEY_VERSION = "version";
    /** 低于此 versionCode 的宿主不接热更（新 JS 可能依赖新宿主能力）。 */
    private static final int MIN_APP_CODE = 273;

    private final Context ctx;
    private final Handler main = new Handler(Looper.getMainLooper());
    private volatile Injector injector = null;

    /** 把解密后的 JS 注入 WebView 执行；由 MainActivity 实现（它持有 WebView）。 */
    public interface Injector {
        void inject(String js);
    }

    public HotUpdate(Context ctx) {
        this.ctx = ctx.getApplicationContext();
    }

    public void setInjector(Injector injector) {
        this.injector = injector;
    }

    /* ------------------------------------------------------------ 本地状态 */

    private SharedPreferences prefs() {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /** 本地已应用的 bundle 版本号；0 表示还没应用过任何热更。 */
    public int localVersion() {
        return prefs().getInt(KEY_VERSION, 0);
    }

    private String localBundleHash() {
        return prefs().getString("bundleHash", "");
    }

    /** 解密后的 JS 缓存文件（应用私有目录，别的 App 读不到）。 */
    public File bundleFile() {
        return new File(ctx.getFilesDir(), "hot.bundle.js");
    }

    /* ------------------------------------------------------------ 远端检查 */

    /**
     * 拉取并校验远端清单。返回的 JSONObject 已验过签，可安全读取 version/url/sha256。
     * 任何一步失败都抛异常，调用方按「没有热更」处理即可。
     */
    public JSONObject check() throws Exception {
        loadKeys();
        String raw = httpGet(MANIFEST_URL);
        JSONObject m = new JSONObject(raw);

        int version = m.optInt("version", 0);
        int minCode = m.optInt("minCode", 0);
        String url = m.optString("url", "");
        String sha256 = m.optString("sha256", "");
        String sig = m.optString("signature", "");

        if (version <= 0 || url.isEmpty() || sha256.isEmpty() || sig.isEmpty()) {
            throw new Exception("清单字段不完整");
        }
        /* 清单签名：对「version|minCode|url|sha256」做 HMAC，字段顺序与工具严格一致 */
        String payload = version + "|" + minCode + "|" + url + "|" + sha256;
        if (!hmacEquals(payload, sig)) {
            throw new Exception("清单签名不匹配（可能被篡改）");
        }
        return m;
    }

    /**
     * 下载 → 校验 SHA-256 → AES 解密 → 写缓存 → 记录版本。
     * 返回 {"version":n,"size":字节数,"applied":true/false}；版本不比本地新时不下载。
     */
    public JSONObject apply() throws Exception {
        JSONObject m = check();
        return applyWithManifest(m);
    }

    private JSONObject applyWithManifest(JSONObject m) throws Exception {
        int version = m.optInt("version");
        int minCode = m.optInt("minCode", 0);
        String url = m.optString("url");
        String wantHash = m.optString("sha256");

        if (version <= localVersion()) {
            JSONObject out = new JSONObject();
            out.put("version", version);
            out.put("localVersion", localVersion());
            out.put("applied", false);
            out.put("reason", "本地已是最新");
            return out;
        }
        if (minCode > 0 && appCode() < minCode) {
            throw new Exception("宿主版本过低，跳过热更");
        }

        byte[] bundle = httpGetBytes(url);
        /* bundle 布局：[16 字节 IV][密文]，SHA-256 覆盖整段 */
        String gotHash = sha256Hex(bundle);
        if (!wantHash.equalsIgnoreCase(gotHash)) {
            throw new Exception("bundle 哈希不匹配（下载损坏或被替换）");
        }

        byte[] iv = Arrays.copyOfRange(bundle, 0, 16);
        byte[] cipher = Arrays.copyOfRange(bundle, 16, bundle.length);
        byte[] plain = aesDecrypt(cipher, iv);
        String js = new String(plain, StandardCharsets.UTF_8);
        if (js.trim().isEmpty()) throw new Exception("解密出的 JS 为空");

        /* 先写临时文件再原子替换，避免写到一半崩溃留下半个 bundle */
        File target = bundleFile();
        File tmp = new File(ctx.getFilesDir(), "hot.bundle.tmp");
        writeFile(tmp, plain);
        if (!tmp.renameTo(target)) {
            // 某些文件系统 rename 失败就退回直接覆盖
            writeFile(target, plain);
        }

        prefs().edit()
                .putInt(KEY_VERSION, version)
                .putString("bundleHash", gotHash)
                .putLong("appliedAt", System.currentTimeMillis())
                .apply();

        JSONObject out = new JSONObject();
        out.put("version", version);
        out.put("size", plain.length);
        out.put("applied", true);
        return out;
    }

    /* ------------------------------------------------------------ 注入执行 */

    /** 把本地已缓存的 bundle 注入 WebView。在 onPageFinished 里调用。 */
    public void injectLocal() {
        File f = bundleFile();
        if (!f.exists() || f.length() == 0) return;
        try {
            byte[] plain = readFile(f);
            final String js = new String(plain, StandardCharsets.UTF_8);
            if (js.trim().isEmpty()) return;
            main.post(new Runnable() {
                @Override public void run() {
                    if (injector != null) injector.inject(js);
                }
            });
        } catch (Exception e) {
            Log.w(TAG, "注入本地 bundle 失败", e);
        }
    }

    /**
     * 启动时的静默更新：后台线程检查 + 下载 + 应用，成功后主线程注入执行。
     * 失败一律吞掉——热更新是增强，不能影响 App 正常启动。
     */
    public void autoApplyAsync() {
        new Thread(new Runnable() {
            @Override public void run() {
                try {
                    JSONObject m = check();
                    if (m.optInt("version", 0) > localVersion()) {
                        JSONObject r = applyWithManifest(m);
                        if (r.optBoolean("applied")) {
                            main.post(new Runnable() {
                                @Override public void run() {
                                    injectLocal();
                                }
                            });
                        }
                    }
                } catch (Exception e) {
                    Log.i(TAG, "静默热更新跳过：" + e.getMessage());
                }
            }
        }, "cdbus-hotupdate").start();
    }

    /** 供页面主动触发（异步），结果通过 BusBridge 的 hotUpdatePoll 取。 */
    public JSONObject applySyncResult() {
        try {
            JSONObject r = apply();
            injectLocal();
            return r;
        } catch (Exception e) {
            JSONObject out = new JSONObject();
            try {
                out.put("applied", false);
                out.put("error", e.getMessage() == null ? e.toString() : e.getMessage());
            } catch (Exception ignored) {}
            return out;
        }
    }

    /* ------------------------------------------------------------ 加解密 */

    private byte[] aesDecrypt(byte[] cipher, byte[] iv) throws Exception {
        Cipher c = Cipher.getInstance("AES/CBC/PKCS5Padding");
        SecretKeySpec key = new SecretKeySpec(aesKey.getBytes(StandardCharsets.UTF_8), "AES");
        c.init(Cipher.DECRYPT_MODE, key, new IvParameterSpec(iv));
        return c.doFinal(cipher);
    }

    /** 常量时间比较 HMAC，避免时序侧信道。签名用 base64 传输。 */
    private boolean hmacEquals(String payload, String sigBase64) throws Exception {
        Mac mac = Mac.getInstance("HmacSHA256");
        SecretKeySpec key = new SecretKeySpec(hmacKey.getBytes(StandardCharsets.UTF_8), "HmacSHA256");
        mac.init(key);
        byte[] mine = mac.doFinal(payload.getBytes(StandardCharsets.UTF_8));
        byte[] theirs;
        try {
            theirs = Base64.decode(sigBase64, Base64.DEFAULT);
        } catch (Exception e) {
            return false;
        }
        return MessageDigest.isEqual(mine, theirs);
    }

    private static String sha256Hex(byte[] data) throws Exception {
        byte[] d = MessageDigest.getInstance("SHA-256").digest(data);
        StringBuilder sb = new StringBuilder();
        for (byte b : d) sb.append(String.format("%02x", b));
        return sb.toString();
    }

    /* ------------------------------------------------------------ 网络/文件 */

    private int appCode() {
        try {
            return ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0).versionCode;
        } catch (Exception e) {
            return 0;
        }
    }

    private String httpGet(String url) throws Exception {
        return new String(httpGetBytes(url), StandardCharsets.UTF_8);
    }

    private byte[] httpGetBytes(String url) throws Exception {
        HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
        conn.setRequestMethod("GET");
        conn.setConnectTimeout(12000);
        conn.setReadTimeout(20000);
        conn.setRequestProperty("User-Agent", USER_AGENT);
        conn.setRequestProperty("Accept", "*/*");
        try {
            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) throw new Exception("HTTP " + code);
            InputStream in = conn.getInputStream();
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
            in.close();
            return bos.toByteArray();
        } finally {
            conn.disconnect();
        }
    }

    private static void writeFile(File f, byte[] data) throws Exception {
        OutputStream out = new FileOutputStream(f);
        out.write(data);
        out.flush();
        out.close();
    }

    private static byte[] readFile(File f) throws Exception {
        InputStream in = new FileInputStream(f);
        byte[] out = readStream(in);
        in.close();
        return out;
    }

    /** 读流到字节数组（调用方负责关流）。 */
    private static byte[] readStream(InputStream in) throws Exception {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
        return bos.toByteArray();
    }
}
