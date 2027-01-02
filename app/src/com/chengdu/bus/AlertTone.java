package com.chengdu.bus;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.media.ToneGenerator;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;

/** 自动提醒的「铃声提醒」模式：播放内置提醒铃声（失败才回退系统通知音/提示音）。 */
final class AlertTone {
    private static final String TAG = "AlertTone";
    private static MediaPlayer current;
    private static ToneGenerator tone;
    private static boolean ringAssetReady = false;
    private static final String RING_CHANNEL = "cdbus_ring_alert_v2";
    private static int ringIdSeq = 0x0CB4;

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

    /**
     * 后台/锁屏铃声提醒：走系统高优先级通知渠道播放声音，避免后台服务直接起
     * MediaPlayer 被系统音频限制静音；没有通知权限时退回闹钟音量播放。
     */
    static void playBackground(Context context, String title, String text) {
        if (context == null) return;
        /* 通知渠道设为无声，只负责锁屏/状态栏提醒；声音由下面的本地播放统一走
           有音量的音频流，避免通知静音或渠道被系统压制时完全没声。 */
        try {
            if (Notify.canPost(context) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                ensureRingChannel(context);
                NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null) {
                    Intent open = new Intent(context, MainActivity.class);
                    open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                    int flags = PendingIntent.FLAG_UPDATE_CURRENT;
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
                    PendingIntent pi = PendingIntent.getActivity(context, 0x0CB4, open, flags);
                    Notification.Builder b = new Notification.Builder(context, RING_CHANNEL);
                    b.setContentTitle(title == null || title.trim().isEmpty() ? "到站提醒" : title)
                            .setContentText(text == null ? "" : text)
                            .setSmallIcon(android.R.drawable.ic_popup_reminder)
                            .setAutoCancel(true)
                            .setCategory("alarm")
                            .setVisibility(Notification.VISIBILITY_PUBLIC)
                            .setContentIntent(pi);
                    try { b.setTimeoutAfter(5000L); } catch (Throwable ignored) {}
                    int id = ringIdSeq++;
                    if (ringIdSeq > 0x0CC0) ringIdSeq = 0x0CB4;
                    nm.notify(id, b.build());
                }
            }
        } catch (Throwable e) {
            Log.w(TAG, "后台铃声通知失败", e);
        }
        play(context);
    }

    private static void ensureRingChannel(Context context) {
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null || nm.getNotificationChannel(RING_CHANNEL) != null) return;
        NotificationChannel ch = new NotificationChannel(RING_CHANNEL, "铃声提醒",
                NotificationManager.IMPORTANCE_HIGH);
        ch.setDescription("自动提醒的铃声提醒模式");
        ch.enableVibration(true);
        ch.setVibrationPattern(new long[]{0, 160});
        ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        ch.setSound(null, null);
        nm.createNotificationChannel(ch);
    }

    private static int pickAudibleStream(Context context) {
        try {
            AudioManager am = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
            if (am != null) {
                int[] streams = { AudioManager.STREAM_MUSIC, AudioManager.STREAM_ALARM,
                        AudioManager.STREAM_RING, AudioManager.STREAM_NOTIFICATION };
                for (int s : streams) {
                    if (am.getStreamVolume(s) > 0) return s;
                }
            }
        } catch (Throwable ignored) {}
        return AudioManager.STREAM_MUSIC;
    }

    private static AudioAttributes attrsForStream(int stream) {
        int usage = AudioAttributes.USAGE_MEDIA;
        if (stream == AudioManager.STREAM_ALARM) usage = AudioAttributes.USAGE_ALARM;
        else if (stream == AudioManager.STREAM_RING) usage = AudioAttributes.USAGE_NOTIFICATION_RINGTONE;
        else if (stream == AudioManager.STREAM_NOTIFICATION) usage = AudioAttributes.USAGE_NOTIFICATION;
        return new AudioAttributes.Builder()
                .setUsage(usage)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build();
    }

    /** 把内置铃声从 assets 解到缓存文件（APK 里 assets 会被压缩，不能直接用 openFd）。 */
    private static File ensureRingAsset(Context context) {
        try {
            File out = new File(context.getCacheDir(), "cdbus_alert_ring_v1.mp3");
            if (ringAssetReady && out.exists() && out.length() > 1000) return out;
            InputStream in = null;
            FileOutputStream fo = null;
            try {
                in = context.getAssets().open("sounds/alert-ring.mp3");
                File tmp = new File(context.getCacheDir(), "cdbus_alert_ring_v1.tmp");
                fo = new FileOutputStream(tmp);
                byte[] buf = new byte[8192];
                int n;
                while ((n = in.read(buf)) > 0) fo.write(buf, 0, n);
                fo.flush();
                fo.close();
                fo = null;
                if (out.exists()) out.delete();
                if (tmp.renameTo(out) && out.length() > 1000) {
                    ringAssetReady = true;
                    return out;
                }
            } finally {
                try { if (in != null) in.close(); } catch (Throwable ignored) {}
                try { if (fo != null) fo.close(); } catch (Throwable ignored) {}
            }
        } catch (Throwable e) {
            Log.w(TAG, "读取内置铃声失败，回退系统通知音", e);
        }
        return null;
    }

    private static boolean playSource(Context context, File file, Uri uri, int ringStream) {
        try {
            MediaPlayer mp = new MediaPlayer();
            current = mp;
            mp.setAudioAttributes(attrsForStream(ringStream));
            if (file != null) mp.setDataSource(file.getAbsolutePath());
            else mp.setDataSource(context, uri);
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
                    playToneFallback(ringStream);
                    return true;
                }
            });
            mp.prepare();
            mp.start();
            return true;
        } catch (Throwable e) {
            Log.w(TAG, "播放铃声来源失败", e);
            stopCurrent();
            return false;
        }
    }

    private static void playOnMain(Context context) {
        stopCurrent();
        final int ringStream = pickAudibleStream(context);
        /* 优先播放用户指定的内置铃声 */
        File bundled = ensureRingAsset(context);
        if (bundled != null && playSource(context, bundled, null, ringStream)) return;
        Uri uri = null;
        try { uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION); } catch (Throwable ignored) {}
        if (uri == null) {
            try { uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE); } catch (Throwable ignored) {}
        }
        if (uri != null && playSource(context, null, uri, ringStream)) return;
        playToneFallback(ringStream);
    }

    private static void playToneFallback(int stream) {
        try {
            tone = new ToneGenerator(stream, 90);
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
