package com.chengdu.bus;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.graphics.drawable.Icon;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.provider.Settings;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * 各家“灵动岛”/实时活动接入层。
 *
 * <p>Android 16 标准：持续通知加上 {@code android.requestPromotedOngoing}，
 * 声明 POST_PROMOTED_NOTIFICATIONS 后，由系统升级成 Live Update。ColorOS 16、
 * MagicOS 10、HyperOS 3.1+、One UI 8+、Pixel、海外 OriginOS 6 都会把它显示在
 * 各自的灵动岛/实时活动区域，不需要逐家 SDK。</p>
 *
 * <p>小米旧版 HyperOS 额外走焦点通知模板（miui.focus.*），先通过 SystemUI 的
 * canShowFocus 检查系统是否允许本应用展示，属于未公开通知扩展。</p>
 */
final class LiveIsland {
    private static final String TAG = "CdBusLiveIsland";
    private static final int API_36 = 36;
    private static final String EXTRA_REQUEST_PROMOTED_ONGOING = "android.requestPromotedOngoing";
    private static final String PROVIDER = "content://miui.statusbar.notification.public";
    private static final String PROTOCOL_SETTING = "notification_focus_protocol";
    private static final String MIUI_PARAM = "miui.focus.param";
    private static final String MIUI_PICS = "miui.focus.pics";
    private static final String MIUI_PIC_ICON = "miui.focus.pic_icon";
    private static final String MIUI_ACTIONS = "miui.focus.actions";
    private static final String MIUI_ACTION_0 = "miui.focus.action_0";
    private static final int PARAM_MAX_BYTES = 3072;
    private static final long FOCUS_TTL_MS = 60_000L;

    private static volatile long focusCheckedAt = 0L;
    private static volatile boolean focusAllowed = false;
    private static volatile boolean focusChecking = false;

    private LiveIsland() {}

    /**
     * 给常驻通知加上系统实时活动请求、短状态文字和（可用时的）小米焦点模板。
     *
     * @param business 小米焦点业务 ID；不同服务用不同 ID，避免互相覆盖
     * @param chip 状态栏/灵动岛短状态，如「剩2站」
     * @param title 通知标题
     * @param text 通知正文
     * @param progress 0..100；indeterminate 为 true 时忽略
     */
    static void apply(Context context, Notification.Builder builder,
                      String business, String chip, String title, String text,
                      int progress, boolean indeterminate) {
        apply(context, builder, business, chip, null, title, text, progress, indeterminate,
                null, null, null);
    }

    /**
     * 上车提醒等需要左右两列内容的形态：
     * 左边剩余站数，右边预计到达时间。
     *
     * <p>小米焦点模板的摘要态直接用 A 区纯文字 + B 区文字时间；
     * Android 16 标准链路不能改系统排版，就把左侧通知小图标换成站数文字，
     * 右侧 shortCriticalText 换成时间，尽量得到同样的左右两列效果。</p>
     */
    static void apply(Context context, Notification.Builder builder,
                      String business, String leftText, String rightText,
                      String title, String text, int progress, boolean indeterminate) {
        apply(context, builder, business, leftText, rightText, title, text, progress, indeterminate,
                null, null, null);
    }

    /**
     * 完整版本：额外带一个通知快捷动作（上车提醒/下车提醒的「取消」）。
     *
     * @param actionTitle  按钮文案；为 null 时不加按钮
     * @param actionClass  收到按钮后启动的服务类
     * @param actionName   服务收到的 action
     */
    static void apply(Context context, Notification.Builder builder,
                      String business, String leftText, String rightText,
                      String title, String text, int progress, boolean indeterminate,
                      String actionTitle, Class<?> actionClass, String actionName) {
        if (context == null || builder == null) return;
        try {
            Bundle extra = new Bundle();
            extra.putBoolean(EXTRA_REQUEST_PROMOTED_ONGOING, true);
            builder.addExtras(extra);
        } catch (Throwable e) {
            Log.w(TAG, "添加实时活动请求失败", e);
        }
        String left = safeChip(leftText);
        String right = rightText == null ? "" : rightText.trim();
        boolean split = rightText != null;
        String shortChip = split && !right.isEmpty() ? right : left;
        if (Build.VERSION.SDK_INT >= API_36) {
            try {
                java.lang.reflect.Method m = builder.getClass().getMethod(
                        "setShortCriticalText", String.class);
                m.invoke(builder, shortChip);
            } catch (Throwable ignored) {
                // Android 16.0 或厂商裁剪不支持时忽略，不影响普通通知
            }
            if (split) {
                // 系统胶囊的左侧固定是通知小图标，换成分列文字图标来满足“左站数、右时间”
                setTextSmallIcon(builder, iconLabel(left));
            }
        }
        if (progress < 0 && !indeterminate) {
            builder.setStyle(new Notification.BigTextStyle().bigText(text == null ? "" : text));
        } else if (!applyProgressStyle(builder, progress, indeterminate)) {
            builder.setStyle(new Notification.BigTextStyle().bigText(text == null ? "" : text));
        }
        Notification.Action cancelAction = null;
        String focusActionIntent = null;
        if (actionTitle != null && !actionTitle.isEmpty() && actionClass != null
                && actionName != null && !actionName.isEmpty()) {
            try {
                Intent stop = new Intent(context, actionClass);
                stop.setAction(actionName);
                int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) piFlags |= PendingIntent.FLAG_IMMUTABLE;
                PendingIntent pi = PendingIntent.getService(context, 0x0CB0, stop, piFlags);
                Notification.Action.Builder ab = new Notification.Action.Builder(
                        Icon.createWithBitmap(cancelIcon(actionTitle)), actionTitle, pi);
                try {
                    java.lang.reflect.Method m = ab.getClass().getMethod("setStyleHint", int.class);
                    m.invoke(ab, 1); // Notification.Action.STYLE_TEXT_ONLY：用系统正常字号显示“取消”，不再显示缩小的文字图标
                } catch (Throwable ignored) {}
                try {
                    java.lang.reflect.Method m = ab.getClass().getMethod("setEmphasisHint", int.class);
                    m.invoke(ab, 1); // Notification.Action.EMPHASIS_PRIMARY
                } catch (Throwable ignored) {}
                cancelAction = ab.build();
                builder.addAction(cancelAction);

                // 小米焦点卡片的自定义「圆头图文按钮」用 way2：actionIntent 指向导出的取消接收器
                Intent cancel = new Intent(context, LiveCancelReceiver.class);
                cancel.setAction(actionName);
                focusActionIntent = cancel.toUri(Intent.URI_INTENT_SCHEME);
            } catch (Throwable e) {
                Log.w(TAG, "添加取消快捷按钮失败", e);
            }
        }
        // 提前异步确认小米焦点通知权限；真正发通知时只读缓存，避免在主线程做 binder 调用。
        prepare(context);
        // 有焦点权限时用 hintInfo 自定义蓝底圆形取消按钮；没有权限的系统不会采用这个模板。
        try {
            applyXiaomiFocus(context, builder, business, left, right, title, text,
                    cancelAction, actionTitle, focusActionIntent);
        } catch (Throwable e) {
            Log.w(TAG, "添加小米焦点通知模板失败", e);
        }
    }

    /** 标准胶囊左侧小图标：把「剩9站」这类文案画成紧凑图标。 */
    private static void setTextSmallIcon(Notification.Builder builder, String label) {
        try {
            int size = 96;
            Bitmap bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
            Canvas canvas = new Canvas(bmp);
            Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
            paint.setColor(Color.WHITE);
            paint.setTypeface(Typeface.DEFAULT_BOLD);
            paint.setTextAlign(Paint.Align.CENTER);
            String text = label == null || label.isEmpty() ? "上车提醒" : label;
            // 图标槽位只有正方形大小；文字放大并略作横向压缩，让「14站」尽量接近右侧字号
            paint.setTextScaleX(0.72f);
            float textSize = size * 0.80f;
            paint.setTextSize(textSize);
            float width = paint.measureText(text);
            if (width > size * 0.96f) {
                paint.setTextSize(textSize * (size * 0.96f / width));
            }
            Paint.FontMetrics fm = paint.getFontMetrics();
            float baseline = size / 2f - (fm.ascent + fm.descent) / 2f;
            canvas.drawText(text, size / 2f, baseline, paint);
            builder.setSmallIcon(Icon.createWithBitmap(bmp));
        } catch (Throwable e) {
            Log.w(TAG, "绘制胶囊左侧文字图标失败", e);
        }
    }

    /** 取消动作的图标：白色「取消」字形，系统的主强调按钮会给它蓝色圆形背景。 */
    private static Bitmap cancelIcon(String title) {
        int size = 96;
        Bitmap bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bmp);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        paint.setColor(Color.WHITE);
        paint.setTypeface(Typeface.DEFAULT_BOLD);
        paint.setTextAlign(Paint.Align.CENTER);
        String text = title == null || title.isEmpty() ? "取消" : title.trim();
        paint.setTextScaleX(0.82f);
        float textSize = size * 0.42f;
        paint.setTextSize(textSize);
        float width = paint.measureText(text);
        if (width > size * 0.92f) paint.setTextSize(textSize * (size * 0.92f / width));
        Paint.FontMetrics fm = paint.getFontMetrics();
        float baseline = size / 2f - (fm.ascent + fm.descent) / 2f;
        canvas.drawText(text, size / 2f, baseline, paint);
        return bmp;
    }

    /** 去掉前缀，形成小图标能放大的 2~3 字短标签。 */
    private static String iconLabel(String left) {
        String s = left == null ? "" : left.trim();
        if (s.startsWith("剩")) s = s.substring(1);
        else if (s.startsWith("还有")) s = s.substring(2);
        else if (s.startsWith("已")) s = s.substring(1);
        if ("上车提醒中".equals(s)) s = "上车提醒";
        return s;
    }

    /** 在服务创建时异步预热小米 canShowFocus 缓存。 */
    static void prepare(final Context context) {
        if (context == null || !isXiaomi()) return;
        long now = SystemClock.elapsedRealtime();
        if (focusCheckedAt > 0L && now - focusCheckedAt < FOCUS_TTL_MS) return;
        if (focusChecking) return;
        focusChecking = true;
        final Context app = context.getApplicationContext();
        Thread t = new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    boolean ok = focusProtocol(app) >= 1 && canShowFocus(app);
                    focusAllowed = ok;
                    focusCheckedAt = SystemClock.elapsedRealtime();
                } catch (Throwable e) {
                    Log.w(TAG, "检查小米焦点通知权限失败", e);
                    focusCheckedAt = SystemClock.elapsedRealtime();
                } finally {
                    focusChecking = false;
                }
            }
        }, "cdbus-live-island");
        t.setDaemon(true);
        t.start();
    }

    private static boolean isFocusAllowedCached() {
        if (!isXiaomi()) return false;
        long now = SystemClock.elapsedRealtime();
        return focusCheckedAt > 0L && now - focusCheckedAt < FOCUS_TTL_MS && focusAllowed;
    }

    private static String safeChip(String chip) {
        String s = chip == null ? "" : chip.trim();
        if (s.length() == 0) s = "实时";
        if (s.length() > 7) s = s.substring(0, 7);
        return s;
    }

    private static boolean applyProgressStyle(Notification.Builder builder,
                                              int progress, boolean indeterminate) {
        if (Build.VERSION.SDK_INT < API_36) return false;
        try {
            Class<?> psCls = Class.forName("android.app.Notification$ProgressStyle");
            Object style = psCls.getDeclaredConstructor().newInstance();
            Class<?> segCls = Class.forName("android.app.Notification$ProgressStyle$Segment");
            Object segment = segCls.getConstructor(int.class).newInstance(100);
            segCls.getMethod("setColor", int.class).invoke(segment, 0xFF2F7FD3);
            List<Object> segments = new ArrayList<>();
            segments.add(segment);
            psCls.getMethod("setProgressSegments", List.class).invoke(style, segments);
            psCls.getMethod("setProgressIndeterminate", boolean.class).invoke(style, indeterminate);
            if (!indeterminate) {
                int p = Math.max(0, Math.min(100, progress));
                psCls.getMethod("setProgress", int.class).invoke(style, p);
            }
            builder.setStyle((Notification.Style) style);
            return true;
        } catch (Throwable e) {
            Log.w(TAG, "ProgressStyle 不可用，退回普通通知样式", e);
            return false;
        }
    }

    // ---------------------------------------------------------------- 小米焦点通知

    private static void applyXiaomiFocus(Context context, Notification.Builder builder,
                                         String business, String chip, String rightText,
                                         String title, String text,
                                         Notification.Action action, String actionTitle,
                                         String actionIntent)
            throws Exception {
        // 始终带上焦点模板；没有焦点权限时系统按文档回退到普通通知，模板不会生效。
        int protocol = Math.max(1, Math.min(3, focusProtocol(context)));
        String actionKey = action == null ? null : MIUI_ACTION_0;
        String param = buildFocusParam(business, chip, rightText, title, text, protocol,
                actionKey, actionTitle, actionIntent);
        Bundle extras = new Bundle();
        extras.putString(MIUI_PARAM, param);
        Bundle pics = new Bundle();
        int iconRes = context.getApplicationInfo().icon;
        if (iconRes == 0) iconRes = android.R.drawable.ic_menu_directions;
        pics.putParcelable(MIUI_PIC_ICON, Icon.createWithResource(context, iconRes));
        extras.putBundle(MIUI_PICS, pics);
        if (action != null && actionKey != null) {
            Bundle actions = new Bundle();
            actions.putParcelable(actionKey, action);
            extras.putBundle(MIUI_ACTIONS, actions);
        }
        builder.addExtras(extras);
    }

    private static String buildFocusParam(String business, String chip, String rightText,
                                          String title, String text, int protocol,
                                          String actionKey, String actionTitle,
                                          String actionIntent) throws Exception {
        String pTitle = title == null ? "" : title;
        String pText = text == null ? "" : text;
        String pTicker = (chip == null ? "" : chip)
                + (rightText != null && !rightText.isEmpty() ? " " + rightText : "")
                + " · " + pTitle;
        if (pTicker.length() > 60) pTicker = pTicker.substring(0, 60);
        while (true) {
            JSONObject pic = new JSONObject();
            pic.put("type", 1);
            pic.put("pic", MIUI_PIC_ICON);
            JSONObject textInfo = new JSONObject();
            textInfo.put("title", chip);
            JSONObject imageText = new JSONObject();
            imageText.put("type", 1);
            imageText.put("picInfo", pic);
            imageText.put("textInfo", textInfo);
            JSONObject bigIsland = new JSONObject();
            if (rightText != null) {
                // 上车提醒摘要态：A 区只放剩余站数（不带图标），B 区放预计时间
                JSONObject leftArea = new JSONObject();
                leftArea.put("type", 1);
                JSONObject leftTextInfo = new JSONObject();
                leftTextInfo.put("title", chip);
                leftArea.put("textInfo", leftTextInfo);
                bigIsland.put("imageTextInfoLeft", leftArea);
                if (!rightText.isEmpty()) {
                    JSONObject rightArea = new JSONObject();
                    rightArea.put("title", rightText);
                    bigIsland.put("textInfo", rightArea);
                }
            } else {
                bigIsland.put("imageTextInfoLeft", imageText);
            }
            JSONObject smallIsland = new JSONObject();
            smallIsland.put("picInfo", pic);
            JSONObject paramIsland = new JSONObject();
            paramIsland.put("islandProperty", 1);
            paramIsland.put("bigIslandArea", bigIsland);
            paramIsland.put("smallIslandArea", smallIsland);
            JSONObject baseInfo = new JSONObject();
            baseInfo.put("type", 2);
            baseInfo.put("title", pTitle);
            baseInfo.put("content", pText);
            JSONObject v2 = new JSONObject();
            v2.put("protocol", protocol);
            v2.put("business", business == null || business.isEmpty() ? "cdbus_live" : business);
            v2.put("updatable", true);
            v2.put("enableFloat", false);
            // 首次出现也保持摘要态，不自动展开成完整岛卡片
            v2.put("islandFirstFloat", false);
            v2.put("ticker", pTicker);
            v2.put("aodTitle", chip);
            v2.put("param_island", paramIsland);
            // 带取消动作的上车提醒/下车提醒：使用 hintInfo 的圆头图文按钮，
            // 才能得到卡片右上角的蓝色圆形按钮；不再使用底部的 actions 按钮行。
            if (actionTitle != null && actionIntent != null) {
                JSONObject actionInfo = new JSONObject();
                actionInfo.put("actionTitle", actionTitle);
                actionInfo.put("actionTitleColor", "#FFFFFF");
                actionInfo.put("actionTitleColorDark", "#FFFFFF");
                actionInfo.put("actionBgColor", "#1E88F5");
                actionInfo.put("actionBgColorDark", "#1E88F5");
                actionInfo.put("actionIntentType", 2);
                actionInfo.put("actionIntent", actionIntent);
                JSONObject hint = new JSONObject();
                hint.put("type", 2);
                hint.put("title", pTitle);
                hint.put("content", pText);
                hint.put("colorTitle", "#FFFFFF");
                hint.put("colorTitleDark", "#FFFFFF");
                hint.put("colorContent", "#D8E4F0");
                hint.put("colorContentDark", "#D8E4F0");
                hint.put("actionInfo", actionInfo);
                // 不设置 baseInfo/actions，避免与 hintInfo 重复一行
                v2.put("hintInfo", hint);
            } else {
                v2.put("baseInfo", baseInfo);
            }
            JSONObject root = new JSONObject();
            root.put("param_v2", v2);
            String json = root.toString();
            if (json.getBytes("UTF-8").length <= PARAM_MAX_BYTES || (pTitle.length() <= 8 && pText.isEmpty())) {
                return json;
            }
            if (!pText.isEmpty()) pText = pText.substring(0, pText.length() / 2);
            else if (pTitle.length() > 8) pTitle = pTitle.substring(0, pTitle.length() / 2);
            else return json;
        }
    }

    /** 1: HyperOS 1, 2: HyperOS 2, 3: HyperOS 3；0 表示非小米或未配置。 */
    static int focusProtocol(Context context) {
        if (!isXiaomi()) return 0;
        try {
            return Settings.System.getInt(context.getContentResolver(), PROTOCOL_SETTING, 0);
        } catch (Throwable e) {
            return 0;
        }
    }

    private static boolean canShowFocus(Context context) {
        try {
            Bundle extras = new Bundle();
            extras.putString("package", context.getPackageName());
            Bundle result = context.getContentResolver().call(
                    android.net.Uri.parse(PROVIDER), "canShowFocus", null, extras);
            return result != null && result.getBoolean("canShowFocus", false);
        } catch (Throwable e) {
            return false;
        }
    }

    private static boolean canPromote(Context context) {
        if (Build.VERSION.SDK_INT < API_36) return false;
        try {
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return false;
            java.lang.reflect.Method m = nm.getClass().getMethod("canPostPromotedNotifications");
            Object r = m.invoke(nm);
            return Boolean.TRUE.equals(r);
        } catch (Throwable e) {
            return false;
        }
    }

    private static boolean isXiaomi() {
        String m = Build.MANUFACTURER == null ? "" : Build.MANUFACTURER.toLowerCase();
        String b = Build.BRAND == null ? "" : Build.BRAND.toLowerCase();
        return m.startsWith("xiaomi") || m.startsWith("redmi") || m.startsWith("poco")
                || b.startsWith("xiaomi") || b.startsWith("redmi") || b.startsWith("poco");
    }

    /** 设置页显示当前机型的实时活动/焦点通知能力，便于用户知道该去哪里开权限。 */
    static String describe(Context context) {
        StringBuilder sb = new StringBuilder();
        try {
            String maker = Build.MANUFACTURER == null ? "" : Build.MANUFACTURER;
            sb.append("机型：").append(maker).append(" · Android ").append(Build.VERSION.SDK_INT);
            sb.append("；实时活动：").append(canPromote(context) ? "已允许" : "未允许/系统不支持");
            if (isXiaomi()) {
                int proto = focusProtocol(context);
                boolean focus = proto >= 1 && canShowFocus(context);
                sb.append("；小米焦点通知：").append(focus ? "可用" : "未开放");
            } else {
                sb.append("；系统灵动岛：").append(Build.VERSION.SDK_INT >= API_36 ? "由系统实时活动决定" : "需 Android 16+");
            }
            sb.append("。上车提醒/下车提醒会请求显示为实时活动或小米焦点通知。");
        } catch (Throwable e) {
            return "实时活动能力检查失败：" + e.getClass().getSimpleName();
        }
        return sb.toString();
    }
}
