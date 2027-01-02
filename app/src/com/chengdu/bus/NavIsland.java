package com.chengdu.bus;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.util.Log;

/** 步行导航实时活动：把当前转向和距离放到状态栏/灵动岛/超级岛。 */
final class NavIsland {
    private static final String TAG = "CdBusNavIsland";
    private static final String CHANNEL_ID = "cdbus_nav_island_v1";
    private static final String CHANNEL_NAME = "步行导航";
    private static final int ID = 0x0CB2;

    private NavIsland() {}

    private static void ensureChannel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null || nm.getNotificationChannel(CHANNEL_ID) != null) return;
        NotificationChannel ch = new NotificationChannel(CHANNEL_ID, CHANNEL_NAME,
                NotificationManager.IMPORTANCE_DEFAULT);
        ch.setDescription("导航中在状态栏/灵动岛显示转向与距离");
        ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        ch.enableVibration(false);
        ch.setSound(null, null);
        nm.createNotificationChannel(ch);
    }

    static void update(Context context, String arrow, String instruction, String title, String sub) {
        if (context == null) return;
        try {
            if (!Notify.canPost(context)) return;
            ensureChannel(context);
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;

            String left = arrow == null ? "" : arrow.trim();
            if (left.isEmpty()) left = "↑";
            if (left.length() > 4) left = left.substring(0, 4);
            String right = instruction == null ? "" : instruction.trim();
            if (right.isEmpty()) right = "沿路步行";
            if (right.length() > 24) right = right.substring(0, 24);
            String t = title == null || title.trim().isEmpty() ? "步行导航" : title.trim();
            String body = sub == null ? "" : sub.trim();

            Intent open = new Intent(context, MainActivity.class);
            open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
            PendingIntent pi = PendingIntent.getActivity(context, 0x0CB2, open, flags);

            Notification.Builder builder;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                builder = new Notification.Builder(context, CHANNEL_ID);
            } else {
                builder = new Notification.Builder(context);
            }
            builder.setContentTitle(t)
                    .setContentText(right + (body.isEmpty() ? "" : " · " + body))
                    .setSmallIcon(android.R.drawable.ic_menu_directions)
                    .setOngoing(true)
                    .setOnlyAlertOnce(true)
                    .setCategory("navigation")
                    .setVisibility(Notification.VISIBILITY_PUBLIC)
                    .setContentIntent(pi);
            LiveIsland.apply(context, builder, "cdbus_nav", left, right, t, body, -1, false);
            nm.notify(ID, builder.build());
        } catch (Throwable e) {
            Log.w(TAG, "更新导航实时活动失败", e);
        }
    }

    static void stop(Context context) {
        if (context == null) return;
        try {
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.cancel(ID);
        } catch (Throwable e) {
            Log.w(TAG, "取消导航实时活动失败", e);
        }
    }
}
