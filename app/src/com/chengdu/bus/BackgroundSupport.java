package com.chengdu.bus;

import android.app.ActivityManager;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.Locale;

/** Read-only public-API diagnostics and per-app, manual background setup guidance. */
public final class BackgroundSupport {
    private BackgroundSupport() {}

    /**
     * A standard Doze exemption is independent of OEM auto-start/background rules.
     * Unknown/unavailable boolean readings stay false with their Known flag false;
     * they never claim the app has already been allowed by a vendor policy.
     */
    public static JSONObject status(Context context) {
        JSONObject result = new JSONObject();
        String manufacturer = Build.MANUFACTURER == null ? "" : Build.MANUFACTURER;
        String brand = Build.BRAND == null ? "" : Build.BRAND;
        String deviceFamily = family(manufacturer, brand);
        boolean batteryExempt = false;
        boolean batteryExemptKnown = false;
        boolean backgroundRestricted = false;
        boolean backgroundRestrictedKnown = false;
        boolean notificationsEnabled = false;
        boolean notificationsEnabledKnown = false;
        boolean notificationPermission = false;
        int volume = -1;
        int maxVolume = -1;

        if (context != null) {
            if (Build.VERSION.SDK_INT >= 23) {
                try {
                    PowerManager power = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
                    if (power != null) {
                        batteryExempt = power.isIgnoringBatteryOptimizations(context.getPackageName());
                        batteryExemptKnown = true;
                    }
                } catch (RuntimeException ignored) { /* OEM service may deny the query. */ }
            }
            if (Build.VERSION.SDK_INT >= 28) {
                try {
                    ActivityManager activity = (ActivityManager) context.getSystemService(Context.ACTIVITY_SERVICE);
                    if (activity != null) {
                        backgroundRestricted = activity.isBackgroundRestricted();
                        backgroundRestrictedKnown = true;
                    }
                } catch (RuntimeException ignored) { }
            }
            if (Build.VERSION.SDK_INT >= 24) {
                try {
                    NotificationManager notifications =
                            (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
                    if (notifications != null) {
                        notificationsEnabled = notifications.areNotificationsEnabled();
                        notificationsEnabledKnown = true;
                    }
                } catch (RuntimeException ignored) { }
            }
            try {
                notificationPermission = Notify.canPost(context);
            } catch (RuntimeException ignored) { }
            try {
                AudioManager audio = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
                if (audio != null) {
                    volume = audio.getStreamVolume(AudioManager.STREAM_NOTIFICATION);
                    maxVolume = audio.getStreamMaxVolume(AudioManager.STREAM_NOTIFICATION);
                }
            } catch (RuntimeException ignored) { }
        }

        try {
            result.put("manufacturer", manufacturer);
            result.put("brand", brand);
            result.put("sdk", Build.VERSION.SDK_INT);
            result.put("deviceFamily", deviceFamily);
            result.put("guide", guideFor(deviceFamily));
            result.put("oemPolicy", "unknown");
            result.put("batteryExempt", batteryExempt);
            result.put("batteryExemptKnown", batteryExemptKnown);
            result.put("backgroundRestricted", backgroundRestricted);
            result.put("backgroundRestrictedKnown", backgroundRestrictedKnown);
            result.put("notificationsEnabled", notificationsEnabled);
            result.put("notificationsEnabledKnown", notificationsEnabledKnown);
            result.put("notificationPermission", notificationPermission);
            result.put("stream", AudioManager.STREAM_NOTIFICATION);
            result.put("volume", volume);
            result.put("maxVolume", maxVolume);
        } catch (JSONException impossible) {
            throw new IllegalStateException("Invalid background status JSON", impossible);
        }
        return result;
    }

    /** Brand wins for sub-brands; HONOR is checked before Huawei. Pure/offline. */
    public static String family(String manufacturer, String brand) {
        String m = normalize(manufacturer);
        String b = normalize(brand);
        if (matches(m, b, "honor")) return "honor";
        if (matches(m, b, "redmi")) return "redmi";
        if (matches(m, b, "poco")) return "poco";
        if (matches(m, b, "oneplus")) return "oneplus";
        if (matches(m, b, "realme")) return "realme";
        if (matches(m, b, "iqoo")) return "iqoo";
        if (matches(m, b, "xiaomi")) return "xiaomi";
        if (matches(m, b, "huawei")) return "huawei";
        if (matches(m, b, "oppo")) return "oppo";
        if (matches(m, b, "vivo")) return "vivo";
        if (matches(m, b, "samsung")) return "samsung";
        return "other";
    }

    private static String normalize(String value) {
        return value == null ? "" : value.trim().toLowerCase(Locale.ROOT);
    }

    private static boolean matches(String manufacturer, String brand, String name) {
        return brand.equals(name) || manufacturer.equals(name);
    }

    /** Common menu paths only: device versions may rename or move these controls. */
    public static String guideFor(String family) {
        String steps;
        switch (normalize(family)) {
            case "xiaomi":
            case "redmi":
            case "poco":
                steps = "小米/Redmi/POCO：常见路径为 设置 → 应用设置 → 应用管理 → 公交来了 → "
                        + "省电策略，选择该应用的“无限制”；在 应用设置 → 授权管理 → 自启动管理 "
                        + "中允许本应用自启动。可在最近任务中长按本应用卡片并锁定。";
                break;
            case "honor":
                steps = "荣耀 MagicOS：常见路径为 设置 → 应用 → 应用启动管理 → 公交来了，"
                        + "将该应用切到手动管理，并允许自动启动、关联启动和后台活动。"
                        + "部分版本在 设置 → 电池 → 应用启动管理。可在最近任务中锁定本应用。";
                break;
            case "huawei":
                steps = "华为 EMUI/HarmonyOS：常见路径为 设置 → 应用和服务 → 应用启动管理 → 公交来了，"
                        + "将该应用切到手动管理，并允许自动启动、关联启动和后台活动。"
                        + "部分版本在 手机管家 → 应用启动管理；可在最近任务中锁定本应用。";
                break;
            case "oppo":
            case "oneplus":
            case "realme":
                steps = "OPPO/一加/realme：常见路径为 设置 → 应用 → 应用管理 → 公交来了 → "
                        + "耗电管理（或电池使用），允许该应用后台活动；在 应用 → 自启动管理 "
                        + "中允许本应用自启动。部分版本在 手机管家 → 权限隐私 → 自启动管理。"
                        + "可在最近任务中锁定本应用。";
                break;
            case "vivo":
            case "iqoo":
                steps = "vivo/iQOO：常见路径为 设置 → 电池 → 后台耗电管理 → 公交来了，"
                        + "选择允许后台高耗电；在 i管家 → 应用管理 → 权限管理 → 自启动 "
                        + "中允许本应用自启动。可在最近任务中锁定本应用。";
                break;
            case "samsung":
                steps = "三星 One UI：常见路径为 设置 → 应用程序 → 公交来了 → 电池，"
                        + "选择该应用的“不受限制”；在 设置 → 电池和设备维护 → 电池 → 后台使用限制 "
                        + "中检查本应用，将其移出休眠/深度休眠应用，按需加入从不自动休眠的应用。";
                break;
            default:
                steps = "常见路径为 设置 → 应用 → 公交来了 → 电池（或应用电池用量），"
                        + "允许该应用后台活动；如系统提供自启动管理，请单独允许本应用自启动。";
        }
        return steps + "请同时检查本应用的通知权限、通知类别和锁屏显示。菜单名称和路径因系统版本而异，"
                + "请以设备实际界面为准，仅调整本应用。标准电池优化豁免只表示 Doze 设置，"
                + "不代表厂商自启动或后台规则已放行；厂商规则状态未知，请手动核对。";
    }

    /** The Activity owns launch timing and result handling; no private OEM component. */
    public static Intent appSettings(Context context) {
        return new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.fromParts("package", context.getPackageName(), null));
    }
}
