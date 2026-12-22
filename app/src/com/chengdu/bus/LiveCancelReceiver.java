package com.chengdu.bus;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** 小米超级岛 hintInfo 自定义按钮（actionIntentType=2 broadcast）的取消接收器。 */
public final class LiveCancelReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || intent.getAction() == null) return;
        String action = intent.getAction();
        Intent stop;
        if (WatchService.ACTION_STOP.equals(action)) {
            stop = new Intent(context, WatchService.class).setAction(WatchService.ACTION_STOP);
        } else if (AlightService.ACTION_STOP.equals(action)) {
            stop = new Intent(context, AlightService.class).setAction(AlightService.ACTION_STOP);
        } else {
            return;
        }
        try { context.startService(stop); } catch (Throwable ignored) {}
    }
}
