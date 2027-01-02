package com.chengdu.bus;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.drawable.Drawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.util.Log;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.view.View;
import android.view.ViewGroup;
import android.view.inputmethod.InputMethodManager;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.view.animation.AlphaAnimation;
import android.view.WindowInsetsController;
import android.webkit.WebViewClient;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

import org.json.JSONObject;

/**
 * 单页壳：界面全部在 assets/index.html 里，Java 只负责网络、解密、播报和定位。
 */
public final class MainActivity extends Activity {

    /** 供前台服务判断：界面当前是否可见（可见时由页面自己播，服务不抢）。 */
    public static volatile boolean VISIBLE = false;

    /**
     * 界面在前台 **并且屏幕亮着** 时，才交给页面自己播。
     *
     * 息屏时 Activity 仍然是 resumed（onPause 不触发），VISIBLE 还是 true，
     * 但 WebView 的 JS 定时器已经被系统冻结 —— 此时如果把播报交给页面，
     * 结果是「谁都没念」。所以要额外看屏幕状态。
     */
    public static boolean frontAndScreenOn(Context context) {
        if (!VISIBLE) return false;
        try {
            PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
            if (pm == null) return true;
            if (Build.VERSION.SDK_INT >= 20) return pm.isInteractive();
            return pm.isScreenOn();
        } catch (Throwable e) {
            return true;   // 判断不了就当亮屏，避免漏播
        }
    }

    private WebView web;
    private DetailMap detailMap;
    private boolean detailMapBackdropOn = false;
    /** Android 13+ 预测性返回手势回调（API 33 起替代 onBackPressed）。 */
    private OnBackInvokedCallback backCallback;
    private View splashView;   /* 原生启动覆盖层：盖住 WebView 加载空白，页面就绪后淡出 */
    private Drawable splashAnim;   /* 启动动画（API 28+ 动画 WebP）；静态回退时为 null */
    private boolean splashPageReady;   /* 页面 onPageFinished 是否已到达 */
    private boolean splashAnimDone;    /* 启动动画是否已完整播放（静态回退直接为 true） */
    private Speech speech;
    private BusBridge bridge;
    private Updater updater;
    private HotUpdate hotUpdate;
    /** 桌面长按快捷方式（res/xml/shortcuts.xml）带来的乘车码 id：alipay / tft。 */
    private String pendingRideShortcut = null;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        registerBackCallback();
        pendingRideShortcut = rideShortcutOf(getIntent());

        speech = new Speech(this);
        /* 清理上一测试版误加的独立播报渠道；上车提醒沿用自己的常驻通知。 */
        try {
            android.app.NotificationManager manager = (android.app.NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (manager != null) {
                manager.cancel(2010);
                if (Build.VERSION.SDK_INT >= 26) manager.deleteNotificationChannel("cdbus_speech_banner_v1");
            }
        } catch (Throwable ignored) {}

        /* 首帧按主题偏好刷系统栏；默认读取手机当前明暗，避免启动闪色。 */
        applySystemBar(isLightModeSaved());

        web = new WebView(this);
        /* 性能：去掉 WebView 自身的边缘光晕和滚动条，减少滚动时每帧绘制与边缘拉伸开销 */
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setVerticalScrollBarEnabled(false);
        web.setHorizontalScrollBarEnabled(false);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(true);
        /* 页面本身就是 file:///android_asset/index.html，所以 AllowFileAccess 必须开；
           但下面两个「file:// 页面能不能跨源读本地文件」的开关必须关——
           万一页面被替换/注入，也没法把 /data 下的私有文件读出来。
           （setAllowUniversalAccessFromFileURLs 默认是 true，是个已知的坑） */
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setAllowContentAccess(false);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setSupportZoom(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        /* 不跟随系统字体大小：固定 textZoom=100，让 rem 基准保持稳定。
           字号改由 App 内「设置 → 字体大小」控制（页面用 CSS 变量 --font-scale），
           这样系统「字体大小」滑块调大调小都不会影响本 App 的排版。 */
        settings.setTextZoom(100);
        web.setBackgroundColor(barColor(isLightModeSaved()));

        // 长按不选文字、不弹菜单（页面里只用到点按）
        web.setLongClickable(false);
        web.setHapticFeedbackEnabled(false);
        web.setOnLongClickListener(new android.view.View.OnLongClickListener() {
            @Override
            public boolean onLongClick(android.view.View v) {
                return true;
            }
        });

        /* 只允许留在本地页面里。任何 http(s)/其它 scheme 的跳转一律交给系统处理，
           避免 WebView 被导航到外部页面后仍然带着 JS 桥（AndroidBus）活着。 */
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                if (url != null && url.startsWith("file:///android_asset/")) {
                    return false;
                }
                try {
                    Intent it = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                    it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(it);
                } catch (Exception e) {
                    Log.w("CdBus", "无法处理跳转: " + url, e);
                }
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                /* 页面每次加载完都把已缓存的加密热更 bundle 重新注入一次，
                   保证 App 重启、页面重建后热更内容仍然在（不是一次性的）。 */
                if (hotUpdate != null) hotUpdate.injectLocal();
                notifySystemTheme();
                splashPageReady = true;
                maybeHideSplash();
                openPendingRideShortcut();
            }
        });

        updater = new Updater(this);
        bridge = new BusBridge(this, speech);
        bridge.setUpdater(updater);
        /* 加密热更新：Java 解密后把 JS 交回 WebView 执行。
           注入必须走 evaluateJavascript，且只能在主线程、页面加载完成后。 */
        final HotUpdate hot = new HotUpdate(this);
        hotUpdate = hot;
        hot.setInjector(new HotUpdate.Injector() {
            @Override public void inject(final String js) {
                web.post(new Runnable() {
                    @Override public void run() {
                        try { web.evaluateJavascript(js, null); }
                        catch (Throwable e) { android.util.Log.w("CdBus", "热更 JS 注入失败", e); }
                    }
                });
            }
        });
        bridge.setHotUpdate(hot);
        web.addJavascriptInterface(bridge, "AndroidBus");

        /* 原生启动覆盖层：盖在 WebView 上，避免 950KB 页面加载期间的白底空白。
           与系统启动画面/窗口背景同款 logo、同底色，onPageFinished 后淡出移除。 */
        FrameLayout root = new FrameLayout(this);
        root.addView(web, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        /* 覆盖层：整屏纯色 + 固定尺寸居中 logo（与系统启动图标同观感）。
           不依赖生成的 R 类（本构建脚本不产出 R.java），用资源名动态查找。 */
        FrameLayout splash = new FrameLayout(this);
        splash.setBackgroundColor(barColor(isLightModeSaved()));
        ImageView logo = new ImageView(this);
        /* 系统启动画面已改为只铺同色底、不画图标（见 values-v31/styles.xml），
           这里是唯一画 logo 的地方，尺寸按视觉舒适度取 180dp 居中。 */
        int splashRes = getResources().getIdentifier("splash_sys_icon", "drawable", getPackageName());
        if (splashRes != 0) logo.setImageResource(splashRes);
        logo.setScaleType(ImageView.ScaleType.FIT_CENTER);
        int logoDp = (int) (180 * getResources().getDisplayMetrics().density + 0.5f);
        splash.addView(logo, new FrameLayout.LayoutParams(logoDp, logoDp, android.view.Gravity.CENTER));
        splashView = splash;
        root.addView(splash, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        /* 启动动画：用户提供的 480×480 图标动画导出为透明圆角动画 WebP（约 2.25s，
           播放一次）。API 28+ 用 ImageDecoder 播放，旧系统沿用上面的静态图标。 */
        boolean splashAnimated = false;
        int animRes = getResources().getIdentifier("splash_anim", "drawable", getPackageName());
        if (Build.VERSION.SDK_INT >= 28 && animRes != 0) {
            try {
                Drawable anim = SplashAnim.load(this, animRes);
                if (anim != null) {
                    logo.setImageDrawable(anim);
                    splashAnim = anim;
                    splashAnimated = true;
                    if (anim instanceof android.graphics.drawable.Animatable) {
                        ((android.graphics.drawable.Animatable) anim).start();
                    }
                }
            } catch (Throwable ignored) {}
        }
        splashPageReady = false;
        splashAnimDone = !splashAnimated;   /* 没有动画（旧系统）时不用等动画播完 */
        setContentView(root);
        detailMap = new DetailMap(this, root);
        detailMap.setNightMode(!isLightModeSaved());
        /* Android 12+：系统启动画面退出时立即移除，避免系统默认缩放和覆盖层叠出重影。 */
        setupSplashHandoff();
        /* 让动画完整播一遍（≈2.3s）：页面加载很快时不至于刚出现动画就淡出。 */
        if (splashAnimated) {
            web.postDelayed(new Runnable() {
                @Override public void run() {
                    splashAnimDone = true;
                    maybeHideSplash();
                }
            }, 2300);
        }
        /* 兜底：3 秒后无论如何移除覆盖层，防止 onPageFinished 不回调卡住界面。 */
        web.postDelayed(new Runnable() {
            @Override public void run() { hideSplash(); }
        }, 3000);
        web.loadUrl("file:///android_asset/index.html");
        web.post(new Runnable() {
            @Override public void run() {
                try { setTheme(android.R.style.Theme_DeviceDefault_NoActionBar); } catch (Throwable ignored) {}
                /* setTheme 在 onCreate 之后不会改窗口背景，必须显式设成纯色，
                   否则 SplashTheme 的窗口背景会一直留在底下。 */
                try { getWindow().setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(barColor(isLightModeSaved()))); } catch (Throwable ignored) {}
                applySystemBar(isLightModeSaved());
            }
        });
        /* 启动时静默检查一次热更；拿到新版会自动下载、验签、注入。
           失败全吞掉，绝不影响正常启动。 */
        hot.autoApplyAsync();

        /* 首次启动：把「定位 + 通知」合并成一次权限请求。
           以前是申请定位后紧接着申请通知，Android 不允许连续弹两个权限框，
           第二个会被系统直接忽略 —— 表现就是「第一次打开只弹定位，
           第二次打开才弹通知」。一次申请全部，首次就能拿到通知权限。 */
        java.util.List<String> need = new java.util.ArrayList<String>();
        boolean needLoc = !Locator.hasPermission(this);
        if (needLoc) {
            need.add(Manifest.permission.ACCESS_FINE_LOCATION);
            need.add(Manifest.permission.ACCESS_COARSE_LOCATION);
        }
        boolean needNotify = android.os.Build.VERSION.SDK_INT >= 33 && !hasNotificationPermission();
        if (needNotify) need.add(Manifest.permission.POST_NOTIFICATIONS);

        if (!need.isEmpty()) {
            requestPermissions(need.toArray(new String[0]), 1001);
        } else {
            notifyPermission(true);
        }
        /* 已有通知权限（老用户升级 / 之前已授权）：也预热一次渠道，
           让系统通知设置里出现这两个渠道，用户能去开「锁屏显示」。 */
        if (hasNotificationPermission() && !notificationPrimed()) {
            setNotificationPrimed();
            if (bridge != null) bridge.primeNotificationChannels();
        }
    }

    /**
     * 补申请通知权限。
     *
     * <p>Android 13+ 的 POST_NOTIFICATIONS 如果被拒绝过两次，系统不会再弹窗，
     * 只能跳设置页手动开。这里先尝试直接申请（刚装的机器一般还能弹），
     * 拿不到就把 App 的通知设置页打开。</p>
     */
    void askNotificationPermission() {
        try {
            if (android.os.Build.VERSION.SDK_INT < 33) return;
            if (hasNotificationPermission()) {
                toastOnUi("通知权限已经有了");
                return;
            }
            if (shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)) {
                requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 1002);
            } else {
                Intent intent = new Intent(
                        android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                intent.putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, getPackageName());
                intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(intent);
                toastOnUi("请在系统设置里打开「允许通知」");
            }
        } catch (Throwable e) {
            android.util.Log.w("CdBusMain", "申请通知权限失败", e);
        }
    }

    /**
     * 直接打开「上车提醒通知」渠道的设置页。
     *
     * <p>小米/荣耀的「在锁定屏幕上显示通知」是 ROM 级的渠道开关，
     * Android API 没法替用户打开（不是运行时权限）。能做的是把用户
     * 一步带到这个渠道的设置页，而不是笼统的应用通知页——
     * 用户不用自己在长列表里翻「公交上车提醒（锁屏常驻）」这一条。</p>
     *
     * @param channelId 渠道 ID（上车提醒/下车提醒/到站提醒/心跳）
     */
    void openChannelSettings(String channelId) {
        try {
            Intent intent = new Intent(android.provider.Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS);
            intent.putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, getPackageName());
            intent.putExtra(android.provider.Settings.EXTRA_CHANNEL_ID, channelId);
            intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(intent);
            toastOnUi("请在本页打开「锁屏显示」，并允许声音/震动");
        } catch (Throwable e) {
            /* 个别 ROM 不认这个 action，退回应用通知设置页 */
            android.util.Log.w("CdBusMain", "打开渠道设置失败，退回应用通知页", e);
            try {
                Intent intent = new Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                intent.putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, getPackageName());
                intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(intent);
            } catch (Throwable ignored) {
            }
        }
    }

    /**
     * 打开本应用的「实时活动 / 灵动岛」开关页（Android 16 QPR1+）。
     * 系统没有这个独立页面时退回普通通知设置。
     */
    void openIslandSettings() {
        try {
            Intent intent = new Intent("android.settings.APP_NOTIFICATION_PROMOTION_SETTINGS");
            intent.putExtra("android.provider.extra.APP_PACKAGE", getPackageName());
            intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            if (intent.resolveActivity(getPackageManager()) != null) {
                startActivity(intent);
                toastOnUi("请打开本应用的「实时活动 / 灵动岛」开关");
                return;
            }
        } catch (Throwable e) {
            android.util.Log.w("CdBusMain", "打开实时活动设置失败，退回通知设置", e);
        }
        openChannelSettings(WatchService.channelId());
    }

    /**
     * 引导用户把本应用加入「电池优化白名单」。
     *
     * 国产 ROM（HyperOS/EMUI/ColorOS…）默认会在息屏后清理后台，
     * 前台服务也拦不住 —— 这是「锁屏就不播报」最常见的根因。
     * 用系统标准弹窗申请（用户点一次即可），不做静默申请。
     */
    void requestIgnoreBatteryOptimization() {
        try {
            if (android.os.Build.VERSION.SDK_INT < 23) return;
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null && pm.isIgnoringBatteryOptimizations(getPackageName())) {
                toastOnUi("已经在电池优化白名单里");
                return;
            }
            Intent intent = new Intent(android.provider.Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
            intent.setData(android.net.Uri.parse("package:" + getPackageName()));
            startActivity(intent);
        } catch (Exception e) {
            // 有些 ROM 不支持这个 Action，退回打开电池优化列表
            try {
                startActivity(new Intent(android.provider.Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS));
            } catch (Exception ignored) {
            }
        }
    }

    /** 只打开本应用设置，不尝试静默修改厂商私有后台策略。 */
    void openBackgroundAppSettings() {
        runOnUiThread(new Runnable() {
            @Override public void run() {
                try { startActivity(BackgroundSupport.appSettings(MainActivity.this)); }
                catch (Throwable e) { toastOnUi("请在系统应用设置中打开公交来了的电池与后台管理"); }
            }
        });
    }

    private void toastOnUi(final String text) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                android.widget.Toast.makeText(MainActivity.this, text, android.widget.Toast.LENGTH_SHORT).show();
            }
        });
    }

    private boolean hasNotificationPermission() {
        if (android.os.Build.VERSION.SDK_INT < 33) return true;
        return checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                == android.content.pm.PackageManager.PERMISSION_GRANTED;
    }

    /** 授权结果回传页面，让 JS 拿到权限后立刻重新定位。 */
    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        if (requestCode == 1002) return;   // 单独补申请的通知权限，不影响页面
        if (requestCode != 1001) return;
        /* 现在 1001 里可能有定位权限和通知权限混在一起。
           页面只关心定位：两个定位权限都拿到才通知页面去定位。
           通知权限由 WatchService/前台服务自己读，不靠这个回调。 */
        boolean locGranted = Locator.hasPermission(this);
        notifyPermission(locGranted);
        /* 首次拿到通知权限：预热两个常驻通知渠道（发一次 3 秒自停的通知），
           让用户在系统设置里能看到这两个渠道、去开「锁屏显示」。
           只做一次，用 SharedPreferences 记住，避免每次启动都弹通知。 */
        if (hasNotificationPermission() && !notificationPrimed()) {
            setNotificationPrimed();
            if (bridge != null) bridge.primeNotificationChannels();
        }
    }

    private void notifyPermission(boolean granted) {
        if (web == null) return;
        web.post(new Runnable() {
            @Override
            public void run() {
                web.evaluateJavascript(
                        "window.cdBusPermission && window.cdBusPermission(" + granted + ")", null);
            }
        });
    }

    /** 是否已预热过通知渠道（只做一次）。 */
    private boolean notificationPrimed() {
        try {
            return getSharedPreferences("cdbus_notify", MODE_PRIVATE)
                    .getBoolean("primed", false);
        } catch (Throwable e) { return false; }
    }

    private void setNotificationPrimed() {
        try {
            getSharedPreferences("cdbus_notify", MODE_PRIVATE)
                    .edit().putBoolean("primed", true).apply();
        } catch (Throwable ignored) {
        }
    }

    /**
     * 系统字体大小变化时不做任何事：App 字号由内部「设置 → 字体大小」控制。
     * 不重建 Activity、不重载页面；系统明暗变化仍同步给当前页面。
     */
    @Override
    public void onConfigurationChanged(android.content.res.Configuration cfg) {
        super.onConfigurationChanged(cfg);
        applySystemBar(isLightModeSaved());
        notifySystemTheme();
        applyMapNightMode();
        notifyViewportChanged();
    }

    /** 进入/退出小窗、分屏或自由窗口尺寸变化时让页面立即重排。 */
    @Override
    public void onMultiWindowModeChanged(boolean isInMultiWindowMode, android.content.res.Configuration newConfig) {
        super.onMultiWindowModeChanged(isInMultiWindowMode, newConfig);
        notifyViewportChanged();
    }

    private void notifyViewportChanged() {
        if (web == null) return;
        web.post(new Runnable() {
            @Override public void run() {
                if (web != null) {
                    web.evaluateJavascript(
                            "window.cdBusViewportChanged && window.cdBusViewportChanged()", null);
                }
            }
        });
    }

    /**
     * 注册预测性返回回调：Android 13+ 且 Manifest 开了
     * android:enableOnBackInvokedCallback="true" 后，系统边缘返回手势会先给
     * 这个回调一个「可返回」的信号并播放预览动画，松手才真正执行；
     * onBackPressed() 在这些设备上不再被调用。
     */
    private void registerBackCallback() {
        if (Build.VERSION.SDK_INT < 33) return;
        backCallback = new OnBackInvokedCallback() {
            @Override
            public void onBackInvoked() {
                runBackAction();
            }
        };
        getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                OnBackInvokedDispatcher.PRIORITY_DEFAULT, backCallback);
    }

    /** 返回键统一入口：页面自己维护视图栈，栈底时由页面决定退桌面。 */
    private void runBackAction() {
        // 返回键一律交给页面：页面自己维护视图栈，栈底时由页面决定退桌面（不杀进程）
        if (web != null) {
            web.evaluateJavascript("window.cdBusBackView && window.cdBusBackView()", null);
            return;
        }
        // WebView 还没准备好时的兜底：同样退到后台，不要结束进程
        moveTaskToBack(true);
    }

    @Override
    public void onBackPressed() {
        runBackAction();
    }

    /** 桌面长按快捷方式的 action → 乘车码 id。 */
    private static String rideShortcutOf(Intent intent) {
        if (intent == null) return null;
        String a = intent.getAction();
        if ("com.chengdu.bus.action.RIDE_ALIPAY".equals(a)) return "alipay";
        if ("com.chengdu.bus.action.RIDE_TFT".equals(a)) return "tft";
        if ("com.chengdu.bus.action.RIDE_CITYTONG".equals(a)) return "cst";
        return null;
    }

    /** App 已在运行时再点快捷方式（launchMode=singleTop）走这里。 */
    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        String which = rideShortcutOf(intent);
        if (which != null) {
            pendingRideShortcut = which;
            openPendingRideShortcut();
        }
    }

    /** 页面就绪后，把快捷方式指定的乘车码直接交给页面打开（不等 onPageFinished 之后再点）。 */
    private void openPendingRideShortcut() {
        if (pendingRideShortcut == null || web == null || !splashPageReady) return;
        final String which = pendingRideShortcut;
        pendingRideShortcut = null;
        web.post(new Runnable() {
            @Override public void run() {
                if (web == null) return;
                web.evaluateJavascript(
                        "window.cdBusOpenRideShortcut && window.cdBusOpenRideShortcut('" + which + "')", null);
            }
        });
    }

    /* ------------------------------ 原生地图统一入口（DetailMap） */
    void mapCall(String action, String payload) {
        String act = action == null ? "" : action;
        if ("backdrop".equals(act)) {
            setDetailMapBackdrop("1".equals(payload) || "true".equalsIgnoreCase(payload));
            return;
        }
        if (detailMap == null) return;
        switch (act) {
            case "rect": detailMap.setRect(payload == null ? "" : payload); break;
            case "data": detailMap.setData(payload == null ? "" : payload); break;
            case "hide": detailMap.hide(); break;
            case "zoom":
                try { detailMap.zoomBy(Integer.parseInt(payload == null ? "0" : payload.trim())); }
                catch (Throwable ignored) {}
                break;
            case "focusPoint": detailMap.focusPoint(payload == null ? "" : payload); break;
            case "focusVehicle": detailMap.focusVehicle(); break;
            case "preload": detailMap.preload(payload == null ? "" : payload); break;
            default: break;
        }
    }
    /* 以下旧方法保留（热更/测试/旧桥兼容），全部委托 mapCall */
    void setDetailMapRect(String json) { mapCall("rect", json); }
    void setNavMapData(String json) { mapCall("data", json); }
    void setDetailMapData(String json) { mapCall("data", json); }
    void hideDetailMap() { mapCall("hide", null); }
    void focusDetailMapVehicle() { mapCall("focusVehicle", null); }
    void focusDetailMapPoint(String json) { mapCall("focusPoint", json); }
    void zoomDetailMap(int delta) { mapCall("zoom", String.valueOf(delta)); }
    void preloadDetailMap(String json) { mapCall("preload", json); }
    /** 大地图用高德原生矢量底图铺在 WebView 下面时，WebView 必须透明才能露出地图。 */
    void setDetailMapBackdrop(final boolean on) {
        detailMapBackdropOn = on;
        runOnUiThread(new Runnable() {
            @Override public void run() {
                if (web != null) {
                    web.setBackgroundColor(on ? Color.TRANSPARENT : barColor(isLightModeSaved()));
                }
            }
        });
    }
    /** 所有原生地图事件回传网页的统一出口（主线程投递，避免各处重复 web.post） */
    private void postMapEvent(final String script) {
        if (web == null || script == null) return;
        web.post(new Runnable() {
            @Override public void run() {
                if (web == null) return;
                try { web.evaluateJavascript(script, null); } catch (Throwable ignored) {}
            }
        });
    }
    void notifyDetailMapLoaded() {
        postMapEvent("window.cdBusDetailMapLoaded && window.cdBusDetailMapLoaded()");
    }
    void notifyDetailMapTapped() {
        postMapEvent("window.cdBusDetailMapTapped && window.cdBusDetailMapTapped()");
    }
    /** 小地图 3D 渲染快照（JPEG Base64）回传网页显示，随页面滚动不抖动。 */
    void pushMiniMapSnapshot(final String b64) {
        if (web == null || b64 == null || b64.isEmpty()) return;
        web.post(new Runnable() {
            @Override public void run() {
                if (web == null) return;
                try {
                    web.evaluateJavascript(
                            "window.cdBusMiniMapSnapshot && window.cdBusMiniMapSnapshot('data:image/jpeg;base64," + b64 + "')",
                            null);
                } catch (Throwable ignored) {}
            }
        });
    }
    /** 兼容旧接口：把竖向拖动转给详情页内部滚动容器。 */
    void scrollDetailBy(final int dy) {
        if (web == null || dy == 0) return;
        web.post(new Runnable() {
            @Override public void run() {
                if (web == null) return;
                try {
                    web.evaluateJavascript(
                            "window.cdBusDetailScrollBy && window.cdBusDetailScrollBy(" + dy + ")", null);
                } catch (Throwable ignored) {}
            }
        });
    }
    void notifyDetailMapBusSelected(final String busId) {
        if (busId == null) return;
        postMapEvent("window.cdBusDetailMapBusSelected && window.cdBusDetailMapBusSelected(" + JSONObject.quote(busId) + ")");
    }
    void notifyDetailMapFailed() {
        postMapEvent("window.cdBusDetailMapFailed && window.cdBusDetailMapFailed()");
    }
    void notifyDetailMapDragging(final boolean dragging) {
        postMapEvent("window.cdBusDetailMapDragging && window.cdBusDetailMapDragging(" + (dragging ? "true" : "false") + ")");
    }
    /** 关闭输入法并把焦点还给页面（规划结果页/地图选点打开时调用，避免 WebView 高度停在键盘高度）。 */
    void hideKeyboard() {
        runOnUiThread(new Runnable() {
            @Override public void run() {
                try {
                    View focus = getCurrentFocus();
                    if (focus != null) {
                        InputMethodManager imm = (InputMethodManager) getSystemService(INPUT_METHOD_SERVICE);
                        if (imm != null) imm.hideSoftInputFromWindow(focus.getWindowToken(), 0);
                        focus.clearFocus();
                    }
                } catch (Throwable e) { Log.w("MainActivity", "hideKeyboard", e); }
            }
        });
    }

    /** 地图选点：镜头中心坐标回传网页（拖动/缩放结束后）。 */
    void notifyDetailMapCenter(double lat, double lng) {
        if (Double.isNaN(lat) || Double.isNaN(lng) || Double.isInfinite(lat) || Double.isInfinite(lng)) return;
        postMapEvent("window.cdBusDetailMapCenter && window.cdBusDetailMapCenter("
                + Double.toString(lat) + "," + Double.toString(lng) + ")");
    }

    @Override
    public void onLowMemory() {
        super.onLowMemory();
        if (detailMap != null) detailMap.onLowMemory();
    }

    @Override
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        if (detailMap != null) detailMap.onTrimMemory(level);
    }

    private int resumeProbeSeq = 0;
    private boolean resumeProbeOk = false;

    @Override
    protected void onResume() {
        super.onResume();
        VISIBLE = true;
        if (detailMap != null) detailMap.onResume();
        if (web != null) {
            try { web.onResume(); web.invalidate(); } catch (Throwable ignored) {}
        }
        applySystemBar(isLightModeSaved());
        notifySystemTheme();
        applyMapNightMode();
        // 从后台回到前台：让页面立刻刷新一次当前页面（不管停在哪一页）
        notifyResume();
        probeWebAlive();
    }

    /** WebView 渲染进程在后台被系统回收时页面会整块透明只剩原生地图；
        这里探活：回到前台 2.5 秒还没响应就重建 Activity 恢复界面。 */
    private void probeWebAlive() {
        final WebView w = web;
        if (w == null) return;
        final int seq = ++resumeProbeSeq;
        resumeProbeOk = false;
        w.evaluateJavascript("(function(){ return document.visibilityState + ':' + (window.cdBusResume ? 1 : 0); })()",
                new android.webkit.ValueCallback<String>() {
                    @Override public void onReceiveValue(String value) { resumeProbeOk = true; }
                });
        w.postDelayed(new Runnable() {
            @Override public void run() {
                if (seq != resumeProbeSeq || resumeProbeOk || !VISIBLE || web != w) return;
                Log.w("CdBus", "WebView 无响应，重建界面");
                recreate();
            }
        }, 2500);
    }

    /**
     * 通知页面「回到前台了」。页面收到后按当前所在视图各刷一次：
     * 首页刷附近站点、线路页刷车辆位置+到站卡、详情页刷车辆矩阵……
     * 放在 web.post 里，避免 onResume 时 WebView 还没准备好。
     */
    private void notifyResume() {
        if (web == null) return;
        web.post(new Runnable() {
            @Override
            public void run() {
                web.evaluateJavascript(
                        "window.cdBusResume && window.cdBusResume()", null);
            }
        });
    }

    @Override
    protected void onPause() {
        VISIBLE = false;
        resumeProbeSeq++;
        if (detailMap != null) detailMap.onPause();
        if (web != null) {
            try { web.onPause(); } catch (Throwable ignored) {}
        }
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (detailMap != null) {
            try { detailMap.onDestroy(); } catch (Throwable ignored) {}
            detailMap = null;
        }
        if (updater != null) {
            try { updater.shutdown(); } catch (Throwable ignored) {}
        }
        if (speech != null) speech.shutdown();
        if (web != null) {
            web.removeJavascriptInterface("AndroidBus");
            web.destroy();
        }
        super.onDestroy();
    }

    /* ------------------------------------------------------------ 自适应状态栏

       页面支持深色/浅色两套界面，系统状态栏和导航栏必须跟着变：
         - 浅色界面：状态栏刷成页面底色 #F4F6F9，图标转成深色（否则白字贴白底看不见）；
         - 深色界面：状态栏 #0B1220，图标转成浅色。
       Android 11（API 30）起用 WindowInsetsController 的 appearance 位，
       更老的版本退回 setSystemUiVisibility 的 LIGHT_STATUS_BAR / LIGHT_NAVIGATION_BAR。
       上一次的选择存在 SharedPreferences，启动时先按它刷一遍，避免闪一下深色。 */

    private static final String PREFS = "cdbus";

    private static final String PREF_THEME = "theme";

    public String getSystemUiMode() {
        int night = getResources().getConfiguration().uiMode
                & android.content.res.Configuration.UI_MODE_NIGHT_MASK;
        return night == android.content.res.Configuration.UI_MODE_NIGHT_YES ? "dark" : "light";
    }

    private boolean isLightModeSaved() {
        String preference = "system";
        try { preference = getSharedPreferences(PREFS, MODE_PRIVATE).getString(PREF_THEME, "system"); }
        catch (Exception ignored) {}
        return "light".equals(preference) || (!"dark".equals(preference) && !"dark".equals(getSystemUiMode()));
    }

    private void notifySystemTheme() {
        if (web == null) return;
        web.post(new Runnable() {
            @Override public void run() {
                if (web == null) return;
                String mode = getSystemUiMode();
                web.evaluateJavascript("window.cdBusSystemThemeChanged && window.cdBusSystemThemeChanged('" + mode + "')", null);
            }
        });
    }

    /** 系统启动画面退出时立即移除（系统层只有同色底，logo 由覆盖层负责）。 */
    private void setupSplashHandoff() {
        if (Build.VERSION.SDK_INT < 31) return;
        try {
            SplashHandoff.install(this);
        } catch (Throwable ignored) {}
    }

    /** 隔离在静态嵌套类里，避免旧系统加载 MainActivity 时解析 API 31 的类。 */
    private static final class SplashHandoff {
        static void install(final Activity activity) {
            try {
                android.window.SplashScreen ss = activity.getSplashScreen();
                ss.setOnExitAnimationListener(new android.window.SplashScreen.OnExitAnimationListener() {
                    @Override
                    public void onSplashScreenExit(android.window.SplashScreenView view) {
                        /* 系统这层只有同色底、没有图标，直接立即移除即可。
                           不播放系统默认的缩放/淡出，避免和覆盖层叠出重影。 */
                        try { view.remove(); } catch (Throwable ignored) {}
                    }
                });
            } catch (Throwable ignored) {}
        }
    }

    /** 页面加载完 & 启动动画播完后才淡出覆盖层。 */
    private void maybeHideSplash() {
        if (splashPageReady && splashAnimDone) hideSplash();
    }

    /** API 28+ 的动画 WebP 加载器，隔离在嵌套类里避免旧系统解析新 API。 */
    private static final class SplashAnim {
        static Drawable load(Context context, int resId) {
            try {
                android.graphics.ImageDecoder.Source src =
                        android.graphics.ImageDecoder.createSource(context.getResources(), resId);
                Drawable d = android.graphics.ImageDecoder.decodeDrawable(src);
                if (d instanceof android.graphics.drawable.AnimatedImageDrawable) {
                    /* 播放一次（0 表示不重复），播完停在最后一帧 */
                    ((android.graphics.drawable.AnimatedImageDrawable) d).setRepeatCount(0);
                }
                return d;
            } catch (Throwable e) {
                return null;
            }
        }
    }

    /** 淡出并移除原生启动覆盖层（只执行一次）。 */
    private void hideSplash() {
        final View v = splashView;
        if (v == null) return;
        splashView = null;
        /* 停止启动动画，避免淡出后仍在后台解码/绘制。 */
        try {
            if (splashAnim instanceof android.graphics.drawable.Animatable) {
                ((android.graphics.drawable.Animatable) splashAnim).stop();
            }
        } catch (Throwable ignored) {}
        splashAnim = null;
        v.post(new Runnable() {
            @Override public void run() {
                AlphaAnimation fade = new AlphaAnimation(1f, 0f);
                fade.setDuration(320);
                fade.setFillAfter(true);
                fade.setAnimationListener(new android.view.animation.Animation.AnimationListener() {
                    @Override public void onAnimationStart(android.view.animation.Animation a) {}
                    @Override public void onAnimationRepeat(android.view.animation.Animation a) {}
                    @Override public void onAnimationEnd(android.view.animation.Animation a) {
                        if (v.getParent() instanceof ViewGroup) ((ViewGroup) v.getParent()).removeView(v);
                    }
                });
                v.startAnimation(fade);
            }
        });
    }

    private static int barColor(boolean light) {
        return Color.parseColor(light ? "#EEF5FC" : "#0D1520");
    }

    /** 把状态栏/导航栏刷成当前界面模式。必须在 UI 线程。 */
    public void applySystemBar(final boolean light) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    int bg = barColor(light);
                    android.view.Window w = getWindow();
                    w.setStatusBarColor(bg);
                    w.setNavigationBarColor(bg);
                    if (web != null) web.setBackgroundColor(
                            detailMapBackdropOn ? Color.TRANSPARENT : bg);

                    if (Build.VERSION.SDK_INT >= 30) {
                        WindowInsetsController c = w.getInsetsController();
                        if (c != null) {
                            int mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                                    | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                            c.setSystemBarsAppearance(light ? mask : 0, mask);
                        }
                    } else {
                        View decor = w.getDecorView();
                        int flags = decor.getSystemUiVisibility();
                        if (light) flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                        else flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                        if (Build.VERSION.SDK_INT >= 26) {
                            if (light) flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                            else flags &= ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                        }
                        decor.setSystemUiVisibility(flags);
                    }
                } catch (Throwable t) {
                    Log.w("CdBus", "设置系统栏失败", t);
                }
            }
        });
    }

    /** 保存主题偏好；system 每次按当前手机外观解析，旧 light 布尔值不再锁住主题。 */
    public void setUiMode(String mode) {
        String preference = "light".equals(mode) || "dark".equals(mode) ? mode : "system";
        try {
            getSharedPreferences(PREFS, MODE_PRIVATE).edit().putString(PREF_THEME, preference).apply();
        } catch (Exception e) {
            Log.w("CdBus", "保存明暗模式失败", e);
        }
        applySystemBar(isLightModeSaved());
        applyMapNightMode();
    }

    /** 原生地图跟随当前深浅色（高德夜间地图 / 普通地图）。 */
    private void applyMapNightMode() {
        if (detailMap != null) {
            try { detailMap.setNightMode(!isLightModeSaved()); } catch (Throwable ignored) {}
        }
    }
}
