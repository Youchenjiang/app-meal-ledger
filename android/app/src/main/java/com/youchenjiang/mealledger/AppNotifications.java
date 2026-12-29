package com.youchenjiang.mealledger;

import android.app.Notification;
import android.os.Bundle;
import android.provider.Telephony;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Reads notifications, only of the apps the user picked, and only while that switch is on. */
public class AppNotifications extends NotificationListenerService {
    private static final int REMEMBERED = 50;
    private final ExecutorService work = Executors.newSingleThreadExecutor();
    /** An app posts one notification again and again as it changes; only new words count. */
    private final Map<String, Integer> seen = new LinkedHashMap<String, Integer>() {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, Integer> eldest) {
            return size() > REMEMBERED;
        }
    };

    @Override
    public void onNotificationPosted(StatusBarNotification posted) {
        Settings settings = new Settings(this);
        String app = posted.getPackageName();
        if (!settings.appsOn() || !settings.apps().contains(app)) return;
        // The messages app would tell every text a second time.
        if (app.equals(getPackageName()) || app.equals(Telephony.Sms.getDefaultSmsPackage(this))) return;
        Notification notification = posted.getNotification();
        if ((notification.flags & Notification.FLAG_GROUP_SUMMARY) != 0) return;

        Bundle extras = notification.extras;
        CharSequence title = extras.getCharSequence(Notification.EXTRA_TITLE);
        CharSequence full = extras.getCharSequence(Notification.EXTRA_BIG_TEXT);
        CharSequence body = full != null ? full : extras.getCharSequence(Notification.EXTRA_TEXT);
        if (body == null) return;
        String text = (title == null ? "" : title + "\n") + body;
        Integer before = seen.put(posted.getKey(), text.hashCode());
        if (before != null && before == text.hashCode()) return;
        work.execute(() -> Inbox.receive(getApplicationContext(), "app", text, System.currentTimeMillis()));
    }

    @Override
    public void onDestroy() {
        work.shutdown();
        super.onDestroy();
    }
}
