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

import java.util.List;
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

    private final Navigator navigator;
    private final ExecutorService pool = Executors.newFixedThreadPool(4);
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
            // 盯站要跨城市：把当前城市带进去，服务重启后也能恢复
            String cityId = args.optString("cityId", "");
            if (cityId.isEmpty()) {
                String cityName = args.optString("city", "");
                if (!cityName.isEmpty()) cityId = ChelaileClient.cityIdOf(cityName);
            }
            if (!cityId.isEmpty()) intent.putExtra("cityId", cityId);
            if (android.os.Build.VERSION.SDK_INT >= 26) activity.startForegroundService(intent);
            else activity.startService(intent);
        } catch (Exception e) {
            Log.w(TAG, "启动盯站服务失败", e);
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
            Log.w(TAG, "停止盯站服务失败", e);
        }
    }

    /** 盯站服务的运行状态（自检面板用）。 */
    @JavascriptInterface
    public String watchStatus() {
        return WatchService.statusJson();
    }

    /** 切换盯站诊断模式：开启后每次轮询都念一句，用来确认服务是否在跑。 */
    @JavascriptInterface
    public boolean toggleWatchDiag() {
        return WatchService.toggleDiag();
    }

    /** 锁屏通知开关：关掉后盯站/下车提醒只在后台播报，不弹锁屏通知。 */
    @JavascriptInterface
    public void setLockNotify(boolean on) {
        Notify.setEnabled(activity, on);
    }

    /** 锁屏通知当前是否开启（默认开）。 */
    @JavascriptInterface
    public boolean lockNotifyOn() {
        return Notify.enabled(activity);
    }

    /** 盯站播报开关（默认开）。 */
    @JavascriptInterface
    public boolean watchVoiceOn() { return VoicePrefs.watchOn(activity); }

    @JavascriptInterface
    public void setWatchVoice(boolean on) { VoicePrefs.setWatchOn(activity, on); }

    /** 下车提醒播报开关（默认开）。 */
    @JavascriptInterface
    public boolean alightVoiceOn() { return VoicePrefs.alightOn(activity); }

    @JavascriptInterface
    public void setAlightVoice(boolean on) { VoicePrefs.setAlightOn(activity, on); }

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
     * 渠道），3 秒后自停，不做盯站/定位/播报。这样用户第一次进系统通知设置
     * 就能看到这两个渠道、去开「锁屏显示」——不用等真正用过盯站才有渠道。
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
            Log.i(TAG, "已预热盯站/下车通知渠道");
        } catch (Throwable e) {
            Log.w(TAG, "预热通知渠道失败", e);
        }
    }

    /** 直接打开盯站通知渠道的系统设置页，让用户一步打开「锁屏显示」。 */
    @JavascriptInterface
    public void openWatchChannelSettings() {
        try { activity.openChannelSettings(WatchService.channelId()); }
        catch (Throwable e) { Log.w(TAG, "打开盯站渠道设置失败", e); }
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
     * 盯站/下车提醒等后台服务也不受影响。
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

    private Object dispatch(String method, JSONObject args) throws Exception {
        /* 按城市分流：掌上公交城市（mg-）走 MyGolbsClient，其余走车来了。
           两家输出 JSON 结构一致，页面无需感知数据源。 */
        final boolean mg = MyGolbsClient.isMine(cityIdOf(args));
        /* 西昌只有换乘规划（/search 实测可用），实时到站/线路目录都拿不到。
           其余方法一律如实报「不支持」，不能返回空数组冒充「这条线没车」。 */
        final boolean xc = XichangClient.isMine(cityIdOf(args));
        if (xc && !"transit".equals(method) && !"nearby".equals(method)
                && !"detail".equals(method) && !"arrivals".equals(method)
                && !"stationStatus".equals(method)
                && !"matrix".equals(method)
                && !"city".equals(method) && !"citytable".equals(method)
                && !"location".equals(method) && !"permissions".equals(method)
                && !"synth".equals(method) && !"synthwav".equals(method)
                && !"appInfo".equals(method) && !"backend".equals(method)
                && !"navApps".equals(method)
                && !"yibinTrains".equals(method) && !"yibinSites".equals(method)) {
            throw new IllegalArgumentException("西昌只支持附近实时车辆、线路详情和换乘规划");
        }
        switch (method) {
            case "lines":
                return mg ? mgClientFor(args).searchLines(args.optString("key"))
                          : clientFor(args).searchLines(args.optString("key"));
            case "stations":
                return mg ? mgClientFor(args).searchStations(args.optString("key"))
                          : clientFor(args).searchStations(args.optString("key"));
            case "pois": {
                AmapBridge am = amap();
                if (am != null) {
                    try {
                        JSONArray r = am.searchPois(args.optString("key"));
                        if (r != null && r.length() > 0) return r;
                    } catch (Throwable e) { Log.w(TAG, "高德POI失败，回退车来了", e); }
                }
                if (mg) return new JSONArray();   // 掌上公交没有 POI 搜索
                return clientFor(args).searchPois(args.optString("key"));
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
                AmapBridge am = amap();
                if (am != null) {
                    try {
                        JSONObject r = am.transit(from.optDouble("lat"), from.optDouble("lng"), from.optString("name"),
                                dest.optDouble("lat"), dest.optDouble("lng"), dest.optString("name"));
                        if (r != null && r.optJSONArray("transits") != null && r.optJSONArray("transits").length() > 0) return r;
                    } catch (Throwable e) { Log.w(TAG, "高德规划失败，回退车来了", e); }
                }
                return clientFor(args).transit(
                        from.optDouble("lat"), from.optDouble("lng"), from.optString("name"),
                        dest.optDouble("lat"), dest.optDouble("lng"), dest.optString("name"),
                        args.optString("strategy", "0"));
            }
            case "detail":
                if (xc) return xcClientFor(args).lineDetail(args.optString("lineId"));
                return mg ? mgClientFor(args).lineDetail(args.optString("lineId"))
                          : clientFor(args).lineDetail(args.optString("lineId"));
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
                return clientFor(args).stationStatus(args.optString("lineId"), args.getJSONObject("station"));
            case "arrivals":
                if (xc) {
                    return xcClientFor(args).arrivals(args.optString("lineId"),
                            args.optJSONObject("station"));
                }
                return mg ? mgClientFor(args).arrivals(args.optString("lineId"), args.getJSONObject("station"))
                          : clientFor(args).arrivals(args.optString("lineId"), args.getJSONObject("station"));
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
                return mg ? mgClientFor(args).stationMatrix(
                        args.optString("lineId"), args.optInt("fromOrder", 1), args.optInt("window", 10))
                          : clientFor(args).stationMatrix(
                        args.optString("lineId"), args.optInt("fromOrder", 1), args.optInt("window", 10));
            case "nearbyPhysical":
                /* 附近物理站点（车来了 App 同款接口）：一次回全部附近站台，
                   用 physicalStId 区分同名的「招呼站」 */
                return clientFor(args).nearbyPhysical(args.optDouble("lat"), args.optDouble("lng"));
            case "nearby":
                if (xc) {
                    return xcClientFor(args).nearby(args.optDouble("lat"), args.optDouble("lng"),
                            args.optInt("limit", 5));
                }
                return mg ? mgClientFor(args).nearby(args.optDouble("lat"), args.optDouble("lng"), args.optInt("limit", 5))
                          : clientFor(args).nearby(args.optDouble("lat"), args.optDouble("lng"), args.optInt("limit", 5));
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
                /* 城市选择器：车来了城市 + 掌上公交补充城市合并。
                   车来了表里有几条 covered=false 的占位（德阳/广元/广安/甘孜/阿坝），
                   这些地方掌上公交已经有数据了，必须移除旧的「暂无数据」条目，
                   否则同一个城市出现两行、用户点到灰的那行。凉山没数据，保留。 */
                JSONArray all = ChelaileClient.cityTable();
                JSONArray kept = new JSONArray();
                for (int i = 0; i < all.length(); i++) {
                    JSONObject item = all.optJSONObject(i);
                    if (item != null && !item.optBoolean("covered", true)) {
                        String n = item.optString("name", "");
                        String mgId = MyGolbsClient.cityIdOfName(n);
                        if (mgId.isEmpty() && n.contains("甘孜")) mgId = "mg-ganzi";
                        if (mgId.isEmpty() && n.contains("阿坝")) mgId = "mg-aba";
                        if (!mgId.isEmpty()) continue;      // 已被掌上公交覆盖，丢掉旧占位
                        /* 凉山：州府西昌已经有实时车辆（xc- 数据源），
                           别再显示「全域暂无数据」的灰条，直接指到西昌 */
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
                            continue;
                        }
                    }
                    kept.put(all.opt(i));
                }
                JSONArray extra = MyGolbsClient.cityTable();
                for (int i = 0; i < extra.length(); i++) kept.put(extra.opt(i));
                JSONArray xcTable = XichangClient.cityTable();
                for (int i = 0; i < xcTable.length(); i++) kept.put(xcTable.opt(i));
                return kept;
            }
            default:
                throw new IllegalArgumentException("未知方法 " + method);
        }
    }
}