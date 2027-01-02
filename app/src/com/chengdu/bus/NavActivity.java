package com.chengdu.bus;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import com.amap.api.maps.AMap;
import com.amap.api.maps.CameraUpdate;
import com.amap.api.maps.CameraUpdateFactory;
import com.amap.api.maps.MapView;
import com.amap.api.maps.MapsInitializer;
import com.amap.api.maps.UiSettings;
import com.amap.api.maps.model.BitmapDescriptorFactory;
import com.amap.api.maps.model.CameraPosition;
import com.amap.api.maps.model.LatLng;
import com.amap.api.maps.model.LatLngBounds;
import com.amap.api.maps.model.Marker;
import com.amap.api.maps.model.MarkerOptions;
import com.amap.api.maps.model.PolylineOptions;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * 独立原生全屏步行导航页（高德 3D 矢量地图）。
 *
 * <p>点击 App 内「导航」按钮直接启动这个 Activity，完全脱离 WebView，
 * 不再出现透明 WebView 透出底层线路详情页的问题。路线由高德步行规划给出，
 * 地图用 MapView 绘制蓝色带箭头路线、起终点与当前朝向，顶部/底部是导航 HUD。</p>
 */
public final class NavActivity extends Activity {
    private static final String TAG = "CdBusNav";

    private MapView mapView;
    private AMap map;
    private TextView destNameText;
    private TextView guideMainText;
    private TextView guideSubText;
    private TextView bottomTimeText;
    private TextView bottomMetaText;
    private TextView startBtn;
    private LinearLayout guideBar;
    private TextView guideBigArrow;
    private View topCard, bottomCard;
    private TextView backView;
    private LinearLayout navBottom;
    private TextView navBottomDist, navBottomEta;
    /** 快捷列图标：与大地图 .dmap-quick-btn SVG 同款（0=定位 1=放大 2=缩小） */
    private android.graphics.Bitmap quickIcon(int which) {
        int size = dp(20);
        android.graphics.Bitmap b = android.graphics.Bitmap.createBitmap(
                size * 2, size * 2, android.graphics.Bitmap.Config.ARGB_8888);
        b.setDensity(android.graphics.Bitmap.DENSITY_NONE);
        android.graphics.Canvas c = new android.graphics.Canvas(b);
        c.scale(2f, 2f);
        android.graphics.Paint p = new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
        p.setStyle(android.graphics.Paint.Style.STROKE);
        p.setStrokeWidth(dp(1.4f));
        p.setStrokeCap(android.graphics.Paint.Cap.ROUND);
        p.setColor(0xFF122E4B);
        float cx = size / 2f, r = size / 2f - dp(2);
        if (which == 0) {
            /* 回到我的位置：对齐 dmapQuickMe SVG——外环 + 内环（空心）
               + 中心实心点 + 四向刻度线 */
            c.drawCircle(cx, cx, r, p);                    /* 外环 */
            c.drawCircle(cx, cx, r * 0.5f, p);             /* 内环（空心） */
            p.setStyle(android.graphics.Paint.Style.FILL);
            c.drawCircle(cx, cx, dp(2f), p);               /* 中心点 */
            p.setStyle(android.graphics.Paint.Style.STROKE);
            c.drawLine(cx, cx - r, cx, cx - r + dp(3.5f), p);
            c.drawLine(cx, cx + r, cx, cx + r - dp(3.5f), p);
            c.drawLine(cx - r, cx, cx - r + dp(3.5f), cx, p);
            c.drawLine(cx + r, cx, cx + r - dp(3.5f), cx, p);
        } else {
            /* ＋ / −：dmap-quick-zoom 同款细线（28px 粗） */
            float len = dp(5.5f);
            c.drawLine(cx - len, cx, cx + len, cx, p);
            if (which == 1) c.drawLine(cx, cx - len, cx, cx + len, p);
        }
        return b;
    }

    private com.amap.api.maps.model.Polyline walkedPoly, remainPoly;
    private long lastCamMoveAt = 0L;
    private double lastSplitDist = -1;   /* 投影位置：段索引+段内比例 */
    private LinearLayout quickColTag;
    private View[] quickBtnsTag;
    private TextView speakBtn;
    private long guideStartAt = 0L;
    private double walkedMeters = 0.0;
    private double lastLocLat = 0, lastLocLng = 0;
    private int lastSpokenStep = -1;
    private int offRouteCount = 0;
    private boolean cameraTransitionRunning = false;
    private boolean arrivedAnnounced = false;
    private long lastRerouteAt = 0L;
    private Speech speech;
    private boolean voiceEnabled = true;
    private boolean guiding = false;
    private int navSeq = 0;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final ExecutorService pool = Executors.newSingleThreadExecutor();

    private double destLat, destLng;
    private String destLabel = "目的地";
    private JSONObject route;
    private List<LatLng> path = new ArrayList<>();
    private double myLat, myLng;
    private boolean hasMyLoc = false;
    private SensorManager sensorManager;
    private Sensor orientSensor;
    private Sensor accelSensor, magSensor;
    private float[] accelValues = new float[3], magValues = new float[3];
    private boolean accelReady = false, magReady = false;
    private float headingDeg = 0f;
    private float lastMeHeading = 0f;
    private boolean headingInit = false;
    private long lastMeRefreshAt = 0L;
    private Marker meMarker;

    private boolean isNightMode() {
        try {
            String pref = getSharedPreferences("cdbus", MODE_PRIVATE).getString("theme", "system");
            if ("dark".equals(pref)) return true;
            if ("light".equals(pref)) return false;
        } catch (Throwable ignored) {}
        try {
            int mode = getResources().getConfiguration().uiMode & android.content.res.Configuration.UI_MODE_NIGHT_MASK;
            return mode == android.content.res.Configuration.UI_MODE_NIGHT_YES;
        } catch (Throwable ignored) { return false; }
    }

    private void applyMapNightMode() {
        try {
            if (map != null) map.setMapType(isNightMode() ? AMap.MAP_TYPE_NIGHT : AMap.MAP_TYPE_NORMAL);
        } catch (Throwable ignored) {}
    }

    @Override
    public void onConfigurationChanged(android.content.res.Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        applyMapNightMode();
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        try {
            MapsInitializer.setProtocol(MapsInitializer.HTTPS);
            MapsInitializer.updatePrivacyShow(this, true, true);
            MapsInitializer.updatePrivacyAgree(this, true);
            MapsInitializer.initialize(this);
        } catch (Throwable ignored) {}
        Intent it = getIntent();
        destLabel = safe(it.getStringExtra("destName"));
        if (destLabel.isEmpty()) destLabel = "目的地";
        destLat = it.getDoubleExtra("destLat", 0);
        destLng = it.getDoubleExtra("destLng", 0);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(0xFFFCF9F0);
        setContentView(root);
        /* 沉浸式状态栏：声明内容延伸到状态栏后面 + 透明状态栏 + 深色图标。
           只 setStatusBarColor(TRANSPARENT) 不加 LAYOUT flags 是无效的
           （状态栏还是主题默认黑底）。顶部卡片 padding 已用 statusBarH() 预留。 */
        try {
            android.view.View decor = getWindow().getDecorView();
            if (Build.VERSION.SDK_INT >= 30) {
                getWindow().setDecorFitsSystemWindows(false);
                android.view.WindowInsetsController c = decor.getWindowInsetsController();
                if (c != null) {
                    c.setSystemBarsAppearance(
                            android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS,
                            android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS);
                }
            } else {
                getWindow().setFlags(
                        android.view.WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
                        android.view.WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS);
                int flags = decor.getSystemUiVisibility();
                flags |= android.view.View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                        | android.view.View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        | android.view.View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                decor.setSystemUiVisibility(flags);
            }
            if (Build.VERSION.SDK_INT >= 21) {
                getWindow().setStatusBarColor(android.graphics.Color.TRANSPARENT);
            }
        } catch (Throwable ignored) {}

        mapView = new MapView(this);
        mapView.onCreate(savedInstanceState);
        root.addView(mapView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        map = mapView.getMap();
        if (map != null) {
            UiSettings uis = map.getUiSettings();
            if (uis != null) {
                uis.setZoomControlsEnabled(false);
                /* 关掉高德左上角固定指南针，只保留右上角随手机方向旋转的指南针 */
                uis.setCompassEnabled(false);
                uis.setMyLocationButtonEnabled(false);
                uis.setScaleControlsEnabled(true);
                /* 解锁双指旋转 + 倾斜：旋转后指南针可一键回正北 */
                uis.setRotateGesturesEnabled(true);
                uis.setTiltGesturesEnabled(true);
            }
            map.setMapType(isNightMode() ? AMap.MAP_TYPE_NIGHT : AMap.MAP_TYPE_NORMAL);
        }

        /* 顶部：返回 + 目的地卡 + 转向提示条 */
        LinearLayout top = new LinearLayout(this);
        top.setOrientation(LinearLayout.VERTICAL);
        top.setPadding(dp(14), dp(14) + statusBarH(), dp(14), 0);
        FrameLayout.LayoutParams topLp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        topLp.gravity = Gravity.TOP;
        root.addView(top, topLp);

        backView = new TextView(this);
        TextView back = backView;
        back.setText("← 返回");
        back.setTextSize(16);
        back.setTypeface(null, android.graphics.Typeface.BOLD);
        back.setTextColor(0xFF122E4B);
        back.setBackground(glassBg());
        back.setElevation(dp(4));
        back.setPadding(dp(16), dp(11), dp(16), dp(11));
        LinearLayout.LayoutParams backLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        backLp.bottomMargin = dp(10);
        back.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { finish(); }
        });
        top.addView(back, backLp);


        TextView destCard = new TextView(this);
        destCard.setText("目的地  " + destLabel);
        destCard.setTextSize(16);
        destCard.setTypeface(null, android.graphics.Typeface.BOLD);
        destCard.setTextColor(0xFF122E4B);
        destCard.setBackground(glassBg());
        destCard.setElevation(dp(4));
        destCard.setPadding(dp(16), dp(13), dp(16), dp(13));
        LinearLayout.LayoutParams destLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        destLp.bottomMargin = dp(10);
        top.addView(destCard, destLp);

        guideBar = new LinearLayout(this);
        guideBar.setOrientation(LinearLayout.HORIZONTAL);
        guideBar.setGravity(Gravity.CENTER_VERTICAL);
        /* 深色液态玻璃（对齐主 UI --glass-dark）：155° 三段深蓝灰渐变 + 斜光 + 描边 */
        android.graphics.drawable.GradientDrawable gbg = new android.graphics.drawable.GradientDrawable(
                android.graphics.drawable.GradientDrawable.Orientation.TL_BR,
                new int[]{0xD12B4057, 0xC2162435, 0xD1203348});   /* rgba(43,64,87,.82)→rgba(22,36,53,.76)→rgba(32,51,72,.86) */
        gbg.setCornerRadius(dp(16));
        gbg.setStroke(dp(1), 0x3890BDDD);   /* rgba(144,187,221,.22) 玻璃描边 */
        guideBar.setBackground(gbg);
        guideBar.setElevation(dp(5));
        guideBar.setPadding(dp(16), dp(12), dp(16), dp(12));
        guideBar.setVisibility(View.GONE);
        guideBigArrow = new TextView(this);
        guideBigArrow.setText("↑");
        guideBigArrow.setTextSize(40);
        guideBigArrow.setTypeface(null, android.graphics.Typeface.BOLD);
        guideBigArrow.setTextColor(Color.WHITE);
        guideBigArrow.setGravity(Gravity.CENTER);
        guideBar.addView(guideBigArrow, new LinearLayout.LayoutParams(dp(64), dp(64)));
        LinearLayout gbox = new LinearLayout(this);
        gbox.setOrientation(LinearLayout.VERTICAL);
        guideMainText = new TextView(this);
        guideMainText.setTextSize(26);
        guideMainText.setTypeface(null, android.graphics.Typeface.BOLD);
        guideMainText.setTextColor(Color.WHITE);
        guideSubText = new TextView(this);
        guideSubText.setTextSize(13);
        guideSubText.setTextColor(0xCCFFFFFF);
        gbox.addView(guideMainText);
        gbox.addView(guideSubText);
        guideBar.addView(gbox, new LinearLayout.LayoutParams(0,
                LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        LinearLayout.LayoutParams gblp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        gblp.setMargins(dp(2), 0, dp(2), 0);
        top.addView(guideBar, gblp);

        /* 左下角：播报开关 */
        speakBtn = new TextView(this);
        speakBtn.setText("🔊\n播报");
        speakBtn.setTextSize(13);
        speakBtn.setGravity(Gravity.CENTER);
        speakBtn.setTextColor(0xFF122E4B);
        speakBtn.setBackground(glassBg());
        speakBtn.setElevation(dp(4));
        speakBtn.setPadding(dp(14), dp(11), dp(14), dp(11));
        speakBtn.setVisibility(View.GONE);
        FrameLayout.LayoutParams speakLp = new FrameLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        speakLp.gravity = Gravity.BOTTOM | Gravity.LEFT;
        speakLp.leftMargin = dp(24);
        speakLp.bottomMargin = dp(120) + navBarH();
        speakBtn.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) {
                voiceEnabled = !voiceEnabled;
                speakBtn.setText(voiceEnabled ? "🔊\n播报" : "🔇\n静音");
                if (!voiceEnabled && speech != null) speech.shutdown();
            }
        });
        root.addView(speakBtn, speakLp);

        /* 底部：规划态卡片 / 导航态高德式圆角信息条 */
        LinearLayout bottom = new LinearLayout(this);
        bottom.setOrientation(LinearLayout.HORIZONTAL);
        bottom.setGravity(Gravity.CENTER_VERTICAL);
        bottom.setBackground(glassBg());
        bottom.setElevation(dp(6));
        bottom.setPadding(dp(18), dp(14), dp(18), dp(16) + navBarH());
        FrameLayout.LayoutParams botLp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        botLp.gravity = Gravity.BOTTOM;
        botLp.setMargins(dp(12), 0, dp(12), dp(10));
        root.addView(bottom, botLp);

        LinearLayout info = new LinearLayout(this);
        info.setOrientation(LinearLayout.VERTICAL);
        bottomTimeText = new TextView(this);
        bottomTimeText.setTextSize(22);
        bottomTimeText.setTypeface(null, android.graphics.Typeface.BOLD);
        bottomTimeText.setTextColor(0xFF1677FF);
        bottomMetaText = new TextView(this);
        bottomMetaText.setTextSize(13);
        bottomMetaText.setTextColor(0xFF607B99);
        info.addView(bottomTimeText);
        info.addView(bottomMetaText);
        bottom.addView(info, new LinearLayout.LayoutParams(0,
                LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

        startBtn = new TextView(this);
        startBtn.setText("开始导航");
        startBtn.setTextSize(16);
        startBtn.setTypeface(null, android.graphics.Typeface.BOLD);
        startBtn.setTextColor(Color.WHITE);
        /* 玻璃系强调按钮：主 UI 强调蓝渐变 + 16dp 圆角 */
        android.graphics.drawable.GradientDrawable sbg = new android.graphics.drawable.GradientDrawable(
                android.graphics.drawable.GradientDrawable.Orientation.TL_BR,
                new int[]{0xFF3D93FF, 0xFF1677FF});
        sbg.setCornerRadius(dp(16));
        startBtn.setBackground(sbg);
        startBtn.setElevation(dp(5));
        startBtn.setPadding(dp(22), dp(13), dp(22), dp(13));
        startBtn.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) {
                if (guiding) stopGuide(); else startGuide();
            }
        });
        bottom.addView(startBtn);

        /* 导航态底部：✕ 结束 + 剩余距离/时间/预计到达 + 路线切换图标 */
        navBottom = new LinearLayout(this);
        navBottom.setOrientation(LinearLayout.HORIZONTAL);
        navBottom.setGravity(Gravity.CENTER_VERTICAL);
        navBottom.setBackground(glassBg());
        navBottom.setElevation(dp(6));
        navBottom.setPadding(dp(18), dp(14), dp(18), dp(16) + navBarH());
        navBottom.setVisibility(View.GONE);
        FrameLayout.LayoutParams navBotLp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        navBotLp.gravity = Gravity.BOTTOM;
        navBotLp.setMargins(dp(12), 0, dp(12), dp(10));
        root.addView(navBottom, navBotLp);
        TextView closeBtn = new TextView(this);
        closeBtn.setText("✕"); closeBtn.setTextSize(26); closeBtn.setTextColor(0xFF122E4B);
        closeBtn.setPadding(dp(8), 0, dp(16), 0);
        closeBtn.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { stopGuide(); }
        });
        navBottom.addView(closeBtn);
        LinearLayout navInfo = new LinearLayout(this);
        navInfo.setOrientation(LinearLayout.VERTICAL);
        navInfo.setGravity(Gravity.CENTER);
        navBottomDist = new TextView(this);
        navBottomDist.setTextSize(20);
        navBottomDist.setTypeface(null, android.graphics.Typeface.BOLD);
        navBottomDist.setTextColor(0xFF122E4B);
        navBottomEta = new TextView(this);
        navBottomEta.setTextSize(13);
        navBottomEta.setTextColor(0xFF5A7391);
        navInfo.addView(navBottomDist);
        navInfo.addView(navBottomEta);
        navBottom.addView(navInfo, new LinearLayout.LayoutParams(0,
                LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        TextView reroute = new TextView(this);
        reroute.setText("⇄"); reroute.setTextSize(24); reroute.setTextColor(0xFF122E4B);
        reroute.setPadding(dp(16), 0, dp(8), 0);
        reroute.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { load(); }
        });
        navBottom.addView(reroute);
        /* 右侧快捷列：◎ 回到我的位置 / ＋ 放大 / − 缩小（玻璃胶囊） */
        LinearLayout quickCol = new LinearLayout(this);
        quickCol.setOrientation(LinearLayout.VERTICAL);
        quickCol.setGravity(Gravity.CENTER_HORIZONTAL);
        FrameLayout.LayoutParams quickLp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        /* 锚定右下角（贴近底部卡片上方），不再垂直居中 */
        quickLp.gravity = Gravity.RIGHT | Gravity.BOTTOM;
        quickLp.rightMargin = dp(12);
        quickLp.bottomMargin = dp(76) + navBarH();
        root.addView(quickCol, quickLp);
        View[] quickBtns = new View[3];
        /* 图标与大地图 .dmap-quick-btn 同款：定位=十字准星双环、＋/− 细线 */
        android.graphics.Bitmap[] quickIcons = { quickIcon(0), quickIcon(1), quickIcon(2) };
        for (int i = 0; i < 3; i++) {
            android.widget.ImageView b = new android.widget.ImageView(this);
            b.setImageBitmap(quickIcons[i]);
            b.setScaleType(android.widget.ImageView.ScaleType.CENTER);
            b.setBackground(glassBg());
            b.setElevation(dp(4));
            LinearLayout.LayoutParams blp = new LinearLayout.LayoutParams(dp(40), dp(40));
            if (i > 0) blp.topMargin = dp(8);
            quickCol.addView(b, blp);
            quickBtns[i] = b;
            final int which = i;
            b.setOnClickListener(new View.OnClickListener() {
                @Override public void onClick(View v) {
                    if (map == null) return;
                    try {
                        if (which == 0) {
                            /* 回到我的位置：蓝点居屏幕下方 1/4，保持路线朝上 */
                            if (hasMyLoc) map.animateCamera(navFollowCamera(myLat, myLng), 400, null);
                        } else if (which == 1) {
                            map.animateCamera(CameraUpdateFactory.zoomIn(), 250, null);
                        } else {
                            map.animateCamera(CameraUpdateFactory.zoomOut(), 250, null);
                        }
                    } catch (Throwable ignored) {}
                }
            });
        }
        quickCol.setVisibility(View.GONE);
        quickColTag = quickCol;
        quickBtnsTag = quickBtns;

        /* 清掉从前那套 WebView 导航页状态，避免返回后残留高德底图/透明背景 */
        try {
            android.content.SharedPreferences sp = getSharedPreferences("cdbus.nav.cleanup", MODE_PRIVATE);
            sp.edit().putBoolean("requested", true).apply();
        } catch (Throwable ignored) {}
        if (map != null) {
            map.setOnCameraChangeListener(new AMap.OnCameraChangeListener() {
                @Override public void onCameraChange(CameraPosition position) {}
                @Override public void onCameraChangeFinish(CameraPosition position) {
                    if (!guiding || position == null || cameraTransitionRunning) return;
                    float ahead = routeAheadBearing();
                    float bDiff = ahead >= 0 ? Math.abs(((position.bearing - ahead) % 360f + 540f) % 360f - 180f) : 0f;
                    if (Math.abs(position.zoom - NAV_ZOOM) > 0.8f || bDiff > 8f) {
                        /* 用户捏合/旋转后 1.2 秒自动弹回跟随缩放和路线朝向（高德同款） */
                        ui.removeCallbacks(zoomSnapBack);
                        ui.postDelayed(zoomSnapBack, 1200);
                    }
                }
            });
        }
        destNameText = destCard;
        topCard = destCard;
        bottomCard = bottom;
        hudMode = 1;
        resetHudView(quickColTag, View.VISIBLE);
        speech = new Speech(this);
        startOrientationSensor();
        startContinuousLocation();
        load();
    }

    private void load() {
        final int seq = ++navSeq;
        pool.execute(new Runnable() {
            @Override public void run() {
                double fromLat = 0, fromLng = 0;
                try {
                    Locator.Fix fix = Locator.current(NavActivity.this, 5000);
                    if (fix != null) {
                        fromLat = fix.lat;
                        fromLng = fix.lng;
                    }
                } catch (Throwable ignored) {}
                if (destroyed || Thread.currentThread().isInterrupted()) return;
                if (fromLat == 0 || fromLng == 0) {
                    double[] last = lastFix();
                    if (last != null) { fromLat = last[0]; fromLng = last[1]; }
                }
                if (fromLat == 0 || fromLng == 0) {
                    ui.post(new Runnable() {
                        @Override public void run() {
                            bottomTimeText.setText("无法定位");
                            bottomMetaText.setText("请开启定位后重试");
                        }
                    });
                    return;
                }
                /* Android 定位是 WGS84，高德算路/底图是 GCJ-02：不转会偏几百米 */
                double[] gcj = Geo.wgsToGcj(fromLat, fromLng);
                final double fLat = gcj[0], fLng = gcj[1];
                JSONObject res = null;
                try {
                    AmapBridge amap = new AmapBridge(NavActivity.this);
                    res = amap.walkRoute(fLat, fLng, destLat, destLng);
                } catch (Throwable e) { Log.w(TAG, "步行规划失败", e); }
                final JSONObject routeRes = res;
                ui.post(new Runnable() {
                    @Override public void run() {
                        if (seq != navSeq || isFinishing()) return;
                        applyRoute(routeRes, fLat, fLng);
                    }
                });
            }
        });
    }

    private double[] lastFix() {
        try {
            android.content.SharedPreferences p = getSharedPreferences("cdbus.lastFix", MODE_PRIVATE);
            double a = p.getFloat("lat", 0), b = p.getFloat("lng", 0);
            return (a != 0 && b != 0) ? new double[]{a, b} : null;
        } catch (Throwable ignored) { return null; }
    }

    private void applyRoute(JSONObject res, double fromLat, double fromLng) {
        myLat = fromLat; myLng = fromLng; hasMyLoc = true;
        if (res == null || !res.optBoolean("ok", false)) {
            bottomTimeText.setText("路线规划失败");
            bottomMetaText.setText((res == null ? "网络异常" : res.optString("error", "请稍后重试")));
            return;
        }
        route = res;
        arrivedAnnounced = false;
        lastSpokenStep = -1;
        walkedPoly = null; remainPoly = null; lastSplitDist = -1;
        path = new ArrayList<>();
        JSONArray pts = res.optJSONArray("path");
        if (pts != null) {
            for (int i = 0; i < pts.length(); i++) {
                JSONObject p = pts.optJSONObject(i);
                if (p == null) continue;
                double la = p.optDouble("lat", 0), ln = p.optDouble("lng", 0);
                if (la != 0 && ln != 0) path.add(new LatLng(la, ln));
            }
        }
        int dist = res.optInt("distance", 0), dur = res.optInt("duration", 0);
        int min = Math.max(1, Math.round(dur / 60f));
        bottomTimeText.setText(min + " 分钟  " + (dist >= 1000 ? (dist / 1000f) + " 公里" : dist + " 米"));
        bottomMetaText.setText("预计 " + new java.text.SimpleDateFormat("HH:mm", java.util.Locale.CHINA)
                .format(new java.util.Date(System.currentTimeMillis() + dur * 1000L)) + " 到达 · " + destLabel);
        startBtn.setEnabled(path.size() >= 2);
        drawMap();
    }

    private void drawMap() {
        if (map == null) return;
        map.clear();
        if (path.size() >= 2) {
            map.addPolyline(new PolylineOptions().addAll(path)
                    .width(dp(13)).color(0xE6FFFFFF).zIndex(2));
            int splitIdx = -1;
            if (guiding && hasMyLoc) {
                /* 已走段变灰：找离当前位置最近的路线顶点做切分点 */
                double best = Double.MAX_VALUE;
                for (int i = 0; i < path.size(); i++) {
                    LatLng pt = path.get(i);
                    double d = geoMeters(myLat, myLng, pt.latitude, pt.longitude);
                    if (d < best) { best = d; splitIdx = i; }
                }
            }
            map.addPolyline(new PolylineOptions().addAll(path)
                    .width(dp(9)).color(0xFF00B4FF).zIndex(3));
            map.addPolyline(new PolylineOptions().addAll(path)
                    .width(dp(3)).color(0x990078FF).zIndex(4));
        }
        walkedPoly = null; remainPoly = null; lastSplitDist = -1;
        if (guiding && hasMyLoc) updateWalkedSplit();
        meMarker = null;
        if (hasMyLoc) {
            meMarker = map.addMarker(new MarkerOptions().position(new LatLng(myLat, myLng))
                    .icon(BitmapDescriptorFactory.fromBitmap(meBitmap()))
                    .anchor(0.5f, 0.5f).title("我的位置").zIndex(8));
            if (meMarker != null) {
                /* 高德 Marker.setRotateAngle 逆时针为正：传感器顺时针方位要取负 */
                try { meMarker.setRotateAngle(-headingDeg); } catch (Throwable ignored) {}
            }
        }
        if (destLat != 0 && destLng != 0) {
            map.addMarker(new MarkerOptions().position(new LatLng(destLat, destLng))
                    .icon(BitmapDescriptorFactory.fromBitmap(endBitmap()))
                    .anchor(0.5f, 0.5f).title("终点").zIndex(7));
        }
        if (guiding && hasMyLoc && !cameraTransitionRunning) {
            /* 导航跟随由连续定位回调 + 插值动画驱动；这里只兜底（过渡动画期间不动镜头） */
            map.moveCamera(navFollowCamera(myLat, myLng));
        } else if (path.size() >= 2) {
            LatLngBounds.Builder b = new LatLngBounds.Builder();
            for (LatLng p : path) b.include(p);
            try { map.moveCamera(CameraUpdateFactory.newLatLngBounds(b.build(), dp(90))); }
            catch (Throwable ignored) {
                map.moveCamera(CameraUpdateFactory.newLatLngZoom(path.get(0), 16f));
            }
        } else if (hasMyLoc) {
            map.moveCamera(CameraUpdateFactory.newLatLngZoom(new LatLng(myLat, myLng), 17f));
        }
        paintGuide();
    }

    private int hudMode = 0;   /* 0=未初始化 1=规划态 2=导航态：只在切换时做动画 */

    private void paintGuide() {
        if (route == null) return;
        int dist = route.optInt("distance", 0), dur = route.optInt("duration", 0);
        double remain = Math.max(0, dist - walkedMeters);
        int remainMin = Math.max(1, (int) Math.round((dur > 0 ? dur : remain / 1.25) / 60.0));
        String arrive = new java.text.SimpleDateFormat("HH:mm", java.util.Locale.CHINA)
                .format(new java.util.Date(System.currentTimeMillis() + remainMin * 60000L));
        JSONArray steps = route.optJSONArray("steps");
        int idx = currentStepIndex();
        JSONObject st = (steps != null && idx < steps.length()) ? steps.optJSONObject(idx) : null;
        if (guiding) {
            if (hudMode != 2) {
                hudMode = 2;
                FrameLayout.LayoutParams qlp = (FrameLayout.LayoutParams) quickColTag.getLayoutParams();
                qlp.bottomMargin = dp(64) + navBarH();
                quickColTag.setLayoutParams(qlp);
                resetHudView(quickColTag, View.VISIBLE);
                fadeOutHud(backView, 0, true);
                    fadeOutHud(topCard, 0, true);
                fadeOutHud(bottomCard, 0, true);
                resetHudView(speakBtn, View.VISIBLE);
                resetHudView(navBottom, View.VISIBLE);
                resetHudView(guideBar, View.VISIBLE);
                fadeInHud(speakBtn, 260);
                fadeInHud(navBottom, 260);
                fadeInHud(guideBar, 160);
            }
            navBottomDist.setText(remainMin + "分钟 " + (remain >= 1000
                    ? String.format(java.util.Locale.CHINA, "%.1f公里", remain / 1000.0)
                    : Math.round(remain) + "米"));
            navBottomEta.setText(arrive + " 到达 · 全程 " + (dist >= 1000
                    ? String.format(java.util.Locale.CHINA, "%.1f公里", dist / 1000.0)
                    : dist + "米"));
            if (st != null) {
                String ins = safe(st.optString("instruction"));
                String act = safe(st.optString("action"));
                String orientation = safe(st.optString("orientation"));
                guideBigArrow.setText(turnArrow(act, orientation, ins));
                String turn = turnText(act, orientation, ins);
                int d = st.optInt("distance", 0);
                guideMainText.setText(turn + " " + d + " 米");
                guideSubText.setText(ins);
                if (idx != lastSpokenStep) {
                    lastSpokenStep = idx;
                    speak(turn + d + "米");
                } else if (d > 0 && d <= 30 && st.has("distance")) {
                    /* 进入本步最后 30 米：提前播报下一步转向（只播一次） */
                    JSONObject next = (steps != null && idx + 1 < steps.length())
                            ? steps.optJSONObject(idx + 1) : null;
                    if (next != null && !next.has("_spokenAhead")) {
                        try { next.put("_spokenAhead", true); } catch (Throwable ignored) {}
                        String nIns = safe(next.optString("instruction"));
                        String nTurn = turnText(safe(next.optString("action")),
                                safe(next.optString("orientation")), nIns);
                        speak("前方" + d + "米" + nTurn);
                    }
                }
            } else {
                guideBigArrow.setText("◎");
                guideMainText.setText("已到达目的地");
                guideSubText.setText(destLabel);
            }
            /* 终点前 30 米：主提示换成「即将到达」 */
            if (st != null && st.optInt("distance", 0) <= 30) {
                guideMainText.setText("即将到达 " + destLabel);
                guideSubText.setText("沿当前路线步行至终点");
            }
        } else {
            if (hudMode != 1) {
                hudMode = 1;
                FrameLayout.LayoutParams qlp = (FrameLayout.LayoutParams) quickColTag.getLayoutParams();
                qlp.bottomMargin = dp(76) + navBarH();
                quickColTag.setLayoutParams(qlp);
                resetHudView(quickColTag, View.VISIBLE);
                /* 回规划态：先取消还挂着的淡出动画并重置透明度，
                   否则导航态淡出把 alpha 打到 0，按钮"存在但看不见" */
                resetHudView(backView, View.VISIBLE);
                resetHudView(topCard, View.VISIBLE);
                resetHudView(bottomCard, View.VISIBLE);
                resetHudView(speakBtn, View.GONE);
                resetHudView(navBottom, View.GONE);
                resetHudView(guideBar, View.GONE);
            }
            int min = Math.max(1, Math.round(dur / 60f));
            bottomTimeText.setText(min + " 分钟  " + (dist >= 1000 ? (dist / 1000f) + " 公里" : dist + " 米"));
            bottomMetaText.setText("预计 " + arrive + " 到达 · " + destLabel);
            startBtn.setText("开始导航");
            startBtn.setTextColor(Color.WHITE);
        }
    }

    private String turnArrow(String action, String orientation, String ins) {
        String all = action + orientation + ins;
        if (all.contains("左")) return "↰";
        if (all.contains("右")) return "↱";
        if (all.contains("到达") || all.contains("终点")) return "◎";
        return "↑";
    }

    private String turnText(String action, String orientation, String ins) {
        String all = action + orientation;
        if (all.contains("左")) return "左转";
        if (all.contains("右")) return "右转";
        if (ins.contains("到达") || ins.contains("终点")) return "到达";
        return "直行";
    }

    private void speak(String text) {
        if (!voiceEnabled || destroyed || speech == null || text == null || text.isEmpty()) return;
        try { speech.speak(text, null); } catch (Throwable ignored) {}
    }

    /** 页面已销毁标记：所有异步回调（定位/动画/线程池）先查它，销毁后一律不再动 UI/地图 */
    private volatile boolean destroyed = false;

    private int currentStepIndex() {
        if (route == null || !hasMyLoc) return 0;
        JSONArray steps = route.optJSONArray("steps");
        if (steps == null) return 0;
        double acc = 0, target = distanceAlongPath();
        int idx = 0;
        for (int i = 0; i < steps.length(); i++) {
            if (acc <= target) idx = i;
            acc += steps.optJSONObject(i).optInt("distance", 0);
        }
        return idx;
    }

    /** 当前位置到路线的最近距离（米）：偏航检测用 */
    private double distanceToRoute(double lat, double lng) {
        double best = Double.MAX_VALUE;
        for (LatLng p : path) {
            double d = geoMeters(lat, lng, p.latitude, p.longitude);
            if (d < best) best = d;
        }
        return best;
    }

    private double distanceAlongPath() {
        double best = Double.MAX_VALUE, acc = 0, out = 0;
        for (int i = 0; i < path.size(); i++) {
            LatLng p = path.get(i);
            double d = (p.latitude - myLat) * (p.latitude - myLat)
                    + (p.longitude - myLng) * (p.longitude - myLng);
            if (d < best) { best = d; out = acc; }
            if (i + 1 < path.size()) {
                LatLng q = path.get(i + 1);
                acc += geoMeters(p.latitude, p.longitude, q.latitude, q.longitude);
            }
        }
        return out;
    }

    private static double geoMeters(double aLat, double aLng, double bLat, double bLng) {
        double dLat = (bLat - aLat) * Math.PI / 180.0;
        double dLng = (bLng - aLng) * Math.PI / 180.0;
        double s = Math.sin(dLat / 2) * Math.sin(dLat / 2)
                + Math.cos(aLat * Math.PI / 180.0) * Math.cos(bLat * Math.PI / 180.0)
                * Math.sin(dLng / 2) * Math.sin(dLng / 2);
        return 6371000.0 * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(Math.max(0, 1 - s)));
    }

    private void startGuide() {
        guiding = true;
        hudMode = 0;
        guideStartAt = System.currentTimeMillis();
        walkedMeters = 0;
        lastLocLat = myLat; lastLocLng = myLng;
        lastSpokenStep = -1;
        offRouteCount = 0;
        arrivedAnnounced = false;
        if (route != null) speak("开始导航，全程" + route.optInt("distance", 0) + "米");
        paintGuide();
        drawMap();
        gpsBearing = -1f;   /* 新一轮导航重新采信运动航向 */
        /* 高德式开场过渡：1) 全线概览 → 动画飞到当前位置并放大 2) 平滑转向到路线前方 + 倾斜
           两段动画接续，结束后进入连续定位跟随。 */
        startGuideCameraTransition();
        /* 导航态统计每秒刷新（已用时跳动），位置由连续定位回调驱动 */
        ui.postDelayed(statsTicker, 1000);
    }

    /** 取消控件上挂着的属性动画并重置透明度/位移/可见性 */
    /**
     * 统一「液态玻璃」卡片背景，对齐 App 主 UI（index.html --glass-panel）：
     * 155° 三段浅蓝渐变半透明 + 玻璃描边，调用方再叠投影。
     */
    private android.graphics.drawable.GradientDrawable cardBg() {
        android.graphics.drawable.GradientDrawable d = new android.graphics.drawable.GradientDrawable(
                android.graphics.drawable.GradientDrawable.Orientation.TL_BR,
                new int[]{0xB4DFF0FF, 0x66C2DDFA, 0x99DCF0FF});   /* 玻璃三段：亮→薄→回亮，alpha 压低让地图透出来 */
        d.setCornerRadius(dp(16));
        d.setStroke(dp(1), 0xB4C8E5FF);   /* rgba(200,229,255,.70) 玻璃描边 */
        return d;
    }

    /** 玻璃斜向高光：液态玻璃的标志性反光 */
    private android.graphics.drawable.GradientDrawable glassSheen() {
        android.graphics.drawable.GradientDrawable sheen = new android.graphics.drawable.GradientDrawable(
                android.graphics.drawable.GradientDrawable.Orientation.TL_BR,
                new int[]{0x66FFFFFF, 0x11FFFFFF, 0x00FFFFFF});
        sheen.setCornerRadius(dp(16));
        return sheen;
    }

    /** 液态玻璃完整背景：玻璃渐变 + 斜向白色高光，LayerDrawable 两层叠加 */
    private android.graphics.drawable.Drawable glassBg() {
        android.graphics.drawable.Drawable[] layers = { cardBg(), glassSheen() };
        return new android.graphics.drawable.LayerDrawable(layers);
    }

    private void resetHudView(View v, int visibility) {
        if (v == null) return;
        v.animate().cancel();
        v.setAlpha(1f);
        v.setTranslationY(0f);
        v.setVisibility(visibility);
    }

    /** HUD 卡片淡入：从下方 24dp 滑入 + 透明度渐变（高德导航开场同款） */
    private void fadeInHud(View v, long delay) {
        if (v == null) return;
        v.setVisibility(View.VISIBLE);
        v.setAlpha(0f);
        v.setTranslationY(dp(24));
        v.animate().alpha(1f).translationY(0f).setDuration(320)
                .setStartDelay(delay).start();
    }

    /** HUD 卡片淡出：滑回下方并隐藏 */
    private void fadeOutHud(View v, long delay, final boolean hideWhenDone) {
        if (v == null) return;
        v.animate().alpha(0f).translationY(dp(24)).setDuration(260)
                .setStartDelay(delay).withEndAction(new Runnable() {
                    @Override public void run() { if (hideWhenDone) v.setVisibility(View.GONE); }
                }).start();
    }

    /** 开始导航的镜头过渡：概览 → 放大到当前位置 → 朝路线前方转向 + 倾斜 */
    private void startGuideCameraTransition() {
        if (map == null) return;
        cameraTransitionRunning = true;
        LatLng target = hasMyLoc ? new LatLng(myLat, myLng)
                : (path.size() > 0 ? path.get(0) : null);
        if (target == null) { cameraTransitionRunning = false; return; }

        /* 第〇段：概览停 300ms。概览用「当前位置为中心、不低于 15 级」的近景，
           不再整条线缩到很小（用户反馈：别把地图缩那么小）。 */
        LatLng camStart = hasMyLoc
                ? new LatLng(myLat, myLng)
                : (path.size() > 0 ? path.get(0) : null);
        if (camStart != null) {
            try {
                map.moveCamera(CameraUpdateFactory.newLatLngZoom(camStart, 15f));
            } catch (Throwable ignored) {}
        }
        ui.postDelayed(new Runnable() {
            @Override public void run() {
                if (!guiding || isFinishing() || map == null) { cameraTransitionRunning = false; return; }
                /* 第一段：800ms 飞到"定位图标"（蓝点居屏幕正中，17.5 级正北），
                   完成后停 200ms 再围绕蓝点落位 */
                try {
                    map.animateCamera(CameraUpdateFactory.newLatLngZoom(target, 17.5f), 800,
                            new AMap.CancelableCallback() {
                                @Override public void onFinish() {
                                    ui.postDelayed(new Runnable() {
                                        @Override public void run() { secondStage(); }
                                    }, 200);
                                }
                                @Override public void onCancel() { cameraTransitionRunning = false; }
                            });
                } catch (Throwable e) {
                    secondStage();
                }
            }
        }, 350);
    }

    /** 过渡第二段：一体化转向 + 倾斜 + 放大 + 锚点落位（880ms），随后进入跟随 */
    private void secondStage() {
        if (!guiding || isFinishing() || map == null) { cameraTransitionRunning = false; return; }
        try {
            map.animateCamera(navFollowCamera(myLat, myLng), 1000, new AMap.CancelableCallback() {
                @Override public void onFinish() {
                    ui.post(new Runnable() {
                        @Override public void run() { cameraTransitionRunning = false; }
                    });
                }
                @Override public void onCancel() { cameraTransitionRunning = false; }
            });
        } catch (Throwable e) {
            try { map.moveCamera(navFollowCamera(myLat, myLng)); } catch (Throwable ignored) {}
            cameraTransitionRunning = false;
        }
    }

    /** 路线从当前位置向前看的第一段方位角（0~360，-1 表示算不出） */
    /** 镜头朝向的前视距离：拐点进入 25 米内才逐渐转向（太早转=提前拐弯感） */
    private static final double AHEAD_METERS = 25.0;

    private float routeAheadBearing() {
        if (path.size() < 2 || !hasMyLoc) return -1f;
        /* 先求当前位置在路线上的投影（段索引 + 段内比例） */
        double bestD2 = Double.MAX_VALUE;
        int segIdx = 0;
        double projT = 0;
        for (int i = 0; i < path.size() - 1; i++) {
            LatLng a = path.get(i), b = path.get(i + 1);
            double dx = b.longitude - a.longitude, dy = b.latitude - a.latitude;
            double len2 = dx * dx + dy * dy;
            double t = len2 > 0
                    ? ((myLng - a.longitude) * dx + (myLat - a.latitude) * dy) / len2 : 0;
            t = Math.max(0, Math.min(1, t));
            double px = a.longitude + dx * t, py = a.latitude + dy * t;
            double d2 = (myLng - px) * (myLng - px) + (myLat - py) * (myLat - py);
            if (d2 < bestD2) { bestD2 = d2; segIdx = i; projT = t; }
        }
        /* 从投影点沿路线累计走 AHEAD_METERS 米，落到哪个点就用哪个点 */
        double remain = AHEAD_METERS;
        LatLng a = path.get(segIdx);
        LatLng cur = new LatLng(
                a.latitude + (path.get(segIdx + 1).latitude - a.latitude) * projT,
                a.longitude + (path.get(segIdx + 1).longitude - a.longitude) * projT);
        int seg = segIdx;
        double t = projT;
        LatLng target = cur;
        while (seg < path.size() - 1) {
            LatLng nxt = path.get(seg + 1);
            double segLen = geoMeters(cur.latitude, cur.longitude, nxt.latitude, nxt.longitude);
            double segRemain = segLen * (1 - t);
            if (segRemain >= remain) {
                /* 目标点在本段内 */
                double tt = t + (remain / segLen) * (1 - t) / Math.max(1e-9, 1 - t);
                tt = Math.min(1, t + (remain / segLen));
                target = new LatLng(
                        cur.latitude + (nxt.latitude - cur.latitude) * ((remain / segLen)),
                        cur.longitude + (nxt.longitude - cur.longitude) * ((remain / segLen)));
                break;
            }
            remain -= segRemain;
            cur = nxt; seg++; t = 0;
            target = nxt;
            if (seg >= path.size() - 1) break;
        }
        if (target == null || (target.latitude == cur.latitude && target.longitude == cur.longitude)) {
            return pathBearing(path.get(segIdx), path.get(Math.min(path.size() - 1, segIdx + 1)));
        }
        return pathBearing(cur, target);
    }

    /** 两点间方位角（0=北，顺时针） */
    private float pathBearing(LatLng a, LatLng b) {
        double dLon = Math.toRadians(b.longitude - a.longitude);
        double latR = Math.toRadians(a.latitude);
        double y = Math.sin(dLon) * Math.cos(Math.toRadians(b.latitude));
        double x = Math.cos(latR) * Math.sin(Math.toRadians(b.latitude))
                - Math.sin(latR) * Math.cos(Math.toRadians(b.latitude)) * Math.cos(dLon);
        float deg = (float) Math.toDegrees(Math.atan2(y, x));
        return (deg + 360f) % 360f;
    }

    private void stopGuide() {
        guiding = false;
        hudMode = 0;
        cameraTransitionRunning = false;
        ui.removeCallbacks(statsTicker);
        if (speech != null) speech.shutdown();
        paintGuide();
        drawMap();
        /* 回到规划态：平滑退回「当前位置为中心、15 级」的近景，不再整线缩太小 */
        if (map != null && hasMyLoc) {
            try { map.animateCamera(CameraUpdateFactory.newLatLngZoom(new LatLng(myLat, myLng), 15f), 600, null); }
            catch (Throwable ignored) {}
        }
        /* 镜头回正北、放平 */
        try { map.animateCamera(CameraUpdateFactory.changeBearing(0f), 600, null); } catch (Throwable ignored) {}
        try { map.animateCamera(CameraUpdateFactory.changeTilt(0f), 600, null); } catch (Throwable ignored) {}
    }

    private final Runnable zoomSnapBack = new Runnable() {
        @Override public void run() {
            if (!guiding || isFinishing() || map == null || cameraTransitionRunning) return;
            try { map.animateCamera(navFollowCamera(myLat, myLng), 500, null); } catch (Throwable ignored) {}
        }
    };

    private final Runnable statsTicker = new Runnable() {
        @Override public void run() {
            if (!guiding || isFinishing() || destroyed) return;
            try { paintGuide(); } catch (Throwable ignored) {}
            ui.postDelayed(statsTicker, 1000);
        }
    };

    /* ---- 高德式连续定位：系统回调驱动，位置平滑插值 + GPS 航向融合 ---- */
    private android.location.LocationManager locManager;
    private android.location.LocationListener locListener;
    private float gpsBearing = -1f;          /* GPS 运动航向（有速度时才可信） */
    private double smoothLat = 0, smoothLng = 0;   /* 平滑后的显示位置 */
    private static final float NAV_ZOOM = 19f;      /* 高德跟随视角放大级别：路线几乎占满屏宽 */
    private static final long ANIM_MS = 900;       /* 两个定位点之间的插值动画时长 */
    private android.animation.ValueAnimator posAnim;

    /** 开始连续定位：GPS/网络双源，1 秒最小间隔。 */
    private void startContinuousLocation() {
        try {
            if (locManager == null) {
                locManager = (android.location.LocationManager) getSystemService(LOCATION_SERVICE);
                locListener = new android.location.LocationListener() {
                    @Override public void onLocationChanged(android.location.Location loc) {
                        if (loc == null || isFinishing() || destroyed) return;
                        try {
                        /* GPS 运动航向：速度 > 1 m/s 时采信，静止时保留罗盘 */
                        if (loc.hasBearing() && loc.getSpeed() > 1f) {
                            gpsBearing = loc.getBearing();
                        }
                        double[] g = Geo.wgsToGcj(loc.getLatitude(), loc.getLongitude());
                        onNewLocation(g[0], g[1]);
                        } catch (Throwable ignored) {}
                    }
                    @Override public void onProviderDisabled(String p) {}
                    @Override public void onProviderEnabled(String p) {}
                    @Override public void onStatusChanged(String p, int st, android.os.Bundle ex) {}
                };
            }
            for (String pv : new String[]{android.location.LocationManager.GPS_PROVIDER,
                    android.location.LocationManager.NETWORK_PROVIDER}) {
                try {
                    if (locManager.isProviderEnabled(pv)) {
                        if (checkSelfPermission(android.Manifest.permission.ACCESS_FINE_LOCATION)
                                == android.content.pm.PackageManager.PERMISSION_GRANTED) {
                            locManager.requestLocationUpdates(pv, 1000L, 0.5f, locListener, Looper.getMainLooper());
                        }
                    }
                } catch (Throwable ignored) {}
            }
        } catch (Throwable ignored) {}
    }

    private void stopContinuousLocation() {
        try {
            if (locManager != null && locListener != null) locManager.removeUpdates(locListener);
        } catch (Throwable ignored) {}
    }

    /** 新定位点：计数 + 偏航/到达检测 + 平滑动画推近 */
    /** 走过段变灰：按当前位置在路线上投影切分，只 setPoints 不重建（不闪、不卡） */
    private void updateWalkedSplit() {
        if (map == null || path.size() < 2 || !hasMyLoc) return;
        /* 按投影点切分（不只按顶点）：定位点在 AB 段中间时，
           最近顶点可能是 B（前方），导致灰段永远停在起点。 */
        double bestD2 = Double.MAX_VALUE;
        int segIdx = 0;          /* 投影所在段：path[segIdx] → path[segIdx+1] */
        double projT = 0;        /* 投影在段内的比例 0~1 */
        LatLng me = new LatLng(myLat, myLng);
        for (int i = 0; i < path.size() - 1; i++) {
            LatLng a = path.get(i), b = path.get(i + 1);
            double ax = a.longitude, ay = a.latitude, bx = b.longitude, by = b.latitude;
            double mx = myLng, my = myLat;
            double dx = bx - ax, dy = by - ay;
            double len2 = dx * dx + dy * dy;
            double t = len2 > 0 ? ((mx - ax) * dx + (my - ay) * dy) / len2 : 0;
            t = Math.max(0, Math.min(1, t));
            double px = ax + dx * t, py = ay + dy * t;
            double d2 = (mx - px) * (mx - px) + (my - py) * (my - py);
            if (d2 < bestD2) { bestD2 = d2; segIdx = i; projT = t; }
        }
        /* 投影位置变化小于 3 米就不重画：静止时零抖动 */
        double[] proj = new double[]{segIdx + projT};
        if (lastSplitDist >= 0 && Math.abs(proj[0] - lastSplitDist) < 0.05) return;
        lastSplitDist = proj[0];
        try {
            List<LatLng> walked = new ArrayList<>(path.subList(0, segIdx + 1));
            walked.add(new LatLng(
                    path.get(segIdx).latitude + (path.get(segIdx + 1).latitude - path.get(segIdx).latitude) * projT,
                    path.get(segIdx).longitude + (path.get(segIdx + 1).longitude - path.get(segIdx).longitude) * projT));
            List<LatLng> remain = new ArrayList<>();
            remain.add(walked.get(walked.size() - 1));
            for (int i = segIdx + 1; i < path.size(); i++) remain.add(path.get(i));
            if (walked.size() >= 2) {
                if (walkedPoly == null) {
                    walkedPoly = map.addPolyline(new PolylineOptions().addAll(walked)
                            .width(dp(9)).color(0xFF9AA7B5).zIndex(5));
                } else walkedPoly.setPoints(walked);
            }
            if (remain.size() >= 2) {
                if (remainPoly == null) {
                    remainPoly = map.addPolyline(new PolylineOptions().addAll(remain)
                            .width(dp(9)).color(0xFF00B4FF).zIndex(6));
                } else remainPoly.setPoints(remain);
            }
        } catch (Throwable ignored) {}
    }

    private void onNewLocation(final double la, final double ln) {
        if (isFinishing() || destroyed || (la == 0 && ln == 0)) return;
        if (lastLocLat != 0 && lastLocLng != 0) {
            double d = geoMeters(lastLocLat, lastLocLng, la, ln);
            if (d > 0.5 && d < 100) walkedMeters += d;
        }
        lastLocLat = la; lastLocLng = ln;
        myLat = la; myLng = ln; hasMyLoc = true;
        double off = distanceToRoute(la, ln);
        if (off > 40) {
            offRouteCount++;
            if (offRouteCount >= 3) {
                offRouteCount = 0;
                long now = System.currentTimeMillis();
                if (now - lastRerouteAt > 10000L) {
                    lastRerouteAt = now;
                    speak("您已偏离路线，正在重新规划");
                    load();
                    return;
                }
            }
        } else offRouteCount = 0;
        if (destLat != 0 && !arrivedAnnounced && geoMeters(la, ln, destLat, destLng) < 15) {
            arrivedAnnounced = true;
            speak("已到达目的地" + destLabel);
            stopGuide();
            return;
        }
        paintGuide();
        /* 平滑动画：从当前显示位置插值到新位置，蓝点像高德一样"滑"过去 */
        if (smoothLat == 0) { smoothLat = la; smoothLng = ln; }
        animateTo(la, ln);
        if (meMarker != null) {
            try { meMarker.setPosition(new LatLng(la, ln)); } catch (Throwable ignored) {}
        }
        /* 走过段变灰：投影切分，setPoints 平滑更新 */
        updateWalkedSplit();
    }

    /**
     * 导航跟随镜头：蓝点固定显示在屏幕下方约 1/4 处（高德同款）。
     * 实现：目标位置 → 屏幕坐标 → 向上偏移屏高 22% → 反解出镜头中心。
     * 配合 19 级缩放，步行路线（3~5 米宽）在屏幕上占满宽度。
     */
    private CameraUpdate navFollowCamera(double la, double ln) {
        try {
            CameraPosition cp = map.getCameraPosition();
            /* zoom 平滑：从当前级别渐进到 19（镜头推近不再跳） */
            float zoom = cp != null ? (cp.zoom + (NAV_ZOOM - cp.zoom) * 0.2f) : NAV_ZOOM;
            if (Math.abs(NAV_ZOOM - zoom) < 0.05f) zoom = NAV_ZOOM;
            /* 路线固定朝上：镜头方位角锁死为路线前方方位（高德导航同款）。
               传感器 headingDeg 只转蓝点/指南针，不转地图。 */
            float bearing = routeAheadBearing();
            if (bearing < 0) bearing = cp != null ? cp.bearing : 0f;
            /* bearing 平滑：镜头转向不再瞬跳（角度插值 15%/次） */
            if (cp != null) {
                float curB = cp.bearing;
                float db = bearing - curB;
                while (db > 180f) db -= 360f;
                while (db < -180f) db += 360f;
                bearing = curB + db * 0.15f;
            }
            float tilt = cp != null ? Math.max(30f, cp.tilt) : 35f;
            /* 镜头中心 = 蓝点沿 bearing 方向（屏幕上方）偏移固定米数。
               地图已旋转时"屏幕上方"= bearing 方向，不能再按正北算——
               之前固定向南偏移，转向后蓝点就斜着跑出屏幕（录屏）。
               解析计算不依赖当前投影状态，动画全程围绕蓝点收拢。 */
            int h = mapView.getHeight();
            double meters = Math.max(12.0, h * 0.22 * 0.19);
            double rad = Math.toRadians(bearing);
            double dLat = meters * Math.cos(rad) / 111320.0;
            double dLng = meters * Math.sin(rad)
                    / (111320.0 * Math.cos(Math.toRadians(la)));
            LatLng camCenter = new LatLng(la + dLat, ln + dLng);
            return CameraUpdateFactory.newCameraPosition(new CameraPosition.Builder()
                    .target(camCenter).zoom(zoom).tilt(tilt).bearing(bearing).build());
        } catch (Throwable e) {
            return CameraUpdateFactory.newLatLngZoom(new LatLng(la, ln), NAV_ZOOM);
        }
    }

    /** 蓝点位置补间动画：ValueAnimator 在旧/新坐标间线性插值 */
    private void animateTo(final double tLat, final double tLng) {
        /* 复用同一个 ValueAnimator 实例：不再每秒新建对象（长导航内存平稳） */
        if (posAnim == null) {
            posAnim = android.animation.ValueAnimator.ofFloat(0f, 1f);
            posAnim.addUpdateListener(new android.animation.ValueAnimator.AnimatorUpdateListener() {
                @Override public void onAnimationUpdate(android.animation.ValueAnimator a) {
                    if (destroyed || isFinishing()) return;
                    try {
                    float t = (float) a.getAnimatedValue();
                    double la = animFromLat + (animToLat - animFromLat) * t;
                    double ln = animFromLng + (animToLng - animFromLng) * t;
                    smoothLat = la; smoothLng = ln;
                    if (meMarker != null) {
                        try { meMarker.setPosition(new LatLng(la, ln)); } catch (Throwable ignored) {}
                    }
                    /* 镜头与蓝点同帧更新：消除"蓝点动了镜头没动"的相对跳动 */
                    if (guiding && map != null && !cameraTransitionRunning) {
                        try { map.moveCamera(navFollowCamera(la, ln)); } catch (Throwable ignored) {}
                    }
                    } catch (Throwable ignored) {}
                }
            });
        }
        if (posAnim.isRunning()) { try { posAnim.cancel(); } catch (Throwable ignored) {} }
        animFromLat = smoothLat; animFromLng = smoothLng;
        animToLat = tLat; animToLng = tLng;
        posAnim.setDuration(ANIM_MS);
        posAnim.start();
    }
    private double animFromLat, animFromLng, animToLat, animToLng;

    /** 手机方向传感器：TYPE_ORIENTATION 优先，否则加速度计 + 磁场合成 */
    private void startOrientationSensor() {
        try {
            sensorManager = (SensorManager) getSystemService(SENSOR_SERVICE);
            if (sensorManager == null) return;
            orientSensor = sensorManager.getDefaultSensor(Sensor.TYPE_ORIENTATION);
            if (orientSensor != null) {
                sensorManager.registerListener(orientationListener, orientSensor, SensorManager.SENSOR_DELAY_UI);
                return;
            }
            accelSensor = sensorManager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER);
            magSensor = sensorManager.getDefaultSensor(Sensor.TYPE_MAGNETIC_FIELD);
            if (accelSensor != null && magSensor != null) {
                sensorManager.registerListener(orientationListener, accelSensor, SensorManager.SENSOR_DELAY_UI);
                sensorManager.registerListener(orientationListener, magSensor, SensorManager.SENSOR_DELAY_UI);
            }
        } catch (Throwable ignored) {}
    }

    private final SensorEventListener orientationListener = new SensorEventListener() {
        @Override public void onSensorChanged(SensorEvent ev) {
            if (ev == null || ev.values == null || destroyed) return;
            try {
            float az = -1f;
            /* 走动时（GPS 航向可用）优先用运动航向——罗盘在走路摆臂时会抖；
           静止或 GPS 航向不可用才回退罗盘。 */
        if (gpsBearing >= 0) {
            applyHeading((gpsBearing + 360f) % 360f);
            return;
        }
        if (orientSensor != null && ev.sensor == orientSensor) {
                az = ev.values[0];   /* 0=北, 90=东, 180=南, 270=西 */
            } else if (ev.sensor == accelSensor) {
                accelValues = ev.values; accelReady = true;
            } else if (ev.sensor == magSensor) {
                magValues = ev.values; magReady = true;
            }
            if (az < 0 && accelReady && magReady) {
                float[] r = new float[9], i = new float[9];
                if (SensorManager.getRotationMatrix(r, i, accelValues, magValues)) {
                    /* 按当前屏幕方向重映射旋转矩阵：手机竖着拿时 azimuth 才是
                       "手机顶部指向"（系统指南针同款）。不重映射会把 azimuth
                       算成"设备平放时的北偏角"，竖屏差 90°/180°。 */
                    int disp = getWindowManager().getDefaultDisplay().getRotation();
                    int axis = (disp == android.view.Surface.ROTATION_90) ? SensorManager.AXIS_X
                            : (disp == android.view.Surface.ROTATION_180) ? SensorManager.AXIS_MINUS_Y
                            : (disp == android.view.Surface.ROTATION_270) ? SensorManager.AXIS_MINUS_X
                            : SensorManager.AXIS_Y;
                    float[] out = new float[9];
                    SensorManager.remapCoordinateSystem(r, SensorManager.AXIS_Y, axis, out);
                    float[] ori = SensorManager.getOrientation(out, new float[3]);
                    az = (float) Math.toDegrees(ori[0]);
                }
            }
            if (az < 0) return;
            applyHeading((az + 360f) % 360f);
            } catch (Throwable ignored) {}
        }
        @Override public void onAccuracyChanged(Sensor sensor, int accuracy) {}
    };

    /** 统一航向入口：角度低通滤波（防罗盘抖动）→ 更新指南针/蓝点/镜头 */
    private void applyHeading(float newBearing) {
        if (!headingInit) { headingInit = true; lastMeHeading = newBearing; }
        /* 低通滤波：小角度抖动衰减，大转向快速跟随 */
        float delta = newBearing - lastMeHeading;
        while (delta > 180f) delta -= 360f;
        while (delta < -180f) delta += 360f;
        float filtered = (Math.abs(delta) < 15f)
                ? (lastMeHeading + delta * 0.35f)
                : newBearing;
        if (filtered < 0) filtered += 360f;
        lastMeHeading = filtered;
        /* 地图镜头已转向时补偿：指南针/蓝点相对屏幕的角 = 真北方位 - 地图方位 */
        float mapBearing = (map != null && map.getCameraPosition() != null
                ? map.getCameraPosition().bearing : 0f);
        headingDeg = (filtered - mapBearing + 360f) % 360f;
        refreshMeMarker();
    }

    private void refreshMeMarker() {
        if (meMarker == null || isFinishing()) return;
        try { meMarker.setRotateAngle(-headingDeg); }
        catch (Throwable ignored) {}
    }

    /** 定位图标：手机朝向蓝色光幕 + 蓝点 + 白色方向三角，整体随 heading 旋转 */
    private android.graphics.Bitmap meBitmapCache;
    private android.graphics.Bitmap meBitmap() {
        if (meBitmapCache != null) return meBitmapCache;
        int size = dp(116);
        float r = size / 2f;
        android.graphics.Bitmap b = android.graphics.Bitmap.createBitmap(
                size, size, android.graphics.Bitmap.Config.ARGB_8888);
        android.graphics.Canvas c = new android.graphics.Canvas(b);
        android.graphics.Paint p = new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);

        /* 手机朝向光幕：从定位点向前展开的半透明蓝色扇形 */
        float len = dp(96);
        float halfAng = 28f;
        android.graphics.Path cone = new android.graphics.Path();
        cone.moveTo(0, 0);
        for (int a = -Math.round(halfAng); a <= Math.round(halfAng); a += 4) {
            double rad = Math.toRadians(a);
            cone.lineTo((float) (Math.sin(rad) * len), (float) (-Math.cos(rad) * len));
        }
        cone.close();
        p.setShader(new android.graphics.LinearGradient(0, 0, 0, -len,
                0x5500A4FF, 0x0800A4FF, android.graphics.Shader.TileMode.CLAMP));
        c.drawPath(cone, p);
        p.setShader(null);

        /* 定位蓝点 */
        p.setColor(Color.WHITE);
        c.drawCircle(r, r, dp(13), p);
        p.setColor(0xFF007DFF);
        c.drawCircle(r, r, dp(10), p);
        /* 白色方向三角：等腰（顶角尖、底边略宽于高的一半），朝上随 Marker 整体旋转 */
        p.setColor(Color.WHITE);
        android.graphics.Path tri = new android.graphics.Path();
        tri.moveTo(r, r - dp(8));            /* 顶点：更尖 */
        tri.lineTo(r - dp(3.5f), r + dp(5)); /* 左下：底边宽 7dp < 高 13dp → 等腰 */
        tri.lineTo(r + dp(3.5f), r + dp(5)); /* 右下 */
        tri.close();
        c.drawPath(tri, p);
        meBitmapCache = b;
        return b;
    }

    private android.graphics.Bitmap endBitmap() {
        int r = dp(15), s = r * 2;
        android.graphics.Bitmap b = android.graphics.Bitmap.createBitmap(s, s, android.graphics.Bitmap.Config.ARGB_8888);
        android.graphics.Canvas c = new android.graphics.Canvas(b);
        android.graphics.Paint p = new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
        p.setColor(Color.WHITE); c.drawCircle(r, r, r, p);
        p.setColor(0xFFE8453C); c.drawCircle(r, r, r - dp(2), p);
        p.setColor(Color.WHITE); p.setTextAlign(android.graphics.Paint.Align.CENTER);
        p.setTextSize(dp(13)); p.setFakeBoldText(true);
        android.graphics.Paint.FontMetrics fm = p.getFontMetrics();
        c.drawText("终", r, r - (fm.ascent + fm.descent) / 2f, p);
        return b;
    }

    private int statusBarH() {
        try {
            int id = getResources().getIdentifier("status_bar_height", "dimen", "android");
            return id > 0 ? getResources().getDimensionPixelSize(id) : dp(24);
        } catch (Throwable ignored) { return dp(24); }
    }

    private int navBarH() {
        try {
            int id = getResources().getIdentifier("navigation_bar_height", "dimen", "android");
            return id > 0 ? getResources().getDimensionPixelSize(id) : dp(16);
        } catch (Throwable ignored) { return dp(16); }
    }

    private int dp(float v) { return Math.round(v * getResources().getDisplayMetrics().density); }
    private static String safe(String s) { return s == null ? "" : s; }

    @Override protected void onResume() {
        super.onResume();
        if (mapView != null) mapView.onResume();
        startOrientationSensor();
        startContinuousLocation();
    }
    @Override protected void onPause() {
        super.onPause();
        if (mapView != null) mapView.onPause();
        stopContinuousLocation();
        try { if (sensorManager != null) sensorManager.unregisterListener(orientationListener); }
        catch (Throwable ignored) {}
    }
    @Override protected void onDestroy() {
        destroyed = true;   /* 先竖旗：所有异步回调立即停止动作 */
        try {
            if (sensorManager != null) sensorManager.unregisterListener(orientationListener);
        } catch (Throwable ignored) {}
        stopContinuousLocation();
        if (posAnim != null) { try { posAnim.cancel(); } catch (Throwable ignored) {} }
        if (meBitmapCache != null) { try { meBitmapCache.recycle(); } catch (Throwable ignored) {} meBitmapCache = null; }
        ui.removeCallbacks(statsTicker);
        ui.removeCallbacks(zoomSnapBack);
        pool.shutdownNow();
        if (speech != null) speech.shutdown();
        if (mapView != null) mapView.onDestroy();
        super.onDestroy();
    }
    @Override protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (mapView != null) mapView.onSaveInstanceState(outState);
    }
    @Override public void onLowMemory() { super.onLowMemory(); if (mapView != null) mapView.onLowMemory(); }
    @Override public void onBackPressed() { finish(); }
}
