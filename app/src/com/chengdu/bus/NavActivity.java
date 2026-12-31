package com.chengdu.bus;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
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
import com.amap.api.maps.CameraUpdateFactory;
import com.amap.api.maps.MapView;
import com.amap.api.maps.MapsInitializer;
import com.amap.api.maps.UiSettings;
import com.amap.api.maps.model.BitmapDescriptorFactory;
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
    private float lastMeHeading = -999f;
    private long lastMeRefreshAt = 0L;
    private Marker meMarker;
    private TextView compassText;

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
            map.setMapType(AMap.MAP_TYPE_NORMAL);
        }

        /* 顶部：返回 + 目的地卡 + 转向提示条 */
        LinearLayout top = new LinearLayout(this);
        top.setOrientation(LinearLayout.VERTICAL);
        top.setPadding(dp(14), dp(14) + statusBarH(), dp(14), 0);
        FrameLayout.LayoutParams topLp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        topLp.gravity = Gravity.TOP;
        root.addView(top, topLp);

        TextView back = new TextView(this);
        back.setText("← 返回");
        back.setTextSize(16);
        back.setTypeface(null, android.graphics.Typeface.BOLD);
        back.setTextColor(0xFF14304D);
        back.setBackgroundColor(0xF2FFFFFF);
        back.setPadding(dp(16), dp(11), dp(16), dp(11));
        LinearLayout.LayoutParams backLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        backLp.bottomMargin = dp(10);
        back.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { finish(); }
        });
        top.addView(back, backLp);

        compassText = new TextView(this);
        compassText.setText("▲");
        compassText.setTextSize(20);
        compassText.setGravity(Gravity.CENTER);
        compassText.setTextColor(0xFFE8453C);
        compassText.setBackgroundColor(0xE6FFFFFF);
        compassText.setPadding(dp(10), dp(8), dp(10), dp(8));
        FrameLayout.LayoutParams compassLp = new FrameLayout.LayoutParams(dp(48), dp(48));
        compassLp.gravity = Gravity.TOP | Gravity.RIGHT;
        compassLp.topMargin = statusBarH() + dp(14);
        compassLp.rightMargin = dp(14);
        compassText.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) {
                /* 点指南针：地图回正北，手机朝向仍由传感器驱动 */
                if (map != null) map.moveCamera(CameraUpdateFactory.changeBearing(0f));
                headingDeg = 0f;
                lastMeHeading = -999f;
                updateCompass();
                refreshMeMarker();
            }
        });
        root.addView(compassText, compassLp);

        TextView destCard = new TextView(this);
        destCard.setText("目的地  " + destLabel);
        destCard.setTextSize(16);
        destCard.setTypeface(null, android.graphics.Typeface.BOLD);
        destCard.setTextColor(0xFF122E4B);
        destCard.setBackgroundColor(0xF5FFFFFF);
        destCard.setPadding(dp(16), dp(13), dp(16), dp(13));
        LinearLayout.LayoutParams destLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        destLp.bottomMargin = dp(10);
        top.addView(destCard, destLp);

        guideBar = new LinearLayout(this);
        guideBar.setBackgroundColor(0xEE12233A);
        guideBar.setPadding(dp(16), dp(13), dp(16), dp(13));
        guideBar.setVisibility(View.GONE);
        guideMainText = new TextView(this);
        guideMainText.setTextSize(20);
        guideMainText.setTypeface(null, android.graphics.Typeface.BOLD);
        guideMainText.setTextColor(Color.WHITE);
        guideSubText = new TextView(this);
        guideSubText.setTextSize(13);
        guideSubText.setTextColor(0xCCFFFFFF);
        LinearLayout gbox = new LinearLayout(this);
        gbox.setOrientation(LinearLayout.VERTICAL);
        gbox.addView(guideMainText);
        gbox.addView(guideSubText);
        guideBar.addView(gbox, new LinearLayout.LayoutParams(0,
                LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        top.addView(guideBar, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        /* 底部：距离/时间 + 开始/结束导航 */
        LinearLayout bottom = new LinearLayout(this);
        bottom.setOrientation(LinearLayout.HORIZONTAL);
        bottom.setGravity(Gravity.CENTER_VERTICAL);
        bottom.setBackgroundColor(0xF5FFFFFF);
        bottom.setPadding(dp(18), dp(16), dp(18), dp(16) + navBarH());
        FrameLayout.LayoutParams botLp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        botLp.gravity = Gravity.BOTTOM;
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
        startBtn.setBackgroundColor(0xFF1677FF);
        startBtn.setPadding(dp(20), dp(12), dp(20), dp(12));
        startBtn.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) {
                if (guiding) stopGuide(); else startGuide();
            }
        });
        bottom.addView(startBtn);

        /* 清掉从前那套 WebView 导航页状态，避免返回后残留高德底图/透明背景 */
        try {
            android.content.SharedPreferences sp = getSharedPreferences("cdbus.nav.cleanup", MODE_PRIVATE);
            sp.edit().putBoolean("requested", true).apply();
        } catch (Throwable ignored) {}
        destNameText = destCard;
        startOrientationSensor();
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
            map.addPolyline(new PolylineOptions().addAll(path)
                    .width(dp(9)).color(0xFF00B4FF).zIndex(3));
            map.addPolyline(new PolylineOptions().addAll(path)
                    .width(dp(3)).color(0x990078FF).zIndex(4));
        }
        meMarker = null;
        if (hasMyLoc) {
            meMarker = map.addMarker(new MarkerOptions().position(new LatLng(myLat, myLng))
                    .icon(BitmapDescriptorFactory.fromBitmap(meBitmap(headingDeg)))
                    .anchor(0.5f, 0.5f).title("我的位置").zIndex(8));
        }
        updateCompass();
        if (destLat != 0 && destLng != 0) {
            map.addMarker(new MarkerOptions().position(new LatLng(destLat, destLng))
                    .icon(BitmapDescriptorFactory.fromBitmap(endBitmap()))
                    .anchor(0.5f, 0.5f).title("终点").zIndex(7));
        }
        if (guiding && hasMyLoc) {
            map.moveCamera(CameraUpdateFactory.newLatLngZoom(new LatLng(myLat, myLng), 18f));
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

    private void paintGuide() {
        if (route == null) return;
        JSONArray steps = route.optJSONArray("steps");
        int idx = currentStepIndex();
        JSONObject st = (steps != null && idx < steps.length()) ? steps.optJSONObject(idx) : null;
        if (guiding) {
            guideBar.setVisibility(View.VISIBLE);
            if (st != null) {
                String ins = safe(st.optString("instruction"));
                guideMainText.setText(ins.replaceAll("步行\\d+米", ""));
                guideSubText.setText("再走 " + st.optInt("distance", 0) + " 米 · " + destLabel);
            } else {
                guideMainText.setText("已到达目的地");
                guideSubText.setText(destLabel);
            }
            startBtn.setText("结束导航");
            startBtn.setBackgroundColor(0xFFFCE8E6);
            startBtn.setTextColor(0xFFB3261E);
        } else {
            guideBar.setVisibility(View.GONE);
            startBtn.setText("开始导航");
            startBtn.setBackgroundColor(0xFF1677FF);
            startBtn.setTextColor(Color.WHITE);
        }
    }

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
        paintGuide();
        drawMap();
        ui.postDelayed(ticker, 3000);
    }

    private void stopGuide() {
        guiding = false;
        ui.removeCallbacks(ticker);
        paintGuide();
        drawMap();
    }

    private final Runnable ticker = new Runnable() {
        @Override public void run() {
            if (!guiding || isFinishing()) return;
            pool.execute(new Runnable() {
                @Override public void run() {
                    double la = 0, ln = 0;
                    try {
                        Locator.Fix fix = Locator.current(NavActivity.this, 2500);
                        if (fix != null) { la = fix.lat; ln = fix.lng; }
                    } catch (Throwable ignored) {}
                    double[] gcj2 = Geo.wgsToGcj(la, ln);
                    final double fLa = gcj2[0], fLn = gcj2[1];
                    ui.post(new Runnable() {
                        @Override public void run() {
                            if (!guiding || isFinishing() || (fLa == 0 && fLn == 0)) return;
                            myLat = fLa; myLng = fLn; hasMyLoc = true;
                            drawMap();
                            ui.postDelayed(ticker, 3000);
                        }
                    });
                }
            });
        }
    };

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
            if (ev == null || ev.values == null) return;
            float az = -1f;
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
                    float[] ori = SensorManager.getOrientation(r, new float[3]);
                    az = (float) Math.toDegrees(ori[0]);
                }
            }
            if (az < 0) return;
            float bearing = (az + 360f) % 360f;
            /* 指南针和定位三角随手机朝向动：地图旋转时也补偿地图方位 */
            float mapBearing = (map != null && map.getCameraPosition() != null)
                    ? map.getCameraPosition().bearing : 0f;
            headingDeg = (bearing - mapBearing + 360f) % 360f;
            updateCompass();
            long now = System.currentTimeMillis();
            float diff = Math.abs(headingDeg - lastMeHeading);
            if (diff > 180f) diff = 360f - diff;
            if (diff >= 2f && now - lastMeRefreshAt >= 60L) {
                lastMeHeading = headingDeg;
                lastMeRefreshAt = now;
                refreshMeMarker();
            }
        }
        @Override public void onAccuracyChanged(Sensor sensor, int accuracy) {}
    };

    private void updateCompass() {
        if (compassText != null) {
            try { compassText.setRotation(headingDeg); } catch (Throwable ignored) {}
        }
    }

    private void refreshMeMarker() {
        if (meMarker == null || isFinishing()) return;
        try { meMarker.setIcon(BitmapDescriptorFactory.fromBitmap(meBitmap(headingDeg))); }
        catch (Throwable ignored) {}
    }

    /** 定位图标：手机朝向蓝色光幕 + 蓝点 + 白色方向三角，整体随 heading 旋转 */
    private android.graphics.Bitmap meBitmap(float heading) {
        int size = dp(220);
        float r = size / 2f;
        android.graphics.Bitmap b = android.graphics.Bitmap.createBitmap(
                size, size, android.graphics.Bitmap.Config.ARGB_8888);
        android.graphics.Canvas c = new android.graphics.Canvas(b);
        android.graphics.Paint p = new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);

        /* 手机朝向光幕：从定位点向前展开的半透明蓝色扇形 */
        c.save();
        c.translate(r, r);
        c.rotate(heading);
        float len = dp(188);
        float halfAng = 32f;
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
        c.restore();

        /* 定位蓝点 */
        p.setColor(Color.WHITE);
        c.drawCircle(r, r, dp(13), p);
        p.setColor(0xFF007DFF);
        c.drawCircle(r, r, dp(10), p);
        /* 白色方向三角 */
        c.save();
        c.translate(r, r);
        c.rotate(heading);
        p.setColor(Color.WHITE);
        android.graphics.Path tri = new android.graphics.Path();
        tri.moveTo(0, -dp(7)); tri.lineTo(-dp(5), dp(4)); tri.lineTo(dp(5), dp(4));
        tri.close();
        c.drawPath(tri, p);
        c.restore();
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
    }
    @Override protected void onPause() {
        super.onPause();
        if (mapView != null) mapView.onPause();
        try { if (sensorManager != null) sensorManager.unregisterListener(orientationListener); }
        catch (Throwable ignored) {}
    }
    @Override protected void onDestroy() {
        try {
            if (sensorManager != null) sensorManager.unregisterListener(orientationListener);
        } catch (Throwable ignored) {}
        ui.removeCallbacks(ticker);
        pool.shutdownNow();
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
