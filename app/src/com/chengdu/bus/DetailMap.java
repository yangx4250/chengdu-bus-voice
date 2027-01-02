package com.chengdu.bus;

import android.app.Activity;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.Outline;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.os.Bundle;
import android.util.Log;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewOutlineProvider;
import android.widget.FrameLayout;

import com.amap.api.maps.AMap;
import com.amap.api.maps.CameraUpdateFactory;
import com.amap.api.maps.MapView;
import com.amap.api.maps.MapsInitializer;
import com.amap.api.maps.UiSettings;
import com.amap.api.maps.model.BitmapDescriptor;
import com.amap.api.maps.model.BitmapDescriptorFactory;
import com.amap.api.maps.model.CameraPosition;
import com.amap.api.maps.model.LatLng;
import com.amap.api.maps.model.LatLngBounds;
import com.amap.api.maps.model.Marker;
import com.amap.api.maps.model.MarkerOptions;
import com.amap.api.maps.model.PolylineOptions;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * 普通模式详情页里的高德地图（2D MapView）。
 *
 * <p>WebView 负责页面布局，JS 把地图占位区域（考虑 #dscroll 裁剪后的可见矩形）和
 * 线路/站点/车辆数据传过来；这里用一个盖在 WebView 上的原生 MapView 渲染真正的
 * 高德地图，并随页面滚动移动/裁剪。key 用 Manifest 里已有的 Android 高德 key。
 */
final class DetailMap {
    private static final String TAG = "CdBusDetailMap";

    /** 折线上离某点最近的顶点下标（路径点通常足够密；无道路几何时退化为站点）。 */
    private static int nearestPointIndex(List<LatLng> pts, LatLng p) {
        int best = 0;
        double bd = Double.MAX_VALUE;
        for (int i = 0; i < pts.size(); i++) {
            LatLng q = pts.get(i);
            double dlat = q.latitude - p.latitude;
            double dlng = q.longitude - p.longitude;
            double d = dlat * dlat + dlng * dlng;
            if (d < bd) { bd = d; best = i; }
        }
        return best;
    }

    private final MainActivity activity;
    private final FrameLayout root;
    private FrameLayout host;
    private MapView mapView;
    private View clickCatcher;
    private View touchProxy;
    private AMap map;
    private boolean nightMode = false;
    private boolean created = false;
    private boolean failed = false;
    private boolean paused = false;
    private float density = 1f;
    private boolean touchActive = false;
    private boolean touchInteractive = false;
    private boolean touchMoved = false;
    private boolean dragNotified = false;
    private float touchDownX = 0f;
    private float touchDownY = 0f;
    private float touchSlop = 12f;
    private boolean cameraMoving = false;
    private boolean pendingApplyScheduled = false;
    private String pendingData = null;
    private String lastRectSig = "";
    private boolean liveRect = false;
    private boolean hiddenForBackground = false;
    private int preloadToken = 0;
    private int mapOriginX = 0;
    private int mapOriginY = 0;
    private int touchLeftPx = 0;
    private int touchTopPx = 0;
    private int touchRightPx = 0;
    private int touchBottomPx = 0;
    private int quickLeftPx = 0;
    private int quickTopPx = 0;
    private int quickRightPx = 0;
    private int quickBottomPx = 0;

    private String lastLineKey = "";
    private boolean lastMiniMode = false;
    private boolean miniMode = false;
    private boolean lastPathPending = false;
    private String lastSelBusId = "";
    private int miniSnapshotToken = 0;
    private int miniSnapshotDone = -1;
    private int expectedMapWPx = 0;
    private int expectedMapHPx = 0;
    /* 定位图标随手机朝向旋转（NavActivity 同款）：传感器航向 → 低通滤波 → 转 marker */
    private SensorManager sensorManager;
    private Sensor rotVecSensor;
    private float[] rotVecMatrix = new float[9];
    private float[] rotVecVals = new float[3];
    private float[] lastAccel, lastMag;
    private boolean headingInit;
    private float lastMeHeading = -1f;
    private float sensorHeadingDeg = -1f;   /* -1 = 还没采到朝向 */
    /* 开始导航过渡动画状态：navKey 换到 g（导航态）时播一次 */
    private String transitionDoneKey = "";
    private boolean cameraTransitionRunning;
    private final android.os.Handler uiHandler = new android.os.Handler();
    private String lastSelectedKey = "";
    private LatLng selectedPoint;
    private com.amap.api.maps.model.Marker navMeMarker;
    private float navMeIconDpSize = 46f;
    private LatLng focusPoint;
    private LatLng pendingFocus;
    private float pendingFocusZoom = 16f;
    private LatLng firstPoint;
    private LatLngBounds routeBounds;
    private int routeCount = 0;

    private BitmapDescriptor dotIcon;
    private BitmapDescriptor dotIconPassed;
    private BitmapDescriptor nearIcon;
    private BitmapDescriptor selIcon;
    private BitmapDescriptor busIcon;
    private BitmapDescriptor busIconDim;
    private BitmapDescriptor busIconLeft;
    private BitmapDescriptor busIconRight;
    private BitmapDescriptor busIconLeftDim;
    private BitmapDescriptor busIconRightDim;
    private BitmapDescriptor userIcon;
    private BitmapDescriptor startIcon;
    private BitmapDescriptor endIcon;
    /* 导航定位箭头缓存：不重复解码 assets / 不重复 setIcon，避免开导航后蓝点闪烁 */
    private Bitmap locArrowRaw;
    private final Map<String, BitmapDescriptor> locArrowCache = new HashMap<>();
    private int lastMeIconBucket = -999;
    private long lastMeIconRefreshAt = 0;
    private final Map<String, BitmapDescriptor> stationLabelCache = new HashMap<>();
    private final List<Marker> stationLabelMarkers = new ArrayList<>();
    private static final float STATION_LABEL_MIN_ZOOM = 11f;
    private int stationLabelsShown = -1;

    /** 跟随 App 深浅色切换高德夜间地图。 */
    void setNightMode(final boolean night) {
        this.nightMode = night;
        activity.runOnUiThread(new Runnable() {
            @Override public void run() {
                applyNightModeUi();
            }
        });
    }

    private void applyNightModeUi() {
        try {
            int bg = nightMode ? 0xFF0F1824 : 0xFFFCF9F0;
            if (mapView != null) mapView.setBackgroundColor(bg);
            if (mapView instanceof ViewGroup) {
                ViewGroup vg = (ViewGroup) mapView;
                for (int i = 0; i < vg.getChildCount(); i++) {
                    try { vg.getChildAt(i).setBackgroundColor(bg); } catch (Throwable ignored) {}
                }
            }
        } catch (Throwable ignored) {}
        if (map != null) {
            try { map.setMapType(nightMode ? AMap.MAP_TYPE_NIGHT : AMap.MAP_TYPE_NORMAL); } catch (Throwable ignored) {}
        }
    }

    DetailMap(MainActivity activity, FrameLayout root) {
        this.activity = activity;
        this.root = root;
        try {
            density = activity.getResources().getDisplayMetrics().density;
            if (density <= 0) density = 1f;
            touchSlop = Math.max(8f, density * 5f);
        } catch (Throwable ignored) {}
    }

    void setRect(final String json) {
        if (json == null) return;
        activity.runOnUiThread(new Runnable() {
            @Override public void run() { applyRect(json); }
        });
    }

    void setData(final String json) {
        if (json == null) return;
        activity.runOnUiThread(new Runnable() {
            @Override public void run() {
                if (touchActive || cameraMoving) {
                    pendingData = json;
                    return;
                }
                applyData(json);
            }
        });
    }

    void hide() {
        activity.runOnUiThread(new Runnable() {
            @Override public void run() {
                if (mapView != null && !paused) {
                    try { mapView.onPause(); paused = true; } catch (Throwable ignored) {}
                }
                if (host != null) host.setVisibility(View.GONE);
                if (touchProxy != null) touchProxy.setVisibility(View.GONE);
                touchActive = false;
                touchInteractive = false;
                touchMoved = false;
                notifyDrag(false);
                lastRectSig = "";
                pendingData = null;
                liveRect = false;
                hiddenForBackground = false;
                preloadToken++;
                stopOrientationSensor();
            }
        });
    }

    /** App 启动后趁用户还在首页，把当前定位附近的地图瓦片先在后台加载好。
     *  宿主放在 WebView 下面，WebView 此时是不透明的，用户看不到；等打开
     *  大地图时瓦片已经在高德缓存里，切过去更快。 */
    void preload(final String json) {
        if (json == null) return;
        activity.runOnUiThread(new Runnable() {
            @Override public void run() { preloadOnUi(json); }
        });
    }

    private void preloadOnUi(String json) {
        if (failed || liveRect) return;
        double lat, lng;
        float zoom = 17f;
        try {
            JSONObject o = new JSONObject(json);
            lat = o.optDouble("lat", 0);
            lng = o.optDouble("lng", 0);
            zoom = (float) o.optDouble("zoom", 17);
            if (!valid(lat, lng)) return;
            if (zoom < 10f) zoom = 10f;
            if (zoom > 19f) zoom = 19f;
        } catch (Throwable e) {
            return;
        }
        ensureViews();
        if (failed || host == null || mapView == null || map == null) return;
        final int token = ++preloadToken;
        final float baseZoom = zoom;
        try {
            /* 铺满整屏放在不透明 WebView 后面，MapView 才会真正绘制并请求瓦片 */
            host.setLayoutParams(new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            mapView.setLayoutParams(new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            host.setVisibility(View.VISIBLE);
            if (clickCatcher != null) clickCatcher.setVisibility(View.GONE);
            if (touchProxy != null) touchProxy.setVisibility(View.GONE);
            touchInteractive = false;
            touchActive = false;
            mapOriginX = 0;
            mapOriginY = 0;
            if (paused) {
                try { mapView.onResume(); paused = false; } catch (Throwable ignored) {}
            }
            final LatLng target = new LatLng(lat, lng);
            applyPreloadCamera(token, target, baseZoom, 0);
            /* 顺带预取相邻缩放级别，用户打开后缩放也不用等瓦片 */
            mapView.postDelayed(new Runnable() {
                @Override public void run() {
                    if (token == preloadToken && !liveRect) applyPreloadCamera(token, target, Math.max(10f, baseZoom - 1f), 0);
                }
            }, 700);
            mapView.postDelayed(new Runnable() {
                @Override public void run() {
                    if (token == preloadToken && !liveRect) applyPreloadCamera(token, target, Math.max(10f, baseZoom - 2f), 0);
                }
            }, 1400);
            mapView.postDelayed(new Runnable() {
                @Override public void run() {
                    if (token != preloadToken || liveRect) return;
                    /* 不隐藏宿主、不销毁 GL surface：暂停渲染线程保留已下载矢量瓦片，
                       打开大地图时 onResume 立即出图；WebView 不透明，用户也看不到。 */
                    if (mapView != null && !paused) {
                        try { mapView.onPause(); paused = true; } catch (Throwable ignored) {}
                    }
                }
            }, 2800);
        } catch (Throwable ignored) {}
    }

    private void applyPreloadCamera(final int token, final LatLng target, final float zoom, final int attempt) {
        if (mapView == null || map == null) return;
        mapView.postDelayed(new Runnable() {
            @Override public void run() {
                if (token != preloadToken || liveRect || mapView == null || map == null) return;
                try {
                    if (mapView.getWidth() <= 0 || mapView.getHeight() <= 0) {
                        if (attempt < 30) applyPreloadCamera(token, target, zoom, attempt + 1);
                        return;
                    }
                    map.moveCamera(CameraUpdateFactory.newLatLngZoom(target, zoom));
                } catch (Throwable ignored) {}
            }
        }, attempt == 0 ? 60 : 100);
    }

    void zoomBy(final int delta) {
        activity.runOnUiThread(new Runnable() {
            @Override public void run() {
                if (map == null || mapView == null || delta == 0) return;
                try {
                    map.stopAnimation();
                    float min = map.getMinZoomLevel();
                    float max = map.getMaxZoomLevel();
                    CameraPosition cp = map.getCameraPosition();
                    float z = (cp != null ? cp.zoom : 15f) + delta;
                    if (z < min) z = min;
                    if (z > max) z = max;
                    /* 快捷缩放要立即响应：moveCamera 直接改相机，不做动画 */
                    map.moveCamera(CameraUpdateFactory.zoomTo(z));
                } catch (Throwable ignored) {}
            }
        });
    }

    void focusVehicle() {
        activity.runOnUiThread(new Runnable() {
            @Override public void run() { focusVehicleOnUi(); }
        });
    }

    /** 进入大地图页时自动放大到指定站点（JS 传 GCJ 坐标和缩放级别）。 */
    void focusPoint(final String json) {
        if (json == null) return;
        activity.runOnUiThread(new Runnable() {
            @Override public void run() {
                try {
                    JSONObject o = new JSONObject(json);
                    double lat = o.optDouble("lat", 0);
                    double lng = o.optDouble("lng", 0);
                    if (!valid(lat, lng)) return;
                    pendingFocus = new LatLng(lat, lng);
                    pendingFocusZoom = (float) o.optDouble("zoom", 16);
                    if (pendingFocusZoom < 10f) pendingFocusZoom = 16f;
                    applyPendingFocusOnUi();
                } catch (Throwable e) {
                    Log.w(TAG, "地图聚焦参数失败", e);
                }
            }
        });
    }

    private void applyPendingFocusOnUi() {
        if (pendingFocus == null || map == null || mapView == null) return;
        mapView.post(new Runnable() {
            @Override public void run() {
                if (pendingFocus == null || map == null || mapView == null) return;
                if (mapView.getWidth() <= 0 || mapView.getHeight() <= 0) {
                    mapView.postDelayed(this, 80);
                    return;
                }
                LatLng target = pendingFocus;
                float z = pendingFocusZoom;
                pendingFocus = null;
                try {
                    /* 3D 矢量地图有后台预热，直接落位比动画更快出图 */
                    map.moveCamera(CameraUpdateFactory.newLatLngZoom(target, z));
                } catch (Throwable ignored) {}
            }
        });
    }

    void onResume() {
        /* 退后台时把正在显示的大地图宿主也藏起来释放 GL surface；
           回前台先恢复宿主可见，再恢复渲染线程 */
        if (hiddenForBackground && liveRect) {
            hiddenForBackground = false;
            try {
                if (host != null) host.setVisibility(View.VISIBLE);
                if (touchProxy != null) touchProxy.setVisibility(touchInteractive ? View.VISIBLE : View.GONE);
                if (mapView != null) { mapView.requestLayout(); mapView.invalidate(); }
            } catch (Throwable ignored) {}
        }
        /* 后台预热的隐藏地图保持暂停，只有真正在显示大地图时才恢复渲染 */
        if (mapView != null && paused && liveRect) {
            try { mapView.onResume(); paused = false; } catch (Throwable ignored) {}
        }
    }

    void onPause() {
        if (mapView != null && !paused) {
            try { mapView.onPause(); paused = true; } catch (Throwable ignored) {}
        }
        /* 大地图打开时退后台也隐藏宿主并释放 GL surface，降低内存峰值防 WebView 被系统杀 */
        if (liveRect && host != null) {
            hiddenForBackground = true;
            try { host.setVisibility(View.GONE); } catch (Throwable ignored) {}
            if (touchProxy != null) {
                try { touchProxy.setVisibility(View.GONE); } catch (Throwable ignored) {}
            }
        }
    }

    void onLowMemory() {
        try { if (mapView != null) mapView.onLowMemory(); } catch (Throwable ignored) {}
        clearStationLabelCache(false);
    }

    void onTrimMemory(final int level) {
        try { if (mapView != null) mapView.onLowMemory(); } catch (Throwable ignored) {}
        if (level >= android.content.ComponentCallbacks2.TRIM_MEMORY_MODERATE) {
            clearStationLabelCache(false);
            try { if (map != null) map.removecache(); } catch (Throwable ignored) {}
        }
        if (level >= android.content.ComponentCallbacks2.TRIM_MEMORY_UI_HIDDEN) {
            activity.runOnUiThread(new Runnable() {
                @Override public void run() {
                    preloadToken++;
                    if (liveRect) hiddenForBackground = true;
                    if (mapView != null && !paused) {
                        try { mapView.onPause(); paused = true; } catch (Throwable ignored) {}
                    }
                    if (host != null) host.setVisibility(View.GONE);
                    if (touchProxy != null) touchProxy.setVisibility(View.GONE);
                }
            });
        }
    }

    void onDestroy() {
        stopOrientationSensor();
        uiHandler.removeCallbacksAndMessages(null);
        if (mapView != null) {
            try { mapView.onDestroy(); } catch (Throwable ignored) {}
            mapView = null;
            map = null;
        }
        clearStationLabelCache(true);
        host = null;
        if (touchProxy != null && touchProxy.getParent() == root) {
            try { root.removeView(touchProxy); } catch (Throwable ignored) {}
        }
        touchProxy = null;
        touchActive = false;
        touchInteractive = false;
        pendingData = null;
        created = false;
    }

    private void ensureViews() {
        if (created || failed) return;
        created = true;
        try {
            try { MapsInitializer.setProtocol(MapsInitializer.HTTPS); } catch (Throwable ignored) {}
            try { MapsInitializer.updatePrivacyShow(activity, true, true); } catch (Throwable ignored) {}
            try { MapsInitializer.updatePrivacyAgree(activity, true); } catch (Throwable ignored) {}
            try { MapsInitializer.initialize(activity); } catch (Throwable ignored) {}

            host = new FrameLayout(activity);
            host.setClipChildren(true);
            host.setClipToPadding(true);
            host.setVisibility(View.GONE);
            host.setOutlineProvider(new ViewOutlineProvider() {
                @Override public void getOutline(View view, Outline outline) {
                    int w = view.getWidth();
                    int h = view.getHeight();
                    if (w > 0 && h > 0) {
                        float r = dp(18);
                        outline.setRoundRect(0, 0, w, h, r);
                    }
                }
            });
            host.setClipToOutline(true);

            mapView = new MapView(activity);
            mapView.onCreate(new Bundle());
            /* MapView 是 Activity 已 resume 后才懒创建的，3D GL 渲染线程需要这里先 resume 一次 */
            try { mapView.onResume(); } catch (Throwable ignored) {}
            applyMapBackdrop(mapView);
            map = mapView.getMap();
            if (map == null) throw new IllegalStateException("高德地图未初始化");
            UiSettings ui = map.getUiSettings();
            if (ui != null) {
                ui.setZoomControlsEnabled(false);
                ui.setCompassEnabled(false);
                ui.setScaleControlsEnabled(false);
                ui.setMyLocationButtonEnabled(false);
                ui.setScrollGesturesEnabled(true);
                ui.setZoomGesturesEnabled(true);
                ui.setRotateGesturesEnabled(true);
                ui.setTiltGesturesEnabled(true);
            }
            map.setMapType(nightMode ? AMap.MAP_TYPE_NIGHT : AMap.MAP_TYPE_NORMAL);
            map.setOnMapLoadedListener(new AMap.OnMapLoadedListener() {
                @Override public void onMapLoaded() {
                    activity.notifyDetailMapLoaded();
                    applyPendingFocusOnUi();
                    if (miniMode) {
                        /* 地图真正加载完成后按小地图尺寸重新全览一次，保证固定整条线路 */
                        fitRouteOnUi(true);
                        scheduleMiniSnapshot();
                    }
                }
            });
            map.setOnMarkerClickListener(new AMap.OnMarkerClickListener() {
                @Override public boolean onMarkerClick(Marker marker) {
                    if (marker == null) return false;
                    Object tag = null;
                    try { tag = marker.getObject(); } catch (Throwable ignored) {}
                    if (tag instanceof String && ((String) tag).startsWith("bus:")) {
                        String id = ((String) tag).substring(4);
                        if (!id.isEmpty()) {
                            activity.notifyDetailMapBusSelected(id);
                            return true;
                        }
                    }
                    return false;
                }
            });
            map.setOnCameraChangeListener(new AMap.OnCameraChangeListener() {
                @Override public void onCameraChange(CameraPosition position) {
                    cameraMoving = true;
                    updateStationLabelsVisibility(position != null ? position.zoom : 0f);
                    /* 镜头方位变了 → 屏幕角变 → 定位图标要跟着重算 */
                    refreshMeIconByCamera();
                }
                @Override public void onCameraChangeFinish(CameraPosition position) {
                    cameraMoving = false;
                    updateStationLabelsVisibility(position != null ? position.zoom : 0f);
                    refreshMeIconByCamera();
                    schedulePendingDataApply();
                    if (miniMode) scheduleMiniSnapshot();
                    /* 地图选点：把镜头中心回传网页，网页据此更新地址与确定坐标 */
                    CameraPosition cpNow = position != null ? position
                            : (map != null ? map.getCameraPosition() : null);
                    if (cpNow != null && cpNow.target != null) {
                        try {
                            activity.notifyDetailMapCenter(cpNow.target.latitude, cpNow.target.longitude);
                        } catch (Throwable ignored) {}
                    }
                }
            });
            host.addView(mapView, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            /* 高德 SDK 内部视图默认底色是灰的（RGB 222,215,214），瓦片还没加载完时
               会露出一块块灰色方格。改成高德底图的主底色米白，加载间隙就和地图融为一体。 */
            applyMapBackdrop(mapView);
            /* 小地图模式盖一层透明点击层：地图自身手势关掉，点一下交给网页打开大地图页 */
            clickCatcher = new View(activity) {
                private float downY = 0f, lastY = 0f;
                private boolean moved = false;
                @Override public boolean onTouchEvent(MotionEvent ev) {
                    if (ev == null) return false;
                    int action = ev.getActionMasked();
                    if (action == MotionEvent.ACTION_DOWN) {
                        downY = ev.getRawY(); lastY = downY; moved = false;
                        return true;
                    }
                    if (action == MotionEvent.ACTION_MOVE) {
                        float rawY = ev.getRawY();
                        if (!moved && Math.abs(rawY - downY) > touchSlop) moved = true;
                        if (moved) {
                            float dy = rawY - lastY;
                            if (Math.abs(dy) >= 0.5f) activity.scrollDetailBy(Math.round(dy));
                        }
                        lastY = rawY;
                        return true;
                    }
                    if (action == MotionEvent.ACTION_UP) {
                        if (!moved) activity.notifyDetailMapTapped();
                        return true;
                    }
                    return true;
                }
            };
            clickCatcher.setBackgroundColor(Color.TRANSPARENT);
            clickCatcher.setClickable(true);
            clickCatcher.setFocusable(false);
            host.addView(clickCatcher, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            /* 原生地图放在 WebView 下面：大地图页只让 WebView 地图区域透明，
               标题栏、快捷按钮和车辆信息卡仍由网页浮在地图上方。 */
            root.addView(host, 0, new FrameLayout.LayoutParams(0, 0));
            touchProxy = new View(activity) {
                @Override public boolean onTouchEvent(MotionEvent ev) {
                    return handleTouchProxy(ev);
                }
            };
            touchProxy.setBackgroundColor(Color.TRANSPARENT);
            touchProxy.setVisibility(View.GONE);
            root.addView(touchProxy, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            makeIcons();
        } catch (Throwable e) {
            Log.w(TAG, "高德地图初始化失败", e);
            failed = true;
            created = false;
            try {
                if (host != null && root != null) root.removeView(host);
            } catch (Throwable ignored) {}
            try {
                if (touchProxy != null && root != null) root.removeView(touchProxy);
            } catch (Throwable ignored) {}
            host = null;
            touchProxy = null;
            mapView = null;
            map = null;
            activity.notifyDetailMapFailed();
        }
    }

    /** 3D 矢量地图在 GL 层自己绘制底色，这里只给宿主兜个米白底，避免初始化瞬间闪黑。 */
    private void applyMapBackdrop(View mapView) {
        if (mapView == null) return;
        int bg = nightMode ? 0xFF0F1824 : 0xFFFCF9F0;
        try { mapView.setBackgroundColor(bg); } catch (Throwable ignored) {}
        View first = null;
        try {
            if (mapView instanceof android.view.ViewGroup) {
                android.view.ViewGroup vg = (android.view.ViewGroup) mapView;
                if (vg.getChildCount() > 0) first = vg.getChildAt(0);
            }
        } catch (Throwable ignored) {}
        if (first != null) {
            try { first.setBackgroundColor(bg); } catch (Throwable ignored) {}
        }
    }

    private void notifyDrag(boolean dragging) {
        if (dragNotified == dragging) return;
        dragNotified = dragging;
        try { activity.notifyDetailMapDragging(dragging); } catch (Throwable ignored) {}
    }

    /** 透明触控层：地图区域内的手势转发给下层 MapView，其余区域交回 WebView。 */
    private boolean handleTouchProxy(MotionEvent ev) {
        if (ev == null) return false;
        int action = ev.getActionMasked();
        if (action == MotionEvent.ACTION_DOWN) {
            touchActive = false;
            touchMoved = false;
            /* 重置本次手势的标记但不再把已经收起的卡片复原；
               卡片只在用户点它或向上拖它时由网页复原 */
            dragNotified = false;
            if (!touchInteractive || mapView == null) return false;
            float x = ev.getX(), y = ev.getY();
            if (x < touchLeftPx || x > touchRightPx ||
                    y < touchTopPx || y > touchBottomPx) return false;
            if (quickRightPx > quickLeftPx && quickBottomPx > quickTopPx &&
                    x >= quickLeftPx && x <= quickRightPx &&
                    y >= quickTopPx && y <= quickBottomPx) return false;
            touchDownX = x;
            touchDownY = y;
            touchActive = true;
        }
        if (!touchActive || mapView == null) return false;
        if (action == MotionEvent.ACTION_MOVE && !touchMoved) {
            float dx = ev.getX() - touchDownX;
            float dy = ev.getY() - touchDownY;
            if (dx * dx + dy * dy >= touchSlop * touchSlop) {
                touchMoved = true;
                notifyDrag(true);
            }
        }
        try {
            MotionEvent copy = MotionEvent.obtain(ev);
            copy.offsetLocation(-mapOriginX, -mapOriginY);
            mapView.dispatchTouchEvent(copy);
            copy.recycle();
        } catch (Throwable ignored) {}
        if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) {
            touchActive = false;
            touchMoved = false;
            /* 松手后保持收起状态，不通知前端复原 */
            schedulePendingDataApply();
        }
        return true;
    }

    /** 缩放/拖动结束后再刷新图层，避免刷新与手势抢 UI 线程造成卡顿。 */
    private void schedulePendingDataApply() {
        if (pendingData == null || pendingApplyScheduled || mapView == null) return;
        pendingApplyScheduled = true;
        mapView.postDelayed(new Runnable() {
            @Override public void run() {
                pendingApplyScheduled = false;
                if (touchActive || cameraMoving || pendingData == null) return;
                String data = pendingData;
                pendingData = null;
                applyData(data);
            }
        }, 60);
    }

    private void applyRect(String json) {
        if (failed) return;
        ensureViews();
        if (failed || host == null || mapView == null) return;
        try {
            JSONObject o = new JSONObject(json);
            double x = o.optDouble("x", 0);
            double y = o.optDouble("y", 0);
            double w = o.optDouble("w", 0);
            double h = o.optDouble("h", 0);
            double mapTop = o.optDouble("mapTop", y);
            double mapH = o.optDouble("mapH", h);
            boolean interactive = o.optBoolean("interactive", false);
            boolean fullscreen = o.optBoolean("fullscreen", false);
            int xPx = Math.round((float) (x * density));
            int yPx = Math.round((float) (y * density));
            int wPx = Math.round((float) (w * density));
            int hPx = Math.round((float) (h * density));
            int mapHPx = Math.round((float) (mapH * density));
            int childTop = Math.round((float) ((mapTop - y) * density));
            if (wPx <= 0 || hPx <= 0 || mapHPx <= 0) {
                host.setVisibility(View.GONE);
                if (touchProxy != null) touchProxy.setVisibility(View.GONE);
                touchActive = false;
                touchInteractive = false;
                touchMoved = false;
                notifyDrag(false);
                liveRect = false;
                preloadToken++;
                return;
            }
            FrameLayout.LayoutParams hlp = new FrameLayout.LayoutParams(wPx, hPx);
            hlp.leftMargin = xPx;
            hlp.topMargin = yPx;
            host.setLayoutParams(hlp);
            FrameLayout.LayoutParams mlp = new FrameLayout.LayoutParams(wPx, mapHPx);
            mlp.leftMargin = 0;
            mlp.topMargin = childTop;
            mapView.setLayoutParams(mlp);
            expectedMapWPx = wPx;
            expectedMapHPx = mapHPx;
            /* 原生地图宿主始终放在 WebView 下方：小地图用原生 3D 截图显示在网页里，
               大地图/导航/去哪儿靠透明 WebView + touchProxy 交互。 */
            mapOriginX = xPx;
            mapOriginY = yPx + childTop;
            touchLeftPx = Math.round((float) (o.optDouble("touchLeft", x) * density));
            touchTopPx = Math.round((float) (o.optDouble("touchTop", mapTop) * density));
            touchRightPx = Math.round((float) (o.optDouble("touchRight", x + w) * density));
            touchBottomPx = Math.round((float) (o.optDouble("touchBottom", mapTop + mapH) * density));
            quickLeftPx = Math.round((float) (o.optDouble("quickLeft", 0) * density));
            quickTopPx = Math.round((float) (o.optDouble("quickTop", 0) * density));
            quickRightPx = Math.round((float) (o.optDouble("quickRight", 0) * density));
            quickBottomPx = Math.round((float) (o.optDouble("quickBottom", 0) * density));
            touchInteractive = interactive;
            liveRect = true;
            preloadToken++;   /* 正真要用地图了，取消还没跑完的后台预热步骤 */
            if (!interactive) touchActive = false;
            String rectSig = xPx + "," + yPx + "," + wPx + "," + hPx + "," + mapHPx + ","
                    + childTop + "," + touchLeftPx + "," + touchTopPx + "," + touchRightPx + ","
                    + touchBottomPx + "," + quickLeftPx + "," + quickTopPx + "," + quickRightPx
                    + "," + quickBottomPx + "," + (interactive ? 1 : 0) + "," + (fullscreen ? 1 : 0);
            if (rectSig.equals(lastRectSig) && host.getVisibility() == View.VISIBLE
                    && !o.optBoolean("navMode", false)) {
                if (paused) {
                    try { mapView.onResume(); paused = false; } catch (Throwable ignored) {}
                }
                return;
            }
            lastRectSig = rectSig;
            if (touchProxy != null) {
                touchProxy.setVisibility(interactive ? View.VISIBLE : View.GONE);
            }
            host.setVisibility(View.VISIBLE);
            hiddenForBackground = false;
            host.invalidateOutline();
            try { host.setClipToOutline(!fullscreen); } catch (Throwable ignored) {}
            if (map != null) {
                UiSettings ui = map.getUiSettings();
                if (ui != null) {
                    ui.setScrollGesturesEnabled(interactive);
                    ui.setZoomGesturesEnabled(interactive);
                    /* 大地图交互态解锁旋转/倾斜；小地图点击进大图后再旋转 */
                    ui.setRotateGesturesEnabled(interactive);
                    ui.setTiltGesturesEnabled(interactive);
                }
            }
            if (clickCatcher != null) clickCatcher.setVisibility(View.GONE);
            if (paused) {
                try { mapView.onResume(); paused = false; } catch (Throwable ignored) {}
            }
        } catch (Throwable e) {
            Log.w(TAG, "地图区域解析失败", e);
        }
    }

    /** 高德 3D 矢量步行导航渲染：蓝色带箭头路线 + 起终点 + 当前位置朝向。 */
    private void applyNavData(JSONObject o) {
        if (map == null) return;
        miniMode = false;
        miniSnapshotToken++;
        boolean navMode = o.optBoolean("navMode", false);
        String navKey = "nav|" + o.optString("navKey", "");
        JSONObject me = o.optJSONObject("me");
        /* 定位图标随手机朝向旋转：有定位标就采航向，没有定位标时停掉 */
        if (navMode && me != null && valid(me.optDouble("lat", 0), me.optDouble("lng", 0))) {
            startOrientationSensor();
        } else if (navMode) {
            stopOrientationSensor();
        }
        /* navMode 增量更新：路线没变就不 clear（1.2 秒一次的全量重绘会闪） */
        if (navMode && navKey.equals(lastLineKey) && navMeMarker != null) {
            if (me != null && valid(me.optDouble("lat", 0), me.optDouble("lng", 0))) {
                LatLng mp = new LatLng(me.optDouble("lat", 0), me.optDouble("lng", 0));
                try { navMeMarker.setPosition(mp); } catch (Throwable ignored) {}
                navMeIconDpSize = 46f;
                float deg = (float) me.optDouble("deg", 0);
                float camB = map.getCameraPosition() != null ? map.getCameraPosition().bearing : 0f;
                float meRot = sensorHeadingDeg >= 0 ? sensorHeadingDeg : ((deg - camB) + 360f) % 360f;
                updateNavMeIcon(meRot);
                if (o.optBoolean("follow", false) && !cameraTransitionRunning) {
                    applyFollowCamera(o, mp, deg);
                }
            }
            return;
        }
        /* 路线变了才整幅重画 */
        boolean changed = !navKey.equals(lastLineKey);
        boolean wasGuiding = lastLineKey.contains("|g");
        boolean nowGuiding = navKey.contains("|g");
        if (changed) {
            map.clear();
            navMeMarker = null;
        }
        clearStationLabelCache(true);
        stationLabelMarkers.clear();
        routeBounds = null;
        firstPoint = null;
        selectedPoint = null;
        routeCount = 0;
        JSONArray pathArr = o.optJSONArray("path");
        List<LatLng> pathPts = new ArrayList<>();
        LatLngBounds.Builder bounds = new LatLngBounds.Builder();
        if (pathArr != null) {
            for (int i = 0; i < pathArr.length(); i++) {
                JSONObject p = pathArr.optJSONObject(i);
                if (p == null) continue;
                double lat = p.optDouble("lat", 0), lng = p.optDouble("lng", 0);
                if (valid(lat, lng)) {
                    LatLng ll = new LatLng(lat, lng);
                    pathPts.add(ll);
                    bounds.include(ll);
                    if (firstPoint == null) firstPoint = ll;
                    routeCount++;
                }
            }
        }
        if (pathPts.size() >= 2) routeBounds = bounds.build();
        if (pathPts.size() >= 2) {
            /* 高德地图同款：白色外描边 + 亮蓝主线 + 深蓝内芯 */
            map.addPolyline(new PolylineOptions().addAll(pathPts)
                    .width(dp(13)).color(0xE6FFFFFF).zIndex(2));
            map.addPolyline(new PolylineOptions().addAll(pathPts)
                    .width(dp(9)).color(0xFF00B4FF).zIndex(3));
            map.addPolyline(new PolylineOptions().addAll(pathPts)
                    .width(dp(3)).color(0x990078FF).zIndex(4));
        }
        JSONObject dest = o.optJSONObject("dest");
        if (dest != null && valid(dest.optDouble("lat", 0), dest.optDouble("lng", 0))) {
            map.addMarker(new MarkerOptions()
                    .position(new LatLng(dest.optDouble("lat", 0), dest.optDouble("lng", 0)))
                    .icon(BitmapDescriptorFactory.fromBitmap(endBitmap(Math.round(dp(16)), "终", 0xFFE8453C)))
                    .anchor(0.5f, 0.5f).title("终点").zIndex(7));
        }
        if (me != null && valid(me.optDouble("lat", 0), me.optDouble("lng", 0))) {
            LatLng mp = new LatLng(me.optDouble("lat", 0), me.optDouble("lng", 0));
            float camB = map.getCameraPosition() != null ? map.getCameraPosition().bearing : 0f;
            float meDeg = sensorHeadingDeg >= 0 ? sensorHeadingDeg
                    : (float) ((me.optDouble("deg", 0) - camB) + 360f) % 360f;
            navMeIconDpSize = 46f;
            BitmapDescriptor meIcon = loadLocArrowIcon(meDeg, 46f);
            lastMeIconBucket = meIconBucket(meDeg);
            navMeMarker = map.addMarker(new MarkerOptions().position(mp).icon(meIcon)
                    .anchor(0.5f, 0.5f).title("我的位置").zIndex(9));
        }
        /* 关键：只要整幅重画完成就立刻记下 navKey。
           旧代码在 me 存在且 follow=true 时提前 return，lastLineKey 永远停在规划态 key →
           导航中每 1.2 秒都走整幅 map.clear() 重画，蓝点被删了又建 → 就是「定位图标会闪」的根因。 */
        lastLineKey = navKey;
        if (navMode && nowGuiding) {
            if (!transitionDoneKey.equals(navKey) && me != null && valid(me.optDouble("lat", 0), me.optDouble("lng", 0))) {
                float aheadBearing = -1f;
                try {
                    /* JS 已按「当前所在路段」算好方位角（不会提前取到转角后的路段） */
                    if (me.has("deg")) {
                        aheadBearing = (float) (((me.optDouble("deg", 0) % 360.0) + 360.0) % 360.0);
                    } else if (pathPts.size() >= 2) {
                        LatLng a = pathPts.get(0), b = pathPts.get(1);
                        double dLon = Math.toRadians(b.longitude - a.longitude);
                        double latR = Math.toRadians(a.latitude);
                        double y = Math.sin(dLon) * Math.cos(Math.toRadians(b.latitude));
                        double x = Math.cos(latR) * Math.sin(Math.toRadians(b.latitude))
                                - Math.sin(latR) * Math.cos(Math.toRadians(b.latitude)) * Math.cos(dLon);
                        aheadBearing = (float) ((Math.toDegrees(Math.atan2(y, x)) + 360f) % 360f);
                    }
                } catch (Throwable ignored) {}
                startGuideTransition(navKey, me.optDouble("lat", 0), me.optDouble("lng", 0),
                        aheadBearing, o.optDouble("zoom", 17));
            }
        } else if (changed) {
            /* 规划态全貌：JS 已算好避让顶部/底部浮层的 center + zoom，直接落位；
               没有传就回退路线 bounds 全览 */
            JSONObject center = o.optJSONObject("center");
            if (center != null && valid(center.optDouble("lat", 0), center.optDouble("lng", 0))) {
                float z = (float) Math.max(9.0, Math.min(17.5, o.optDouble("zoom", 15)));
                try {
                    map.moveCamera(CameraUpdateFactory.newLatLngZoom(
                            new LatLng(center.optDouble("lat", 0), center.optDouble("lng", 0)), z));
                } catch (Throwable ignored) {}
            } else {
                fitRouteOnUi();
            }
        }
    }

    /** 导航跟随：镜头锁在当前位置、按路线前方方位旋转（高德导航风格：路线放大朝上） */
    private void applyFollowCamera(JSONObject o, LatLng mp, float targetDeg) {
        try {
            CameraPosition cp = map.getCameraPosition();
            float curBearing = cp != null ? cp.bearing : 0f;
            float delta = targetDeg - curBearing;
            while (delta > 180f) delta -= 360f;
            while (delta < -180f) delta += 360f;
            float bearing = curBearing + delta * 0.35f;
            float zoom = (float) Math.max(17.5, Math.min(19.0, o.optDouble("zoom", 17)));
            map.moveCamera(CameraUpdateFactory.newCameraPosition(
                    new CameraPosition(mp, zoom, 0f, bearing)));
        } catch (Throwable ignored) {}
    }

    /** 注册朝向传感器：加速度计+磁力计旋转矩阵（TYPE_ORIENTATION 已废弃，
     *  新机型上给的是虚拟合成值，经常偏差十几度甚至几十度，不用它）。 */
    private void startOrientationSensor() {
        if (sensorManager != null) return;
        try {
            sensorManager = (SensorManager) activity.getSystemService(android.content.Context.SENSOR_SERVICE);
            if (sensorManager == null) return;
            rotVecSensor = sensorManager.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR);
            if (rotVecSensor == null) {
                /* 极老机型没有旋转向量：退回加速度计+磁力计 */
                Sensor a = sensorManager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER);
                Sensor m = sensorManager.getDefaultSensor(Sensor.TYPE_MAGNETIC_FIELD);
                if (a != null && m != null) {
                    sensorManager.registerListener(orientationListener, a, SensorManager.SENSOR_DELAY_GAME);
                    sensorManager.registerListener(orientationListener, m, SensorManager.SENSOR_DELAY_GAME);
                }
            } else {
                sensorManager.registerListener(orientationListener, rotVecSensor, SensorManager.SENSOR_DELAY_GAME);
            }
        } catch (Throwable ignored) {}
    }

    private void stopOrientationSensor() {
        try {
            if (sensorManager != null && orientationListener != null) {
                sensorManager.unregisterListener(orientationListener);
            }
        } catch (Throwable ignored) {}
        sensorManager = null; rotVecSensor = null;
        sensorHeadingDeg = -1f; headingInit = false;
    }

    private final SensorEventListener orientationListener = new SensorEventListener() {
        private long lastEmit = 0;
        @Override public void onSensorChanged(SensorEvent ev) {
            if (ev == null || ev.values == null || map == null) return;
            try {
                float az = -1f;
                boolean hasAz = false;
                if (ev.sensor.getType() == Sensor.TYPE_ROTATION_VECTOR) {
                    /* 旋转向量（陀螺+加速+磁融合）：转 90° 也不会跳，走路平滑。
                       不 remap：getOrientation 的 azimuth 就是设备 Y 轴（手机顶部）的水平指向，
                       直接就是手机朝向；之前用 (AXIS_Y, AXIS_MINUS_X) 取到的是手机左侧方向，
                       和真实朝向差 90°，箭头自然对不上。 */
                    SensorManager.getRotationMatrixFromVector(rotVecMatrix, ev.values);
                    SensorManager.getOrientation(rotVecMatrix, rotVecVals);
                    az = (float) Math.toDegrees(rotVecVals[0]);
                    hasAz = true;
                } else {
                    /* 老机型回退：加速+磁各自缓存，两个都到了才算一次 */
                    if (ev.sensor.getType() == Sensor.TYPE_ACCELEROMETER) {
                        lastAccel = ev.values.clone();
                    } else if (ev.sensor.getType() == Sensor.TYPE_MAGNETIC_FIELD) {
                        lastMag = ev.values.clone();
                        if (lastAccel != null) {
                            float[] r = new float[9];
                            if (SensorManager.getRotationMatrix(r, null, lastAccel, lastMag)) {
                                float[] ori = new float[3];
                                SensorManager.getOrientation(r, ori);
                                az = (float) Math.toDegrees(ori[0]);
                                hasAz = true;
                            }
                        }
                    }
                    if (!hasAz) return;
                    long now2 = android.os.SystemClock.elapsedRealtime();
                    if (now2 - lastEmit < 100) return;
                    lastEmit = now2;
                    applyHeading((az + 360f) % 360f);
                    return;
                }
                /* 之前用 az<0 当「未取到」哨兵，把 180°~360°（西到北）的朝向全丢了 →
                   箭头在那半圈里不转/卡住。改用 hasAz 判断。 */
                if (!hasAz) return;
                /* 节流 100ms：事件几十毫秒一帧，UI 转太快反而视觉乱跳 */
                long now = android.os.SystemClock.elapsedRealtime();
                if (now - lastEmit < 100) return;
                lastEmit = now;
                applyHeading((az + 360f) % 360f);
            } catch (Throwable ignored) {}
        }
        @Override public void onAccuracyChanged(Sensor sensor, int accuracy) {}
    };

    private int meIconBucket(float deg) {
        float n = ((deg % 360f) + 360f) % 360f;
        return ((int) Math.round(n / 3f)) % 120;
    }

    /** 静默更新定位箭头：角度变化不足一个 3° 档位就不 setIcon，避免闪烁 */
    private void updateNavMeIcon(float deg) {
        if (navMeMarker == null) return;
        int bucket = meIconBucket(deg);
        if (bucket == lastMeIconBucket) return;
        lastMeIconBucket = bucket;
        try { navMeMarker.setIcon(loadLocArrowIcon(bucket * 3f, navMeIconDpSize)); } catch (Throwable ignored) {}
    }

    /** 镜头方位变化后重算定位图标的屏幕角（真北方位 - 镜头bearing） */
    private void refreshMeIconByCamera() {
        if (navMeMarker == null || map == null) return;
        long now = android.os.SystemClock.elapsedRealtime();
        if (now - lastMeIconRefreshAt < 120) return;
        lastMeIconRefreshAt = now;
        float camB = 0f;
        try {
            if (map.getCameraPosition() != null) camB = map.getCameraPosition().bearing;
        } catch (Throwable ignored) {}
        if (!headingInit) return;   /* 还没有真北方位，不乱转 */
        float screen = (lastMeHeading - camB + 360f) % 360f;
        updateNavMeIcon(screen);
    }

    /** 航向低通滤波（防罗盘抖动）→ 旋转定位图标 */
    private void applyHeading(float newBearing) {
        if (!headingInit) { headingInit = true; lastMeHeading = newBearing; }
        float delta = newBearing - lastMeHeading;
        while (delta > 180f) delta -= 360f;
        while (delta < -180f) delta += 360f;
        float filtered = (Math.abs(delta) < 15f) ? (lastMeHeading + delta * 0.35f) : newBearing;
        if (filtered < 0) filtered += 360f;
        lastMeHeading = filtered;
        /* 屏幕角 = 真北方位 - 镜头方位（顺时针度量）。
           镜头 bearing=90（屏幕上方指向真东）时，手机指北 H=0 → 屏幕角 = -90：
           指北在屏幕正上方偏左 90°，对。
           图标按屏幕角**预旋转进位图**，marker 自身不再旋转（setRotateAngle 语义
           在不同高德版本里正负号不一致，预旋转是确定的）。 */
        float mapBearing = 0f;
        try {
            if (map != null && map.getCameraPosition() != null) {
                mapBearing = map.getCameraPosition().bearing;
            }
        } catch (Throwable ignored) {}
        sensorHeadingDeg = (filtered - mapBearing + 360f) % 360f;
        updateNavMeIcon(sensorHeadingDeg);
    }

    /**
     * 开始导航过渡动画（NavActivity 同款两段）：
     * ① 当前位置 15 级正北停 300ms → 800ms 飞到蓝点 17.5 级
     * ② 停 200ms → 1000ms 转到路线前方 bearing + 推近 zoom
     * 期间 follow 增量更新跳过 moveCamera，避免和动画打架。
     */
    private void startGuideTransition(String navKey, double lat, double lng, float aheadBearing, double zoom) {
        if (map == null) return;
        transitionDoneKey = navKey;
        cameraTransitionRunning = true;
        final double fLat = lat, fLng = lng;
        try { map.moveCamera(CameraUpdateFactory.newLatLngZoom(new LatLng(fLat, fLng), 15f)); } catch (Throwable ignored) {}
        uiHandler.postDelayed(new Runnable() {
            @Override public void run() {
                if (map == null) { cameraTransitionRunning = false; return; }
                try {
                    map.animateCamera(CameraUpdateFactory.newLatLngZoom(new LatLng(fLat, fLng), 17.5f), 800,
                        new AMap.CancelableCallback() {
                            @Override public void onFinish() {
                                uiHandler.postDelayed(new Runnable() {
                                    @Override public void run() { secondStage(fLat, fLng, aheadBearing, zoom); }
                                }, 200);
                            }
                            @Override public void onCancel() { cameraTransitionRunning = false; }
                        });
                } catch (Throwable e) { secondStage(fLat, fLng, aheadBearing, zoom); }
            }
        }, 300);
    }

    private void secondStage(double lat, double lng, float aheadBearing, double zoom) {
        if (map == null) { cameraTransitionRunning = false; return; }
        try {
            float curBearing = map.getCameraPosition() != null ? map.getCameraPosition().bearing : 0f;
            float bearing = aheadBearing >= 0 ? aheadBearing : curBearing;
            float z = (float) Math.max(17.5, Math.min(19.0, zoom > 0 ? zoom : 17.5));
            /* 高德导航同款：镜头放大到当前位置，并转到路线前进方向（路线朝上） */
            CameraPosition cp = new CameraPosition(new LatLng(lat, lng), z, 0f, bearing);
            map.animateCamera(CameraUpdateFactory.newCameraPosition(cp), 1000,
                new AMap.CancelableCallback() {
                    @Override public void onFinish() { cameraTransitionRunning = false; }
                    @Override public void onCancel() { cameraTransitionRunning = false; }
                });
        } catch (Throwable e) {
            cameraTransitionRunning = false;
        }
    }

    /* 定位图标：assets 的 loc-arrow.png（蓝箭头 + 浅蓝圆盘），整体随朝向旋转 */
    private BitmapDescriptor navMeBitmap(float deg) {
        Bitmap bmp = null;
        try {
            java.io.InputStream in = activity.getAssets().open("nav-icons/loc-arrow.png");
            Bitmap raw = BitmapFactory.decodeStream(in);
            try { in.close(); } catch (Throwable ignored) {}
            if (raw != null) {
                int side = Math.round(dp(46));
                Bitmap scaled = Bitmap.createScaledBitmap(raw, side, side, true);
                Matrix m = new Matrix();
                m.setRotate(deg, side / 2f, side / 2f);
                bmp = Bitmap.createBitmap(scaled, 0, 0, side, side, m, true);
            }
        } catch (Throwable ignored) {}
        if (bmp == null) {
            /* 图标缺失兜底：白圈蓝点 */
            int size = Math.round(dp(24));
            bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
            Canvas c = new Canvas(bmp);
            Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
            p.setColor(Color.WHITE);
            c.drawCircle(size / 2f, size / 2f, dp(12), p);
            p.setColor(0xFF007DFF);
            c.drawCircle(size / 2f, size / 2f, dp(9), p);
        }
        return BitmapDescriptorFactory.fromBitmap(bmp);
    }

    /** 从 assets 读 loc-arrow.png 生成定位图标；deg 为朝向（0=北）。 */
    private BitmapDescriptor loadLocArrowIcon(float deg) { return loadLocArrowIcon(deg, 34f); }

    /** 定位图标：按屏幕角预旋转（顺时针为正，与 Matrix.setRotate 一致），按 3° 档位缓存。 */
    private BitmapDescriptor loadLocArrowIcon(float deg, float dpSize) {
        float norm = ((deg % 360f) + 360f) % 360f;
        int bucket = ((int) Math.round(norm / 3f)) % 120;
        float bucketDeg = bucket * 3f;
        String key = Math.round(dpSize) + ":" + bucket;
        BitmapDescriptor cached = locArrowCache.get(key);
        if (cached != null) return cached;
        try {
            if (locArrowRaw == null) {
                java.io.InputStream in = activity.getAssets().open("nav-icons/loc-arrow.png");
                locArrowRaw = BitmapFactory.decodeStream(in);
                try { in.close(); } catch (Throwable ignored) {}
            }
            if (locArrowRaw != null) {
                int side = Math.round(dp(dpSize));
                Bitmap scaled = Bitmap.createScaledBitmap(locArrowRaw, side, side, true);
                Matrix m = new Matrix();
                m.setRotate(bucketDeg, side / 2f, side / 2f);
                BitmapDescriptor d = BitmapDescriptorFactory.fromBitmap(
                        Bitmap.createBitmap(scaled, 0, 0, side, side, m, true));
                if (locArrowCache.size() > 160) locArrowCache.clear();
                locArrowCache.put(key, d);
                return d;
            }
        } catch (Throwable ignored) {}
        return BitmapDescriptorFactory.fromBitmap(
                circleBitmap(Math.round(dp(6)), Color.WHITE, 0xFF2F8CFF, dp(2f)));
    }

    private void applyData(String json) {
        if (failed) return;
        ensureViews();
        if (failed || map == null) return;
        if (touchActive || cameraMoving) {
            pendingData = json;
            return;
        }
        try {
            JSONObject o = new JSONObject(json);
            if (o.optBoolean("navMode", false)) {
                applyNavData(o);
                return;
            }
            boolean mini = o.optBoolean("mini", false);
            String lineKey = o.optString("lineKey", "");
            String selectedKey = o.optString("selectedKey", "");
            JSONArray stations = o.optJSONArray("stations");
            JSONArray buses = o.optJSONArray("buses");
            JSONArray trafficSpans = o.optJSONArray("trafficSpans");
            JSONObject selected = o.optJSONObject("selected");
            JSONObject nearest = o.optJSONObject("nearest");
            JSONObject fix = o.optJSONObject("fix");

            map.clear();
            navMeMarker = null;
            lastMeIconBucket = -1;
            if (!lineKey.equals(lastLineKey)) {
                /* 切线路释放上一条线的站名位图（旧 marker 已被 map.clear 移除） */
                clearStationLabelCache(true);
            }
            stationLabelsShown = -1;
            stationLabelMarkers.clear();
            routeBounds = null;
            firstPoint = null;
            focusPoint = null;
            selectedPoint = null;
            routeCount = 0;

            List<LatLng> pts = new ArrayList<>();
            List<Integer> ptOrders = new ArrayList<>();
            List<String> ptNames = new ArrayList<>();
            LatLngBounds.Builder bounds = new LatLngBounds.Builder();
            if (stations != null) {
                for (int i = 0; i < stations.length(); i++) {
                    JSONObject st = stations.optJSONObject(i);
                    if (st == null) continue;
                    double lat = st.optDouble("lat", 0);
                    double lng = st.optDouble("lng", 0);
                    if (!valid(lat, lng)) continue;
                    LatLng ll = new LatLng(lat, lng);
                    pts.add(ll);
                    ptOrders.add(st.optInt("order", -1));
                    ptNames.add(st.optString("name", ""));
                    bounds.include(ll);
                    routeCount++;
                    if (firstPoint == null) firstPoint = ll;
                }
            }
            if (pts.size() >= 2) {
                routeBounds = bounds.build();
            } else if (pts.size() == 1) {
                routeBounds = null;
            }
            /* 道路几何：优先用 jxPath/高德公交线返回的沿路点串；还在加载时先不画",
               避免站点直线连起来出现「不在路上」的斜线；加载失败才退回站点连线。 */
            JSONArray pathArr = o.optJSONArray("path");
            List<LatLng> pathPts = new ArrayList<>();
            if (pathArr != null) {
                for (int i = 0; i < pathArr.length(); i++) {
                    JSONObject p = pathArr.optJSONObject(i);
                    if (p == null) continue;
                    double lat = p.optDouble("lat", 0);
                    double lng = p.optDouble("lng", 0);
                    if (valid(lat, lng)) pathPts.add(new LatLng(lat, lng));
                }
            }
            boolean pathPending = o.optBoolean("pathPending", false);
            List<LatLng> linePts = pathPts.size() >= 2 ? pathPts
                    : (pathPending ? new ArrayList<LatLng>() : pts);
            JSONObject selBusObj = null;
            if (buses != null) {
                for (int bi = 0; bi < buses.length(); bi++) {
                    JSONObject bb = buses.optJSONObject(bi);
                    if (bb == null || !bb.optBoolean("on", false)) continue;
                    double blat = bb.optDouble("lat", 0), blng = bb.optDouble("lng", 0);
                    if (valid(blat, blng)) { selBusObj = bb; break; }
                }
            }
            String selBusId = selBusObj != null
                    ? selBusObj.optString("busId", selBusObj.optString("plate", "")) : "";
            boolean busSelChanged = !selBusId.equals(lastSelBusId);
            lastSelBusId = selBusId;
            LatLng selBusPoint = selBusObj != null
                    ? new LatLng(selBusObj.optDouble("lat", 0), selBusObj.optDouble("lng", 0)) : null;
            int selBusOrder = selBusObj != null ? selBusObj.optInt("order", -1) : -1;
            if (linePts.size() >= 2) {
                /* 选中车辆已驶过的线路段（从起点到车辆最近点）画灰，未驶过段保持绿色 */
                int splitIdx = -1;
                if (selBusPoint != null) {
                    splitIdx = nearestPointIndex(linePts, selBusPoint);
                }
                map.addPolyline(new PolylineOptions().addAll(linePts)
                        .width(dp(8)).color(0xE6FFFFFF).zIndex(2));
                if (trafficSpans != null && trafficSpans.length() > 0) {
                    map.addPolyline(new PolylineOptions().addAll(linePts)
                            .width(dp(5)).color(0xFF9AA7B5).zIndex(3));
                    drawTrafficSpans(trafficSpans);
                } else if (splitIdx > 0 && splitIdx < linePts.size()) {
                    List<LatLng> passedPts = new ArrayList<>(linePts.subList(0, splitIdx + 1));
                    List<LatLng> remainPts = new ArrayList<>(linePts.subList(splitIdx, linePts.size()));
                    if (passedPts.size() >= 2) {
                        map.addPolyline(new PolylineOptions().addAll(passedPts)
                                .width(dp(5)).color(0xFF9AA7B5).zIndex(3));
                    }
                    if (remainPts.size() >= 2) {
                        map.addPolyline(new PolylineOptions().addAll(remainPts)
                                .width(dp(5)).color(0xFF18A058).zIndex(3));
                    }
                } else {
                    /* 未选车辆或车辆在最起点：整条线路仍为绿色 */
                    map.addPolyline(new PolylineOptions().addAll(linePts)
                            .width(dp(5)).color(0xFF18A058).zIndex(3));
                }
            }

            /* 站点小圆点 */
            for (int i = 0; i < pts.size(); i++) {
                boolean passedDot = selBusPoint != null && selBusOrder > 0 &&
                        i < ptOrders.size() && ptOrders.get(i) > 0 && ptOrders.get(i) < selBusOrder;
                map.addMarker(new MarkerOptions().position(pts.get(i))
                        .icon(passedDot && dotIconPassed != null ? dotIconPassed : dotIcon)
                        .anchor(0.5f, 0.5f).zIndex(4));
                /* 大地图给每个站点标站名（标签位图顶部留白，文字落在圆点下方） */
                String stName = i < ptNames.size() ? ptNames.get(i) : "";
                if (stName != null && !stName.trim().isEmpty()) {
                    BitmapDescriptor labelIcon = stationLabelIcon(stName.trim(), passedDot);
                    if (labelIcon != null) {
                        Marker labelMarker = map.addMarker(new MarkerOptions().position(pts.get(i)).icon(labelIcon)
                                .anchor(0.5f, 0f).zIndex(3));
                        if (labelMarker != null) stationLabelMarkers.add(labelMarker);
                    }
                }
            }
            try {
                CameraPosition cp = map.getCameraPosition();
                updateStationLabelsVisibility(cp != null ? cp.zoom : 0f);
            } catch (Throwable ignored) {}
            if (pts.size() >= 2) {
                map.addMarker(new MarkerOptions().position(pts.get(0))
                        .icon(startIcon).anchor(0.5f, 0.5f).title("起点").zIndex(6));
                map.addMarker(new MarkerOptions().position(pts.get(pts.size() - 1))
                        .icon(endIcon).anchor(0.5f, 0.5f).title("终点").zIndex(6));
            }

            /* 车辆：选中/最近的蓝底车标；focusPoint 给「车辆位置」按钮用 */
            if (buses != null) {
                for (int i = 0; i < buses.length(); i++) {
                    JSONObject b = buses.optJSONObject(i);
                    if (b == null) continue;
                    double lat = b.optDouble("lat", 0);
                    double lng = b.optDouble("lng", 0);
                    if (!valid(lat, lng)) continue;
                    LatLng ll = new LatLng(lat, lng);
                    String plate = b.optString("plate", "");
                    String busId = b.optString("busId", "");
                    if (busId.isEmpty()) busId = plate;
                    boolean on = b.optBoolean("on", false);
                    boolean flip = b.optBoolean("flip", false);
                    boolean hasSelBus = selBusObj != null;
                    boolean dim = hasSelBus && !on;
                    BitmapDescriptor bIcon;
                    if (flip) {
                        if (dim && busIconRightDim != null) bIcon = busIconRightDim;
                        else if (busIconRight != null) bIcon = busIconRight;
                        else bIcon = (dim && busIconDim != null) ? busIconDim : busIcon;
                    } else {
                        if (dim && busIconLeftDim != null) bIcon = busIconLeftDim;
                        else if (busIconLeft != null) bIcon = busIconLeft;
                        else bIcon = (dim && busIconDim != null) ? busIconDim : busIcon;
                    }
                    Marker busMarker = map.addMarker(new MarkerOptions().position(ll).icon(bIcon)
                            .anchor(0.5f, 0.5f).title(plate).zIndex(on ? 9 : 8));
                    if (busMarker != null) {
                        try { busMarker.setObject("bus:" + busId); } catch (Throwable ignored) {}
                        try {
                            /* JS 算的是 CSS 顺时针角；高德 Marker 的旋转方向相反，这里取负 */
                            float deg = -(float) b.optDouble("deg", 0);
                            deg = ((deg % 360f) + 360f) % 360f;
                            busMarker.setRotateAngle(deg);
                        } catch (Throwable ignored) {}
                    }
                    if (on || focusPoint == null) focusPoint = ll;
                }
            }

            if (selected != null) {
                double lat = selected.optDouble("lat", 0);
                double lng = selected.optDouble("lng", 0);
                if (valid(lat, lng)) {
                    selectedPoint = new LatLng(lat, lng);
                    String name = selected.optString("name", "当前站");
                    Marker m = map.addMarker(new MarkerOptions().position(selectedPoint)
                            .icon(selIcon).anchor(0.5f, 0.5f).title(name).zIndex(12));
                    if (m != null) {
                        m.setSnippet("当前站");
                        m.showInfoWindow();
                    }
                }
            }
            if (nearest != null) {
                double lat = nearest.optDouble("lat", 0);
                double lng = nearest.optDouble("lng", 0);
                if (valid(lat, lng)) {
                    LatLng nl = new LatLng(lat, lng);
                    boolean sameAsSelected = selectedPoint != null &&
                            Math.abs(nl.latitude - selectedPoint.latitude) < 1e-6 &&
                            Math.abs(nl.longitude - selectedPoint.longitude) < 1e-6;
                    if (!sameAsSelected) {
                        map.addMarker(new MarkerOptions().position(nl).icon(nearIcon)
                                .anchor(0.5f, 0.5f).title("离我最近").zIndex(10));
                    }
                }
            }
            if (fix != null) {
                double lat = fix.optDouble("lat", 0);
                double lng = fix.optDouble("lng", 0);
                if (valid(lat, lng)) {
                    float camB = 0f;
                    try {
                        if (map.getCameraPosition() != null) camB = map.getCameraPosition().bearing;
                    } catch (Throwable ignored) {}
                    float meDeg = sensorHeadingDeg >= 0 ? sensorHeadingDeg
                            : (float) (((fix.optDouble("deg", 0) - camB) % 360d + 360d) % 360d);
                    navMeIconDpSize = 34f;
                    lastMeIconBucket = meIconBucket(meDeg);
                    navMeMarker = map.addMarker(new MarkerOptions().position(new LatLng(lat, lng))
                            .icon(loadLocArrowIcon(meDeg, navMeIconDpSize))
                            .anchor(0.5f, 0.5f).title("我的位置").zIndex(7));
                    startOrientationSensor();
                }
            } else {
                /* 当前离线地图没有定位标，不需要继续占用方向传感器 */
                stopOrientationSensor();
            }

            boolean lineChanged = !lineKey.equals(lastLineKey);
            boolean selectedChanged = !selectedKey.equals(lastSelectedKey);
            boolean modeChanged = mini != lastMiniMode;
            lastLineKey = lineKey;
            lastSelectedKey = selectedKey;
            lastMiniMode = mini;
            miniMode = mini;
            boolean pathModeChanged = (pathPending != lastPathPending);
            lastPathPending = pathPending;
            if (mini) {
                /* 详情页小地图固定全路线全览：不进站聚焦、不跟随选中车辆，切回小地图立即重新适配 */
                if (lineChanged || modeChanged) fitRouteOnUi(true);
                if (lineChanged || modeChanged || selectedChanged || pathModeChanged || busSelChanged) scheduleMiniSnapshot();
            } else if (lineChanged) {
                fitRouteOnUi(false);
            } else if (selectedChanged && selectedPoint != null) {
                focusOn(selectedPoint);
            }
        } catch (Throwable e) {
            Log.w(TAG, "地图数据解析失败", e);
        }
    }

    /* ================= 小地图固定全路线：原生 3D 渲染后截图传回网页显示 =================
       网页里用 <img> 跟着滚动，彻底避免原生 View 与 WebView 滚动不同步造成的晃动。 */
    private void scheduleMiniSnapshot() {
        if (!miniMode || map == null || mapView == null) return;
        final int token = ++miniSnapshotToken;
        mapView.postDelayed(new Runnable() {
            @Override public void run() {
                if (token != miniSnapshotToken || !miniMode || map == null || mapView == null) return;
                if (mapView.getWidth() <= 0 || mapView.getHeight() <= 0 ||
                        (expectedMapWPx > 0 && (Math.abs(mapView.getWidth() - expectedMapWPx) > 1 ||
                                Math.abs(mapView.getHeight() - expectedMapHPx) > 1))) {
                    mapView.postDelayed(this, 90);
                    return;
                }
                try {
                    map.getMapScreenShot(new AMap.OnMapScreenShotListener() {
                        @Override public void onMapScreenShot(Bitmap bitmap) {
                            sendMiniSnapshot(bitmap, token);
                        }
                        @Override public void onMapScreenShot(Bitmap bitmap, int status) {
                            sendMiniSnapshot(bitmap, token);
                        }
                    });
                } catch (Throwable ignored) {}
            }
        }, 420);
    }

    private void sendMiniSnapshot(Bitmap bitmap, int token) {
        if (bitmap == null || token != miniSnapshotToken || !miniMode) return;
        if (miniSnapshotDone == token) return;
        miniSnapshotDone = token;
        try {
            int w = bitmap.getWidth(), h = bitmap.getHeight();
            if (w <= 0 || h <= 0) return;
            Bitmap out = bitmap;
            int maxW = 720;
            if (w > maxW) {
                int nh = Math.max(1, Math.round(h * (maxW / (float) w)));
                out = Bitmap.createScaledBitmap(bitmap, maxW, nh, true);
            }
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            out.compress(Bitmap.CompressFormat.JPEG, 76, bos);
            String b64 = android.util.Base64.encodeToString(bos.toByteArray(), android.util.Base64.NO_WRAP);
            if (out != bitmap) { try { out.recycle(); } catch (Throwable ignored) {} }
            activity.pushMiniMapSnapshot(b64);
        } catch (Throwable ignored) {}
    }

    private void fitRouteOnUi() { fitRouteOnUi(false); }
    private void fitRouteOnUi(final boolean forceOverview) {
        if (map == null || mapView == null) return;
        if (forceOverview) pendingFocus = null;
        mapView.post(new Runnable() {
            @Override public void run() {
                if (map == null || mapView == null) return;
                if (!forceOverview && pendingFocus != null) { applyPendingFocusOnUi(); return; }
                /* 页面刚把占位矩形传过来时 MapView 可能还没完成布局（尤其从全屏预热直接切成小地图），
                   必须等到 MapView 真正变成当前地图尺寸再按它算全览，否则会按旧全屏宽高算成放大视角 */
                if (mapView.getWidth() <= 0 || mapView.getHeight() <= 0 ||
                        (expectedMapWPx > 0 && (Math.abs(mapView.getWidth() - expectedMapWPx) > 1 ||
                                Math.abs(mapView.getHeight() - expectedMapHPx) > 1))) {
                    mapView.postDelayed(this, 80);
                    return;
                }
                try {
                    if (routeBounds != null && routeCount > 1) {
                        map.moveCamera(CameraUpdateFactory.newLatLngBounds(routeBounds, Math.round(dp(34))));
                    } else if (firstPoint != null) {
                        map.moveCamera(CameraUpdateFactory.newLatLngZoom(firstPoint, 15f));
                    }
                } catch (Throwable e) {
                    try {
                        if (firstPoint != null) map.moveCamera(CameraUpdateFactory.newLatLngZoom(firstPoint, 14f));
                    } catch (Throwable ignored) {}
                }
            }
        });
    }

    private void focusVehicleOnUi() {
        if (map == null || mapView == null) return;
        mapView.post(new Runnable() {
            @Override public void run() {
                if (map == null) return;
                LatLng target = focusPoint != null ? focusPoint : selectedPoint;
                if (target == null) target = firstPoint;
                if (target == null) return;
                try {
                    float z = 15f;
                    CameraPosition cp = map.getCameraPosition();
                    if (cp != null && cp.zoom > z) z = cp.zoom;
                    map.animateCamera(CameraUpdateFactory.newLatLngZoom(target, z));
                } catch (Throwable ignored) {}
            }
        });
    }

    private void focusOn(final LatLng target) {
        if (map == null || mapView == null || target == null) return;
        mapView.post(new Runnable() {
            @Override public void run() {
                if (map == null || mapView == null) return;
                if (mapView.getWidth() <= 0 || mapView.getHeight() <= 0) {
                    mapView.postDelayed(this, 80);
                    return;
                }
                try {
                    float z = 15f;
                    CameraPosition cp = map.getCameraPosition();
                    if (cp != null && cp.zoom > z) z = cp.zoom;
                    map.animateCamera(CameraUpdateFactory.newLatLngZoom(target, z));
                } catch (Throwable ignored) {}
            }
        });
    }

    private void makeIcons() {
        dotIcon = BitmapDescriptorFactory.fromBitmap(circleBitmap(Math.round(dp(5)), Color.WHITE, 0xFF1AA260, dp(1.5f)));
        dotIconPassed = BitmapDescriptorFactory.fromBitmap(circleBitmap(Math.round(dp(5)), Color.WHITE, 0xFF9AA7B5, dp(1.5f)));
        nearIcon = BitmapDescriptorFactory.fromBitmap(circleBitmap(Math.round(dp(7)), Color.WHITE, 0xFF2F8CFF, dp(2f)));
        selIcon = BitmapDescriptorFactory.fromBitmap(selectedBitmap(Math.round(dp(13))));
        Bitmap fallbackBus = busBitmap(Math.round(dp(14)));
        busIcon = BitmapDescriptorFactory.fromBitmap(fallbackBus);
        busIconDim = BitmapDescriptorFactory.fromBitmap(dimBitmap(fallbackBus, 0.42f));
        /* 大地图车标：彩色侧视公交图片（车头朝左原图 + 水平镜像朝右版本），按行驶方向旋转 */
        try {
            InputStream in = activity.getAssets().open("nav-icons/bus-map.png");
            Bitmap raw = BitmapFactory.decodeStream(in);
            try { in.close(); } catch (Throwable ignored) {}
            if (raw != null) {
                int bw = Math.max(2, Math.round(dp(44)));
                int bh = Math.max(2, Math.round(dp(15)));
                Bitmap scaled = Bitmap.createScaledBitmap(raw, bw, bh, true);
                busIconLeft = BitmapDescriptorFactory.fromBitmap(scaled);
                busIconLeftDim = BitmapDescriptorFactory.fromBitmap(dimBitmap(scaled, 0.42f));
                Matrix mirror = new Matrix();
                mirror.setScale(-1f, 1f);
                Bitmap flipped = Bitmap.createBitmap(scaled, 0, 0, bw, bh, mirror, true);
                busIconRight = BitmapDescriptorFactory.fromBitmap(flipped);
                busIconRightDim = BitmapDescriptorFactory.fromBitmap(dimBitmap(flipped, 0.42f));
            }
        } catch (Throwable e) {
            Log.w(TAG, "大地图公交车图标加载失败，退回圆标", e);
        }
        /* 定位图标：蓝箭头 + 浅蓝圆盘（loc-arrow.png），默认朝北 */
        userIcon = loadLocArrowIcon(0f);
        startIcon = BitmapDescriptorFactory.fromBitmap(endBitmap(Math.round(dp(10)), "起", 0xFF1AA260));
        endIcon = BitmapDescriptorFactory.fromBitmap(endBitmap(Math.round(dp(10)), "终", 0xFFE05656));
    }

    /** 缩小时隐藏全部站名，放大到一定级别后才显示。 */
    private void updateStationLabelsVisibility(float zoom) {
        boolean show = zoom >= STATION_LABEL_MIN_ZOOM;
        int state = show ? 1 : 0;
        if (stationLabelsShown == state) return;
        stationLabelsShown = state;
        for (int i = 0; i < stationLabelMarkers.size(); i++) {
            Marker m = stationLabelMarkers.get(i);
            if (m == null) continue;
            try { m.setVisible(show); } catch (Throwable ignored) {}
        }
    }

    private void clearStationLabelCache(boolean recycle) {
        try {
            if (recycle) {
                for (BitmapDescriptor d : stationLabelCache.values()) {
                    if (d == null) continue;
                    try { d.recycle(); } catch (Throwable ignored) {}
                }
            }
        } catch (Throwable ignored) {}
        try { stationLabelCache.clear(); } catch (Throwable ignored) {}
    }

    private BitmapDescriptor stationLabelIcon(String name, boolean passed) {
        String key = (passed ? "p|" : "n|") + name;
        BitmapDescriptor cached = stationLabelCache.get(key);
        if (cached != null) return cached;
        Bitmap bmp = stationLabelBitmap(name, passed ? 0xFF9AA7B5 : 0xFF1A7F4B);
        if (bmp == null) return null;
        BitmapDescriptor d = BitmapDescriptorFactory.fromBitmap(bmp);
        if (stationLabelCache.size() > 400) stationLabelCache.clear();
        stationLabelCache.put(key, d);
        return d;
    }

    private Bitmap stationLabelBitmap(String text, int color) {
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setTextSize(dp(11f));
        p.setTypeface(Typeface.DEFAULT_BOLD);
        p.setTextAlign(Paint.Align.CENTER);
        float tw = p.measureText(text);
        Paint.FontMetrics fm = p.getFontMetrics();
        int padX = Math.round(dp(4));
        int padTop = Math.round(dp(10));
        int padBottom = Math.round(dp(2));
        int w = Math.max(2, (int) Math.ceil(tw + padX * 2));
        int h = Math.max(2, (int) Math.ceil(fm.descent - fm.ascent + padTop + padBottom));
        Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(bmp);
        Paint outline = new Paint(p);
        outline.setStyle(Paint.Style.STROKE);
        outline.setStrokeWidth(dp(2.4f));
        outline.setColor(Color.WHITE);
        float baseline = padTop - fm.ascent;
        c.drawText(text, w / 2f, baseline, outline);
        p.setColor(color);
        c.drawText(text, w / 2f, baseline, p);
        return bmp;
    }

    private Bitmap dimBitmap(Bitmap src, float alpha) {
        if (src == null) return null;
        Bitmap b = src.copy(Bitmap.Config.ARGB_8888, true);
        if (b == null) return null;
        b.eraseColor(0);
        Canvas c = new Canvas(b);
        Paint p = new Paint();
        p.setAlpha(Math.round(255f * alpha));
        c.drawBitmap(src, 0, 0, p);
        return b;
    }

    private Bitmap circleBitmap(int radius, int ringColor, int fillColor, float ringWidth) {
        int size = Math.max(2, radius * 2);
        Bitmap bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(bmp);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setColor(ringColor);
        c.drawCircle(radius, radius, radius, p);
        p.setColor(fillColor);
        c.drawCircle(radius, radius, Math.max(1f, radius - ringWidth), p);
        return bmp;
    }

    private Bitmap selectedBitmap(int radius) {
        int size = radius * 2;
        Bitmap bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(bmp);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setColor(Color.WHITE);
        c.drawCircle(radius, radius, radius, p);
        p.setColor(0xFF2F8CFF);
        c.drawCircle(radius, radius, radius - dp(2.2f), p);
        p.setColor(Color.WHITE);
        c.drawCircle(radius, radius, dp(3.2f), p);
        return bmp;
    }

    private Bitmap busBitmap(int radius) {
        int size = radius * 2;
        Bitmap bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(bmp);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setColor(Color.WHITE);
        c.drawCircle(radius, radius, radius, p);
        p.setColor(0xFF2F8CFF);
        c.drawCircle(radius, radius, radius - dp(2f), p);
        p.setColor(Color.WHITE);
        float w = dp(7f), h = dp(8f);
        RectF body = new RectF(radius - w / 2, radius - h / 2, radius + w / 2, radius + h / 2);
        c.drawRoundRect(body, dp(1.5f), dp(1.5f), p);
        p.setColor(0xFF2F8CFF);
        RectF win = new RectF(radius - w / 2 + dp(1f), radius - h / 2 + dp(1f),
                radius + w / 2 - dp(1f), radius - dp(0.5f));
        c.drawRect(win, p);
        return bmp;
    }

    private Bitmap endBitmap(int radius, String text, int color) {
        int size = radius * 2;
        Bitmap bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(bmp);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setColor(Color.WHITE);
        c.drawCircle(radius, radius, radius, p);
        p.setColor(color);
        c.drawCircle(radius, radius, radius - dp(1.4f), p);
        p.setColor(Color.WHITE);
        p.setTextAlign(Paint.Align.CENTER);
        p.setTextSize(radius * 1.05f);
        Paint.FontMetrics fm = p.getFontMetrics();
        float baseline = radius - (fm.ascent + fm.descent) / 2f;
        c.drawText(text, radius, baseline, p);
        return bmp;
    }

    private float dp(float v) { return v * density; }

    private void drawTrafficSpans(JSONArray spans) {
        int[] colors = {0, 0xFF2EA46E, 0xFFF0A020, 0xFFE04B3A, 0xFF9B1C2C};
        for (int i = 0; i < spans.length(); i++) {
            JSONObject span = spans.optJSONObject(i);
            if (span == null) continue;
            int level = span.optInt("tvl", 0);
            JSONArray points = span.optJSONArray("points");
            if (level < 1 || level >= colors.length || points == null) continue;
            List<LatLng> segment = new ArrayList<>();
            for (int j = 0; j < points.length(); j++) {
                JSONObject point = points.optJSONObject(j);
                if (point == null) continue;
                double lat = point.optDouble("lat"), lng = point.optDouble("lng");
                if (valid(lat, lng)) segment.add(new LatLng(lat, lng));
            }
            if (segment.size() >= 2) {
                map.addPolyline(new PolylineOptions().addAll(segment)
                        .width(dp(5)).color(colors[level]).zIndex(3.5f));
            }
        }
    }

    private static boolean valid(double lat, double lng) {
        return !Double.isNaN(lat) && !Double.isNaN(lng) &&
                !Double.isInfinite(lat) && !Double.isInfinite(lng) &&
                !(lat == 0 && lng == 0) && lat >= -85 && lat <= 85 &&
                lng >= -180 && lng <= 180;
    }
}
