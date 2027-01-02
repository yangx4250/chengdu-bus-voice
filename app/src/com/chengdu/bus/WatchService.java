package com.chengdu.bus;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * 上车提醒前台服务：App 退到后台后继续每 30 秒查一次，按 10 分钟 / 5 分钟 / 2 站三个节点各播一次。
 *
 * 为什么必须放原生：WebView 的 JS 定时器在后台会被系统挂起，靠 JS 是盯不住的。
 */
public final class WatchService extends Service {

    private static final String TAG = "CdBusWatch";
    /* v4：重要度改回 DEFAULT。v3 的 HIGH 在实时活动刷新时会被系统放大成
       heads-up 卡片；DEFAULT 仍可在锁屏常驻，但不会在每次更新时弹大卡片。 */
    private static final String CHANNEL_ID = "cdbus_watch_v4";
    private static final String CHANNEL_NAME = "公交上车提醒（锁屏常驻）";
    private static final int NOTIFICATION_ID = 1001;
    private static final long INTERVAL_MS = 15000;
    /** 仅刷新常驻通知的间隔：系统实时活动约 5 秒无更新会收起，网络轮询仍保持 15 秒。 */
    private static final long NOTIFY_REFRESH_MS = 4000;

    public static final String ACTION_START = "com.chengdu.bus.WATCH_START";
    public static final String ACTION_STOP = "com.chengdu.bus.WATCH_STOP";
    /** 首次授权后预热：只建渠道+发常驻通知，不做上车提醒/定位/播报，几秒后自停。 */
    public static final String ACTION_PRIME = "com.chengdu.bus.WATCH_PRIME";

    private final Handler handler = new Handler(Looper.getMainLooper());
    /** 网络请求必须离开主线程（Android 会抛 NetworkOnMainThreadException）。 */
    private final java.util.concurrent.ExecutorService netPool =
            java.util.concurrent.Executors.newSingleThreadExecutor();
    /** 上一轮轮询是否还在跑（singleflight）：防止慢网时任务在单线程池里无限堆积。 */
    private final java.util.concurrent.atomic.AtomicBoolean pollInFlight =
            new java.util.concurrent.atomic.AtomicBoolean(false);
    /** 上车提醒的城市。启动时从 Intent 带入，服务重启时从 SharedPreferences 恢复。 */
    private String cityId = ChelaileClient.CITY_ID;
    private String cityName = ChelaileClient.CITY_NAME;
    private ChelaileClient client = new ChelaileClient();
    /* 广元/德阳/广安/甘孜/阿坝走掌上公交、西昌走月城公交，后台上车提醒必须和前台
       一样分流。以前这里只有 ChelaileClient，setCity("mg-deyang") 在车来了里
       落空后仍停在成都节点，于是这些城市一进后台就永远「查询失败」。 */
    private MyGolbsClient mgClient;
    private XichangClient xcClient;
    private WakeKeeper wake;
    private Speech speech;

    private String lineId = "";
    private String lineName = "";
    private String stationId = "";
    private String stationName = "";
    private String toward = "";
    private int order = 1;
    private double lat = 0;
    private double lng = 0;
    /** 用户指定的要盯的车辆 busId；空 = 默认盯最近那辆。 */
    private String targetBusId = "";

    private static volatile String currentBusId = "";
    /** 上一轮这辆车离目标站还有几站（-1 表示还没读到过）。
        用来判断「车消失时是不是刚好快到站」——车在两轮之间开过站时，
        数据源会把已过站的车整辆丢掉，只能靠这个信息兜住。 */
    private int lastAway = -1;
    /** 最近一轮拿到的预计到达秒数；-1 表示暂无，0 表示到站。 */
    private volatile int lastEta = -1;
    /** 拿到 lastEta 的时刻（毫秒），用来把相对秒数换算成固定到站时刻，避免心跳刷新时漂移。 */
    private volatile long lastEtaAt = 0;
    /** 连续几轮在列表里找不到盯的那辆车 / 列表为空 */
    private int missTicks = 0;
    /** away==0 首次出现的时间戳（没有真实距离时，连续确认一段时间才算真到站）。
        0 表示当前没在确认。 */
    private long zeroAwaySince = 0;
    private static final long ARRIVE_CONFIRM_MS = 45 * 1000;  /* 无米数时连续 0 站 45 秒 */
    /* 上车提醒播报阈值：100 米。人听到「已到站，请上车」后要站起来、走到车门，
       50 甚至 30 米常常来不及。界面上的「已到站」另有一套（50 米），互不影响。 */
    private static final int ARRIVE_NEAR_M = 100;
    /* static：这些「已播节点」要暴露给页面 —— 后台/锁屏播过之后，
       页面接手前台时必须知道哪些节点已经念过，否则回到 App 会再念一遍。
       页面通过 watchStatus() 读走它们，与自己的 watchMarks 对齐。 */
    private static volatile boolean spoke10m = false;
    private static volatile boolean spoke5m = false;
    private static volatile boolean spoke2s = false;
    private static volatile boolean spoke1s = false;
    private static volatile boolean spokeArrived = false;
    /** 起点站发车提醒：盯的站离起点 1~3 站时，起点一有车发出就播一次。 */
    private static volatile boolean spokeDepart = false;
    private String lastMessage = "准备开始上车提醒…";

    /* 给「后台播报自检」面板用的运行状态 */
    private static volatile boolean RUNNING = false;
    /** 服务是不是因为「到站」自己收尾了。页面只认这个标记来清上车提醒，
        running=false 本身可能只是「还没起来」，不能当成结束。 */
    private static volatile boolean FINISHED_ARRIVED = false;
    /** 用户从通知「取消」按钮手动取消上车提醒：页面回前台时要同步收掉。 */
    private static volatile boolean CANCELLED_BY_USER = false;
    private static volatile String LAST_SPEAK = "还没播过";
    private static volatile long LAST_TICK_AT = 0;
    /* 最近一次**成功拿到数据**的时刻。和 LAST_TICK_AT（每轮轮询时刻）分开：
       网络卡住时 tick 仍会推进 LAST_TICK_AT，如果拿它当数据时间，
       界面会显示「刚更新」而屏幕上其实是几分钟前的旧数据。 */
    private static volatile long LAST_SUCCESS_AT = 0;
    /** pollInFlight 的静态镜像：statusJson() 是 static，读不到实例字段。 */
    private static volatile boolean POLL_IN_FLIGHT = false;
    private static volatile long LAST_SPEAK_AT = 0;
    private static volatile boolean WAKE_HELD = false;
    /** 诊断模式：每次轮询都出声，用来确认服务到底有没有在跑。 */
    private static volatile boolean DIAG_SPEAK = false;
    private volatile boolean autoStopping = false;
    private static volatile int diagCount = 0;

    /** 供设置页跳转渠道设置用。 */
    static String channelId() { return CHANNEL_ID; }

    /** 切换诊断模式（每轮轮询都出声）。 */
    static boolean toggleDiag() {
        DIAG_SPEAK = !DIAG_SPEAK;
        diagCount = 0;
        return DIAG_SPEAK;
    }

    /** 服务运行状态 JSON，供页面自检面板显示。 */
    static String statusJson() {
        JSONObject out = new JSONObject();
        try {
            out.put("running", RUNNING);
            out.put("finishedArrived", FINISHED_ARRIVED);
            out.put("cancelled", CANCELLED_BY_USER);
            out.put("pollInFlight", POLL_IN_FLIGHT);
            out.put("lastMessage", LAST_SPEAK);
            out.put("lastTickAt", LAST_TICK_AT);
            out.put("lastSuccessAt", LAST_SUCCESS_AT);
            out.put("lastSpeakAt", LAST_SPEAK_AT);
            out.put("wakeHeld", WAKE_HELD);
            out.put("diag", DIAG_SPEAK);
            /* 已播节点：页面回前台时读取，避免后台播过的节点再播一遍 */
            out.put("spokeBusId", currentBusId == null ? "" : currentBusId);
            out.put("spoke10m", spoke10m);
            out.put("spoke5m", spoke5m);
            out.put("spoke2s", spoke2s);
            out.put("spoke1s", spoke1s);
            out.put("spokeArrived", spokeArrived);
            out.put("spokeDepart", spokeDepart);
        } catch (Exception ignored) {
        }
        return out.toString();
    }

    /** 轻量刷新实时活动通知，不发网络请求；数据变化仍由 ticker/poll 覆盖。 */
    private final Runnable notifyRefresh = new Runnable() {
        @Override
        public void run() {
            if (!RUNNING) return;
            notifyWithDataAge();
            handler.postDelayed(this, NOTIFY_REFRESH_MS);
        }
    };

    private final Runnable ticker = new Runnable() {
        @Override
        public void run() {
            /* 每轮续一次唤醒锁，保证下一轮 tick 之前 CPU 不会睡 */
            if (wake != null) { wake.acquire(); WAKE_HELD = wake.held(); }
            LAST_TICK_AT = System.currentTimeMillis();
            /* poll() 里有 HTTP 请求，必须放到后台线程；
               之前直接在主线程跑 → NetworkOnMainThreadException，上车提醒永远查不到数据。

               加防重入：单线程池是无界队列，网速慢时一次 poll 可能超过 15 秒
               （连查详情 + 到站，各有十几秒超时），每 15 秒又塞一个任务进去，
               队列会无限堆积 —— 播报越来越滞后，还特别费电。 */
            if (!pollInFlight.compareAndSet(false, true)) {
                /* 上一轮网络请求还没回来：**只发心跳通知**，不排新的网络任务。
                   通知沿用上一次的数据，并标出数据是什么时候拿到的 ——
                   既不会让队列堆积，用户也能看出「还在查、只是数据旧」。 */
                notifyWithDataAge();
                handler.postDelayed(this, INTERVAL_MS);
                return;
            }
            POLL_IN_FLIGHT = true;
            netPool.execute(new Runnable() {
                @Override
                public void run() {
                    try {
                        poll();
                    } catch (Throwable e) {
                        Log.w(TAG, "tick 异常（继续跑）", e);
                    } finally {
                        pollInFlight.set(false);
                        POLL_IN_FLIGHT = false;
                    }
                }
            });
            /* 投递后立刻刷一次通知：网络慢时 poll() 要几秒才回来，
               这期间通知不能一直停在上一轮的内容上（用户会以为服务没动）。
               poll() 拿到新数据后会再覆盖一次，这里只是保底。 */
            notifyWithDataAge();
            /* 诊断模式：每轮都念一句，用来区分「服务没跑」和「服务跑了但没触发播报」 */
            if (DIAG_SPEAK && speech != null) {
                speech.speak("上车提醒服务第 " + (++diagCount) + " 次轮询", new Speech.Callback() {
                    @Override
                    public void onResult(boolean spoken, String detail) {
                        LAST_SPEAK = (spoken ? "✅ " : "❌ ") + detail;
                    }
                });
            }
            handler.postDelayed(this, INTERVAL_MS);
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        /* 首条前台通知优先；TTS 引擎绑定放到 startForeground 之后。
           Speech 只在这里构造（很轻，不绑引擎），任何入口都能直接用；
           以前只在 onStartCommand 里懒创建，预热/自检路径拿到的是 null。 */
        wake = new WakeKeeper(this);
        if (speech == null) speech = new Speech(this);
        createChannel();
        LiveIsland.prepare(this);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            CANCELLED_BY_USER = true;
            RUNNING = false;
            try {
                getSharedPreferences("cdbus_watch", MODE_PRIVATE).edit().clear().apply();
            } catch (Throwable ignored) {}
            stopForeground(true);
            stopSelf();
            return START_NOT_STICKY;
        }
        if (intent != null && ACTION_PRIME.equals(intent.getAction())) {
            if (RUNNING) return START_STICKY;
            /* 预热：createChannel() 已在 onCreate 调用；这里只发常驻通知，
               让系统在通知设置里生成这个渠道，用户才能去开「锁屏显示」。
               不启动 ticker、不定位、不播报。 */
            startForeground(NOTIFICATION_ID,
                    buildNotification("通知已就绪，可在系统设置里开启锁屏显示"));
            handler.postDelayed(new Runnable() {
                @Override public void run() { if (!RUNNING) stopSelf(); }
            }, 3000);
            return START_NOT_STICKY;
        }
        if (intent == null || intent.getStringExtra("lineId") == null) {
            // 服务被系统重启时 Intent 可能是空的：从 SharedPreferences 恢复
            loadTarget();
        } else {
            lineId = intent.getStringExtra("lineId");
            lineName = intent.getStringExtra("lineName");
            stationId = intent.getStringExtra("stationId");
            stationName = intent.getStringExtra("stationName");
            toward = intent.getStringExtra("toward");
            order = intent.getIntExtra("order", 1);
            lat = intent.getDoubleExtra("lat", 0);
            lng = intent.getDoubleExtra("lng", 0);
            targetBusId = intent.getStringExtra("busId");
            if (targetBusId == null) targetBusId = "";
            String wantedCity = intent.getStringExtra("cityId");
            if (wantedCity != null && !wantedCity.isEmpty()) {
                cityId = wantedCity;
                cityName = ChelaileClient.cityNameOf(wantedCity);
            }
            client = new ChelaileClient().setCity(cityId);
            if (MyGolbsClient.isMine(cityId)) {
                mgClient = new MyGolbsClient(cityId);
            } else if (XichangClient.isMine(cityId)) {
                xcClient = new XichangClient(cityId);
            }
            if (lineId == null) lineId = "";
            if (lineName == null) lineName = "";
            if (stationId == null) stationId = "";
            if (stationName == null) stationName = "";
            if (toward == null) toward = "";
            saveTarget();
        }

        currentBusId = targetBusId == null ? "" : targetBusId;
        CANCELLED_BY_USER = false;
        lastAway = -1;
        lastEta = -1;
        lastEtaAt = 0;
        missTicks = 0;
        autoStopping = false;
        spoke10m = false;
        spoke5m = false;
        spoke2s = false;
        spoke1s = false;
        spokeArrived = false;
        lastMessage = BusText.lineLabel(lineName) + " · " + stationName + " · 上车提醒中";

        startForeground(NOTIFICATION_ID, buildNotification(lastMessage));
        if (speech == null) speech = new Speech(this);
        /* 息屏后 CPU 休眠会冻结 Handler 定时器 → 拿唤醒锁保活 */
        if (wake != null) { wake.acquire(); WAKE_HELD = wake.held(); }
        RUNNING = true;
        FINISHED_ARRIVED = false;
        handler.removeCallbacks(ticker);
        handler.post(ticker);
        handler.removeCallbacks(notifyRefresh);
        handler.postDelayed(notifyRefresh, NOTIFY_REFRESH_MS);
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacks(ticker);
        handler.removeCallbacks(notifyRefresh);
        try { netPool.shutdownNow(); } catch (Throwable ignored) {}
        RUNNING = false;
        WAKE_HELD = false;
        if (wake != null) wake.release();
        if (speech != null) speech.shutdown();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void saveTarget() {
        getSharedPreferences("cdbus_watch", MODE_PRIVATE).edit()
                .putString("lineId", lineId)
                .putString("lineName", lineName)
                .putString("stationId", stationId)
                .putString("stationName", stationName)
                .putString("toward", toward)
                .putString("busId", targetBusId == null ? "" : targetBusId)
                .putString("cityId", cityId)
                .putInt("order", order)
                .putFloat("lat", (float) lat)
                .putFloat("lng", (float) lng)
                .apply();
    }

    private void loadTarget() {
        android.content.SharedPreferences p = getSharedPreferences("cdbus_watch", MODE_PRIVATE);
        lineId = p.getString("lineId", "");
        lineName = p.getString("lineName", "");
        stationId = p.getString("stationId", "");
        stationName = p.getString("stationName", "");
        toward = p.getString("toward", "");
        targetBusId = p.getString("busId", "");
        cityId = p.getString("cityId", ChelaileClient.CITY_ID);
        cityName = ChelaileClient.cityNameOf(cityId);
        client = new ChelaileClient().setCity(cityId);
        order = p.getInt("order", 1);
        lat = p.getFloat("lat", 0);
        lng = p.getFloat("lng", 0);
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (manager == null) return;
        /* DEFAULT：实时活动只做常驻通知岛/锁屏卡片，不触发 heads-up 大卡片 */
        NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID, CHANNEL_NAME, NotificationManager.IMPORTANCE_DEFAULT);
        channel.setDescription("上车提醒时在后台刷新到站并播报，锁屏常驻显示");
        /* 小米/HyperOS 的坑：完全静默（无声无震动）的渠道，会被默认设成
           「在锁定屏幕上 = 完全不显示通知」，代码设的 VISIBILITY_PUBLIC 会被忽略。
           给一条极短的提示音 + 轻震动，让它被归类成「重要通知」，锁屏才会显示。
           所有渠道统一开震动（用户要求）。 */
        channel.enableVibration(true);
        channel.setVibrationPattern(new long[]{0, 120});
        android.media.AudioAttributes atts = new android.media.AudioAttributes.Builder()
                .setUsage(android.media.AudioAttributes.USAGE_NOTIFICATION)
                .setContentType(android.media.AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build();
        channel.setSound(android.provider.Settings.System.DEFAULT_NOTIFICATION_URI, atts);
        /* 锁屏上显示完整内容 */
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        manager.createNotificationChannel(channel);
    }

    private Notification buildNotification(String text) {
        Intent open = new Intent(this, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
        PendingIntent pending = PendingIntent.getActivity(this, 0, open, flags);

        Notification.Builder builder;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            builder = new Notification.Builder(this, CHANNEL_ID);
        } else {
            builder = new Notification.Builder(this);
        }
        /* Android 12+ 默认可延后前台服务通知；上车提醒点击后应直接给出可见反馈。
           这里用字面量 1（= FOREGROUND_SERVICE_IMMEDIATE）而不是引用常量：
           常量要求编译目标 ≥ API 31，用低版本 android.jar 编译会直接报
           「cannot find symbol」，而值本身是稳定的。 */
        if (Build.VERSION.SDK_INT >= 31) {
            builder.setForegroundServiceBehavior(1);
        }
        String title = BusText.lineLabel(lineName) + " · " + stationName;
        builder
                .setContentTitle(title)
                .setContentText(text)
                .setSmallIcon(android.R.drawable.ic_menu_directions)   // 用系统图标，避免依赖生成的 R
                .setOngoing(true)
                .setContentIntent(pending)
                .setOnlyAlertOnce(true)
                .setCategory("progress")
                /* 锁屏上也要能看见（v1.0.45）：国产 ROM 对前台服务通知的锁屏可见性
                   默认按「私密」处理，不设 PUBLIC 的话锁屏上只显示「已隐藏内容」。 */
                .setVisibility(Notification.VISIBILITY_PUBLIC);
        /* 首次启动还没有站数/ETA：先只发普通常驻通知，不请求实时活动。
           否则系统先显示「上车提醒 --:--」，数据回来再切换时岛会短暂消失并触发大卡片。 */
        if (lastAway >= 0 || FINISHED_ARRIVED) {
            LiveIsland.apply(this, builder, "cdbus_watch", islandChip(), islandClock(),
                    title, text == null ? "" : text, islandProgress(), islandProgressIndeterminate(),
                    "取消", WatchService.class, ACTION_STOP);
        }
        return builder.build();
    }

    /** 右侧预计到站时刻（HH:mm）：用拿数据的那一刻 + ETA 计算，心跳刷新时不会漂。 */
    private String islandClock() {
        try {
            if (lastEta < 0 || lastEtaAt <= 0) return "--:--";
            long target = lastEtaAt + (long) lastEta * 1000L;
            return new SimpleDateFormat("HH:mm", Locale.CHINA).format(new Date(target));
        } catch (Throwable e) {
            return "--:--";
        }
    }

    /** 灵动岛/状态栏短状态。 */
    private String islandChip() {
        if (FINISHED_ARRIVED) return "已到站";
        if (lastAway >= 0) return lastAway == 0 ? "已到站" : "剩" + lastAway + "站";
        return "上车提醒中";
    }

    /** 以「从线路起点到盯的站」的进度映射到 0..100；数据未知时用不确定进度。 */
    private int islandProgress() {
        if (order <= 0 || lastAway < 0) return 0;
        int done = order - lastAway;
        if (done < 0) done = 0;
        if (done > order) done = order;
        return done * 100 / order;
    }

    private boolean islandProgressIndeterminate() {
        return order <= 0 || lastAway < 0;
    }

    /** 只有数据没有新进展时发的心跳通知：沿用 lastMessage，不追加数据更新时间，也不覆盖它。 */
    private void notifyWithDataAge() {
        if (lastMessage == null) return;
        NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (manager == null) return;
        manager.notify(NOTIFICATION_ID, buildNotification(lastMessage));
    }

    private void updateNotification(String text) {
        lastMessage = text;
        NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (manager == null) return;
        manager.notify(NOTIFICATION_ID, buildNotification(text));
    }

    private void poll() {
        LAST_TICK_AT = System.currentTimeMillis();
        /* 参数不全时把原因写进通知，而不是静默 return —— 否则界面看起来「在上车提醒」，
           实际上一次都没查过，用户完全无从判断。 */
        if (lineId.isEmpty() || stationId.isEmpty()) {
            updateNotification("⚠ 上车提醒参数缺失（线路=" + (lineId.isEmpty() ? "空" : "有")
                    + " 站点=" + (stationId.isEmpty() ? "空" : "有") + "），请重新点 📌");
            Log.w(TAG, "poll 参数缺失：lineId=" + lineId + " stationId=" + stationId);
            return;
        }
        JSONObject station = new JSONObject();
        try {
            station.put("stationId", stationId);
            station.put("order", order);
            station.put("name", stationName);
            station.put("lat", lat);
            station.put("lng", lng);
        } catch (Exception e) {
            updateNotification("⚠ 构造查询参数失败：" + e.getMessage());
            return;
        }

        try {
            JSONArray buses = arrivalsOf(lineId, station);
            /* 走到这里才算真正拿到了数据，数据时间戳在这记 */
            LAST_SUCCESS_AT = System.currentTimeMillis();

            /* 盯的是**这一辆车**，所以按 busId 找，不能只取 buses[0]。
               关键原因：车开过本站后，数据层会把「已过站」的车整辆丢掉
               （distanceToWaitStn < 0 → continue），stationsAway 又被截断到 0。
               于是 30 秒一轮的轮询很容易看到「还有 1 站」→ 下一轮车直接消失，
               列表第一个换成了后面那辆很远的车 —— away == 0 永远等不到，
               上车提醒就一直不结束（息屏时轮询更稀，几乎必然错过）。
               现在：车从列表里消失 + 上一轮已经很近 → 判定为已到站。 */
            JSONObject bus = null;
            for (int i = 0; i < buses.length(); i++) {
                JSONObject b = buses.getJSONObject(i);
                if (!currentBusId.isEmpty() && currentBusId.equals(b.optString("busId", ""))) {
                    bus = b;
                    break;
                }
            }

            /* 刚开始上车提醒（还没记住是哪辆车）：取最近的那辆 */
            if (bus == null && currentBusId.isEmpty() && buses.length() > 0) {
                bus = buses.getJSONObject(0);
            }

            boolean vanished = (bus == null) && !currentBusId.isEmpty();
            /* 列表为空也算「可能已经到站」，但要连续两轮才认，防止上游抽风 */
            boolean emptyList = buses.length() == 0;
            if (vanished || emptyList) {
                missTicks++;
                /* 指定的车一直没出现（比如选到了已过站的车 / 数据源不再返回）：
                   两轮后放弃指定车，退回普通上车提醒，下一辆出现时照常提醒 */
                if (vanished && lastAway < 0 && missTicks >= 2) {
                    currentBusId = "";
                    targetBusId = "";
                    try {
                        getSharedPreferences("cdbus_watch", MODE_PRIVATE).edit()
                                .putString("busId", "").apply();
                    } catch (Throwable ignored) {}
                    missTicks = 0;
                    if (buses.length() > 0) {
                        bus = buses.getJSONObject(0);
                    } else {
                        updateNotification("当前没有在途车辆");
                        return;
                    }
                } else {
                /* 判定「车已经开过站」的把握程度：
                     - 上一轮已经很近（≤2 站）→ 一轮消失就认，反应快
                     - 上一轮 3~4 站            → 要连续两轮都找不到才认，
                                                  避免上游偶发缺数据被误判成到站
                     - 更远                     → 不认为是到站（只是数据抖动） */
                boolean veryNear = lastAway >= 0 && lastAway <= 2;
                boolean near = lastAway >= 0 && lastAway <= 4;
                boolean confident = veryNear || (near && missTicks >= 2);
                if (confident) {
                    /* 车已经开过本站：按「已到站」收尾 */
                    if (!spokeArrived) {
                        spokeArrived = true;
                        spoke10m = true;
                        spoke5m = true;
                        spoke2s = true;
                        spoke1s = true;
                        updateNotification(stationName + " · 已到站，请上车");
                        announce("已到站，请上车");
                        finishAndStop(10 * 1000);
                    }
                    return;
                }
                updateNotification(emptyList ? "当前没有在途车辆" : "正在确认车辆位置…");
                return;
                }
            }
            missTicks = 0;

            String busId = bus.optString("busId", "");
            if (!busId.equals(currentBusId)) {
                currentBusId = busId;
                spoke10m = false;
                spoke5m = false;
                spoke2s = false;
                spoke1s = false;
                spokeArrived = false;
                spokeDepart = false;
            }

            int away = bus.optInt("stationsAway", -1);
            int eta = bus.isNull("etaSeconds") ? -1 : bus.optInt("etaSeconds", -1);
            lastAway = away;
            lastEta = eta;
            lastEtaAt = LAST_SUCCESS_AT > 0 ? LAST_SUCCESS_AT : System.currentTimeMillis();
            String detail = away >= 0 ? ("还有" + awayWords(away) + "站") : "";
            if (eta > 0) {
                detail += (detail.isEmpty() ? "" : "，") + Math.max(1, Math.round(eta / 60f)) + " 分钟";
            }
            updateNotification(detail.isEmpty() ? "等待车辆" : detail);

            /* 播报规则：五个节点各播一次，绝不重复
                 ① 10 分钟 ② 5 分钟 ③ 2 站 ④ 1 站 ⑤ 已到站
               到站判定（方案 D，与前端一致）：
                 - eta 明确为 0（上游真给了 0，不是 -1）→ 到站；
                 - 有真实距离（distanceMeters >= 0）→ 30 米内才算到站，远了不算；
                 - 没距离 → away<=0 连续保持 ARRIVE_CONFIRM_MS 才确认，
                   挡住上游把 order 提前记成本站导致的误报。 */
            boolean arrivedNow = false;
            if (eta == 0) {
                arrivedNow = true;                       /* 上游明确给了 0 */
            } else {
                int dist = bus.optInt("distanceMeters", -1);
                if (dist >= 0) {
                    arrivedNow = dist <= ARRIVE_NEAR_M;   /* 有米数：看距离 */
                    zeroAwaySince = 0;
                } else if (away <= 0) {
                    /* 没米数：连续确认 */
                    long now = System.currentTimeMillis();
                    if (zeroAwaySince == 0) zeroAwaySince = now;
                    arrivedNow = (now - zeroAwaySince) >= ARRIVE_CONFIRM_MS;
                } else {
                    zeroAwaySince = 0;                   /* 又离远了，重置 */
                }
                /* GPS 兜底：界面矩阵切片显示 98 米（≤100 该播），但 arrivals
                   的 distanceMeters 可能是另一辆车的值。用车 GPS 坐标直接算到
                   本站的距离（和界面同源），≤100 米就播。 */
                if (!arrivedNow) {
                    double bg = bus.optDouble("lat", 0), bl = bus.optDouble("lng", 0);
                    if (bg != 0 && bl != 0 && lat != 0 && lng != 0) {
                        double gm = geoMeters(bg, bl, lat, lng);
                        if (gm >= 0 && gm <= ARRIVE_NEAR_M) arrivedNow = true;
                    }
                }
                /* ETA 兜底：距离在 50~150 临界区、ETA ≤90 秒也算到站。
                   发车桩距离几百米外不会误判。 */
                if (!arrivedNow && dist > 0 && dist <= 150 && eta > 0 && eta <= 90) {
                    arrivedNow = true;
                }
            }
            if (arrivedNow) zeroAwaySince = 0;

            /* 起点站发车提醒（v1.0.13）：盯的站离起点只有 1~3 站时，
               起点一有车发出就立刻播一次，让用户知道「车刚发车」。
               每辆车只播一次（busId 变了才重置）。 */
            if (!arrivedNow && order > 0 && order <= 3 && !spokeDepart) {
                /* 盯的站在起点 3 站内：这一站一有车就立刻播报一次（每辆车一次）。
                   直接看本站当前车辆，不再查起点站 arrivals（车驶离起点后会被过滤掉）。 */
                if (away >= 0) {
                    spokeDepart = true;
                    announce("起点站已发车，" + (away > 0
                            ? "还有" + awayWords(away) + "站到你这站" : "马上到你这站"));
                }
            }

            if (arrivedNow) {
                /* 到站优先：一旦到站就只播「已到站」，不再补播前面的节点。
                   播完即**自动取消上车提醒** —— 上车提醒是「等这一辆车」，
                   车到了任务就完成，不接着盯下一辆（避免半夜被后续车辆吵醒）。 */
                if (!spokeArrived) {
                    spokeArrived = true;
                    spoke10m = true;   // 标记为已播，防止后续 tick 再补
                    spoke5m = true;
                    spoke2s = true;
                    spoke1s = true;
                    updateNotification(stationName + " · 已到站，请上车");
                    announce("已到站，请上车");
                    finishAndStop(10 * 1000);  // 留 10 秒让语音播完再停（含开头 0.5 秒缓冲）
                }
            } else {
                /* 播报规则：按「最紧急的那一档」只播一次，用当前实际 ETA。
                   以前 10/5/2 站各判一次，ETA 从 700 秒直接跳到 200 秒时会
                   连播两句（前一句已经过时）；跳过 5 分钟档时 10 分钟那档
                   又永远补不上。现在只播当前最紧急的一档。 */
                if (away == 1 && !spoke1s) {
                    spoke1s = true;
                    spoke2s = true;
                    spoke10m = true;
                    spoke5m = true;
                    announce("还有一站到站");
                } else if (away == 2 && !spoke2s) {
                    spoke2s = true;
                    spoke10m = true;      /* 更宽松的档不再播 */
                    spoke5m = true;
                    /* 念汉字不念裸数字：TTS 里「2」又轻又短，夹在中文里听不清 */
                    announce("还有 " + awayWords(away) + "站到站");
                } else if (eta > 0 && eta <= 300 && !spoke5m) {
                    spoke5m = true;
                    spoke10m = true;
                    announce(etaWords(eta));
                } else if (eta > 0 && eta <= 630 && !spoke10m) {
                    spoke10m = true;
                    announce(etaWords(eta));
                }
            }
        } catch (Exception e) {
            Log.w(TAG, "上车提醒刷新失败", e);
            updateNotification("⚠ 查询失败：" + (e.getMessage() == null ? e.toString() : e.getMessage()));
            LAST_SPEAK = "查询失败：" + (e.getMessage() == null ? e.toString() : e.getMessage());
        }
    }

    /**
     * 到站后的自动收尾：延迟几秒（让「已到站」播完），
     * 然后清掉持久化目标、停掉前台服务 —— 上车提醒就此结束，不再盯下一辆车。
     */
    private void finishAndStop(long delayMs) {
        if (autoStopping) return;
        autoStopping = true;
        Log.i(TAG, "上车提醒到站，"+ delayMs +"ms 后自动结束");
        handler.postDelayed(new Runnable() {
            @Override
            public void run() {
                try {
                    // 清掉保存的目标，App 重启后不会又自动盯上
                    getSharedPreferences("cdbus_watch", MODE_PRIVATE).edit().clear().apply();
                    RUNNING = false;
                    FINISHED_ARRIVED = true;
                    WAKE_HELD = false;
                    LAST_SPEAK = "已到站，上车提醒自动结束";
                    LAST_SPEAK_AT = System.currentTimeMillis();
                    stopForeground(true);
                    stopSelf();
                    Log.i(TAG, "上车提醒已自动结束");
                } catch (Throwable e) {
                    Log.w(TAG, "自动结束上车提醒失败", e);
                }
            }
        }, delayMs);
    }

    /** 把秒数说成中文：「大约 6 分 30 秒」/「大约 10 分钟」/「30 秒内」。 */
    /** 两点球面距离（米），用于上车提醒 GPS 兜底：车 GPS 到本站坐标。 */
    private static double geoMeters(double lat1, double lng1, double lat2, double lng2) {
        if (lat1 == 0 && lng1 == 0) return -1;
        final double R = 6371000.0;
        double p1 = Math.toRadians(lat1), p2 = Math.toRadians(lat2);
        double dp = Math.toRadians(lat2 - lat1), dl = Math.toRadians(lng2 - lng1);
        double a = Math.sin(dp / 2) * Math.sin(dp / 2)
                + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) * Math.sin(dl / 2);
        return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    }

    /**
     * 站数中文读法：1 → 一，2 → 两，3 → 三 …
     *
     * TTS 念裸数字「2」又轻又短，夹在中文句子里几乎听不见（用户反馈
     * 「2 站那个播报里的 2 声音不明显」）。写成汉字后重音落在「两站」上。
     */
    private static String awayWords(int n) {
        if (n < 0) return "";
        /* 注意：只有个位用「两」（两站），十位及以上按普通话读「二十/二十四」 */
        String[] ones = {"零", "一", "两", "三", "四", "五", "六", "七", "八", "九"};
        String[] tensDigit = {"零", "一", "二", "三", "四", "五", "六", "七", "八", "九"};
        if (n <= 10) return n == 2 ? "两" : (n == 10 ? "十" : ones[n]);
        if (n < 20) return "十" + tensDigit[n - 10];
        if (n % 10 == 0 && n < 100) return tensDigit[n / 10] + "十";
        if (n < 100) return tensDigit[n / 10] + "十" + tensDigit[n % 10];
        return String.valueOf(n);
    }

    private static String etaWords(int seconds) {
        if (seconds <= 0) return "即将到站";
        int half = Math.round(seconds / 30f);
        if (half <= 1) return "30 秒内到站";
        int m = half / 2;
        int r = half % 2;
        return "大约 " + (r == 1 ? m + " 分 30 秒" : m + " 分钟") + "到站";
    }

    /** 起点站发车检查结果。 */
    private static final class Depart {
        final boolean departed;
        final int away;

        Depart(boolean departed, int away) {
            this.departed = departed;
            this.away = away;
        }
    }

    /**
     * 查本线起点站（order 1）的到站情况，判断是否刚有车发出。
     *
     * <p>车来了接口一次只给「离目标站最近的那辆车」，所以查起点站拿到的
     * stationsAway 就是「刚发出的车现在离起点几站」。0 站＝还在起点没走，
     * 1~3 站＝刚发车不久。拿不到数据返回 null（不播，避免误报）。</p>
     */
    /** 掌上公交补充线路（mg2|城市全名|...）的后台客户端：按需建并缓存。 */
    private MyGolbsClient mgSupplement;

    private MyGolbsClient mgSupplementFor(String lineId) {
        String full = MyGolbsClient.supplementCity(lineId);
        if (full.isEmpty()) return null;
        if (mgSupplement == null || !full.equals(mgSupplement.cityName())) {
            mgSupplement = new MyGolbsClient("mg2-" + full, full);
        }
        return mgSupplement;
    }

    /** 后台上车提醒的到站查询：按城市分流到对应数据源，和 BusBridge 一致。 */
    private JSONArray arrivalsOf(String wantLineId, JSONObject station) throws Exception {
        if (MyGolbsClient.isSupplementLine(wantLineId)) {
            MyGolbsClient sup = mgSupplementFor(wantLineId);
            if (sup == null) throw new IllegalArgumentException("补充线路所属城市缺失");
            return sup.arrivals(wantLineId, station);
        }
        if (mgClient != null) return mgClient.arrivals(wantLineId, station);
        if (xcClient != null) return xcClient.arrivals(wantLineId, station);
        return client.arrivals(wantLineId, station);
    }

    /** 后台上车提醒的线路详情：同上。 */
    private JSONObject lineDetailOf(String wantLineId) throws Exception {
        if (MyGolbsClient.isSupplementLine(wantLineId)) {
            MyGolbsClient sup = mgSupplementFor(wantLineId);
            if (sup == null) throw new IllegalArgumentException("补充线路所属城市缺失");
            return sup.lineDetail(wantLineId);
        }
        if (mgClient != null) return mgClient.lineDetail(wantLineId);
        if (xcClient != null) return xcClient.lineDetail(wantLineId);
        return client.lineDetail(wantLineId);
    }

    private Depart checkDeparture() {
        try {
            JSONArray stations = lineDetailOf(lineId).optJSONArray("stations");
            if (stations == null || stations.length() == 0) return null;
            JSONObject start = stations.getJSONObject(0);
            JSONObject target = new JSONObject();
            target.put("stationId", start.optString("stationId"));
            target.put("order", start.optInt("order", 1));
            target.put("name", start.optString("name"));
            target.put("lat", start.optDouble("lat", 0));
            target.put("lng", start.optDouble("lng", 0));
            JSONArray buses = arrivalsOf(lineId, target);
            if (buses == null || buses.length() == 0) return null;
            JSONObject first = buses.getJSONObject(0);
            int away = first.optInt("stationsAway", -1);
            if (away < 0) return null;
            return new Depart(away > 0 && away <= 3, away);
        } catch (Exception e) {
            Log.w(TAG, "起点站发车检查失败", e);
            return null;
        }
    }

    private void announce(String what) {
        /* 分工：**页面负责前台播报**（页面定时器只在亮屏前台跑），
           服务负责**后台/息屏**播报。用 isInteractive() 判断屏幕，
           而不是只看 VISIBLE —— 息屏时 Activity 仍 resumed，VISIBLE 恒为 true。
           之前用 frontAndScreenOn（要求亮屏）导致息屏时服务也不播，
           而页面又因 document.hidden 不播 → 死结。现在：
             亮屏前台 → 页面播（服务跳过，避免重复）
             息屏/后台 → 服务播（页面定时器不跑）
           两者条件互斥，任何时刻只有一方播。 */
        if (MainActivity.frontAndScreenOn(this)) {
            Log.i(TAG, "亮屏前台，由页面播报（服务跳过避免重复）");
            return;
        }
        /* 念出来用口语数字（716 → 七幺六）；通知标题仍显示原文 */
        String text = BusText.lineSpeech(lineName) + "，" + stationName + "站，" + what + "。";
        Log.i(TAG, "后台/息屏播报：" + text);
        /* 不再另发一条通知：前台服务的常驻通知已升级为 HIGH + 锁屏常驻，
           直接更新它就够了。以前另外发一条独立提醒会在锁屏上叠出两条
           （常驻的「还有 3 站」+ 另发的「大约 4 分钟」），用户看到重复。 */
        updateNotification(what);
        /* 铃声提醒模式不受「上车提醒播报」语音开关影响 */
        if ("ring".equals(VoicePrefs.autoMode(this))) {
            AlertTone.playBackground(this, BusText.lineLabel(lineName) + " · " + stationName, what);
            LAST_SPEAK = "铃声提醒";
            LAST_SPEAK_AT = System.currentTimeMillis();
            return;
        }
        boolean voice = VoicePrefs.watchOn(this);
        LAST_SPEAK = voice ? text : "播报已关闭";
        LAST_SPEAK_AT = System.currentTimeMillis();
        if (voice && speech != null) {
            speech.speak(text, new Speech.Callback() {
                @Override
                public void onResult(boolean spoken, String detail) {
                    Log.i(TAG, "播报结果：" + spoken + " " + detail);
                    LAST_SPEAK = (spoken ? "✅ " : "❌ ") + detail;
                }
            });
        }
    }
}