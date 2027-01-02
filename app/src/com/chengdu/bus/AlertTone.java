package com.chengdu.bus;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.media.ToneGenerator;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;

/** 自动提醒的「铃声提醒」模式：走闹钟音量播放系统通知铃声，不受通知静音影响。 */
final class AlertTone {
    private static final String TAG = "AlertTone";
    private static MediaPlayer current;
    private static ToneGenerator tone;

    private AlertTone() {}

    static void play(Context context) {
        if (context == null) return;
        final Context app = context.getApplicationContext();
        new Handler(Looper.getMainLooper()).post(new Runnable() {
            @Override public void run() { playOnMain(app); }
        });
    }

    private static void stopCurrent() {
        try {
            if (current != null) {
                try { current.stop(); } catch (Throwable ignored) {}
                try { current.release(); } catch (Throwable ignored) {}
            }
        } catch (Throwable ignored) {}
        current = null;
        try {
            if (tone != null) { tone.release(); tone = null; }
        } catch (Throwable ignored) {}
    }

    private static void playOnMain(Context context) {
        stopCurrent();
        Uri uri = null;
        try { uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION); } catch (Throwable ignored) {}
        if (uri == null) {
            try { uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE); } catch (Throwable ignored) {}
        }
        if (uri != null) {
            try {
                MediaPlayer mp = new MediaPlayer();
                current = mp;
                AudioAttributes attrs = new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ALARM)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build();
                mp.setAudioAttributes(attrs);
                mp.setDataSource(context, uri);
                mp.setOnCompletionListener(new MediaPlayer.OnCompletionListener() {
                    @Override public void onCompletion(MediaPlayer m) {
                        if (m == current) current = null;
                        try { m.release(); } catch (Throwable ignored) {}
                    }
                });
                mp.setOnErrorListener(new MediaPlayer.OnErrorListener() {
                    @Override public boolean onError(MediaPlayer m, int what, int extra) {
                        if (m == current) current = null;
                        try { m.release(); } catch (Throwable ignored) {}
                        playToneFallback();
                        return true;
                    }
                });
                mp.prepare();
                mp.start();
                return;
            } catch (Throwable e) {
                Log.w(TAG, "播放系统铃声失败，使用提示音兜底", e);
                stopCurrent();
            }
        }
        playToneFallback();
    }

    private static void playToneFallback() {
        try {
            tone = new ToneGenerator(AudioManager.STREAM_ALARM, 90);
            tone.startTone(ToneGenerator.TONE_PROP_BEEP2, 700);
            new Handler(Looper.getMainLooper()).postDelayed(new Runnable() {
                @Override public void run() {
                    try { if (tone != null) { tone.release(); tone = null; } } catch (Throwable ignored) {}
                }
            }, 900);
        } catch (Throwable e) {
            Log.w(TAG, "播放兜底提示音失败", e);
        }
    }
}
