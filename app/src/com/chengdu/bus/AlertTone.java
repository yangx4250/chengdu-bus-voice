package com.chengdu.bus;

import android.content.Context;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.net.Uri;
import android.util.Log;

/** 自动提醒的「铃声提醒」模式：播放系统通知铃声，不启用语音合成。 */
final class AlertTone {
    private static final String TAG = "AlertTone";

    private AlertTone() {}

    static void play(Context context) {
        if (context == null) return;
        try {
            Uri uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
            Ringtone r = uri == null ? null : RingtoneManager.getRingtone(context.getApplicationContext(), uri);
            if (r == null) {
                uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
                if (uri != null) r = RingtoneManager.getRingtone(context.getApplicationContext(), uri);
            }
            if (r != null) r.play();
        } catch (Throwable e) {
            Log.w(TAG, "播放提醒铃声失败", e);
        }
    }
}
