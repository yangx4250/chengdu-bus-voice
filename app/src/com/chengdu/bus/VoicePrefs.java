package com.chengdu.bus;

import android.content.Context;
import android.content.SharedPreferences;

/** 上车提醒 / 下车提醒语音播报开关（原生后台服务与页面共用）。 */
final class VoicePrefs {
    private static final String PREFS = "cdbus_voice";
    private static final String KEY_WATCH = "watchOn";
    private static final String KEY_ALIGHT = "alightOn";
    private static final String KEY_AUTO_MODE = "autoAlertMode";

    private VoicePrefs() {}

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static boolean watchOn(Context context) {
        try { return prefs(context).getBoolean(KEY_WATCH, true); } catch (Throwable e) { return true; }
    }

    static void setWatchOn(Context context, boolean on) {
        try { prefs(context).edit().putBoolean(KEY_WATCH, on).apply(); } catch (Throwable ignored) {}
    }

    static boolean alightOn(Context context) {
        try { return prefs(context).getBoolean(KEY_ALIGHT, true); } catch (Throwable e) { return true; }
    }

    static void setAlightOn(Context context, boolean on) {
        try { prefs(context).edit().putBoolean(KEY_ALIGHT, on).apply(); } catch (Throwable ignored) {}
    }

    /** 自动播报方式：speak=详情播报（语音），ring=铃声提醒。 */
    static String autoMode(Context context) {
        try {
            return "ring".equals(prefs(context).getString(KEY_AUTO_MODE, "speak")) ? "ring" : "speak";
        } catch (Throwable e) { return "speak"; }
    }

    static void setAutoMode(Context context, String mode) {
        try {
            prefs(context).edit().putString(KEY_AUTO_MODE, "ring".equals(mode) ? "ring" : "speak").apply();
        } catch (Throwable ignored) {}
    }
}
