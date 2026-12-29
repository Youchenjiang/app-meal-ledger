package com.youchenjiang.mealledger;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.util.Log;

import org.json.JSONException;

import java.io.IOException;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZonedDateTime;
import java.time.format.DateTimeParseException;

/** Once an evening, says how many purchases still wait for a name. */
public class EveningReceiver extends BroadcastReceiver {
    static final String EVENING = "com.youchenjiang.mealledger.EVENING";

    @Override
    public void onReceive(Context context, Intent intent) {
        // The other reasons to be here are a restart, an update and a changed clock, which clear alarms.
        if (EVENING.equals(intent.getAction())) {
            try {
                int count = Storage.read(context, PurchaseList::waiting);
                if (count > 0) Notifier.evening(context, count);
            } catch (IOException | JSONException e) {
                Log.w("MealLedger", "The list could not be read: " + e.getClass().getSimpleName());
            }
        }
        plan(context);
    }

    static void plan(Context context) {
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        PendingIntent intent = PendingIntent.getBroadcast(context, 0, new Intent(context, EveningReceiver.class).setAction(EVENING),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        alarms.cancel(intent);
        Settings settings = new Settings(context);
        if (!settings.smsOn() && !settings.appsOn()) return;
        Long at = next(settings.remindAt(), ZonedDateTime.now());
        // Not to the minute on purpose: an exact alarm needs a permission of its own.
        if (at != null) alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, intent);
    }

    static Long next(String remindAt, ZonedDateTime now) {
        try {
            LocalTime time = LocalTime.parse(remindAt);
            LocalDate day = now.toLocalTime().isBefore(time) ? now.toLocalDate() : now.toLocalDate().plusDays(1);
            return day.atTime(time).atZone(now.getZone()).toInstant().toEpochMilli();
        } catch (DateTimeParseException e) {
            return null;
        }
    }
}
