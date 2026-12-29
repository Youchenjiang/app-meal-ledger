package com.youchenjiang.mealledger;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.RemoteInput;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.drawable.Icon;
import android.os.Build;

import org.json.JSONObject;

import java.math.BigDecimal;
import java.text.DecimalFormat;

/** The notifications: the question after a purchase, and the evening's count. */
final class Notifier {
    static final String ASK = "purchases";
    static final String EVENING = "evening";
    static final String ANSWER_KEY = "answer";
    static final String TEST_ID = "test";
    static final int EVENING_ID = 1;
    static final int NOT_READ_ID = 2;
    static final int TEST_NUMBER = 3;
    /** Numbers of purchases start above the fixed ones. */
    private static final int FIRST = 100;
    private static final long DONE_STAYS_MS = 4000;

    private Notifier() {}

    static boolean allowed(Context context) {
        if (Build.VERSION.SDK_INT >= 33 && context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return false;
        return manager(context).areNotificationsEnabled();
    }

    private static NotificationManager manager(Context context) {
        return context.getSystemService(NotificationManager.class);
    }

    static void createChannels(Context context) {
        NotificationChannel ask = new NotificationChannel(ASK, context.getString(R.string.channel_ask), NotificationManager.IMPORTANCE_HIGH);
        ask.setDescription(context.getString(R.string.channel_ask_about));
        NotificationChannel evening = new NotificationChannel(EVENING, context.getString(R.string.channel_evening), NotificationManager.IMPORTANCE_DEFAULT);
        evening.setDescription(context.getString(R.string.channel_evening_about));
        manager(context).createNotificationChannel(ask);
        manager(context).createNotificationChannel(evening);
    }

    static int numberOf(JSONObject purchase) {
        return purchase.optString("id").equals(TEST_ID) ? TEST_NUMBER : FIRST + purchase.optInt("n");
    }

    /** 1280 and 1280.00 are both read as 1,280. */
    static String money(Context context, JSONObject purchase) {
        String amount = purchase.optString("amount");
        if (amount.isEmpty()) return purchase.optString("foreign");
        return context.getString(R.string.money, new DecimalFormat("#,##0.##").format(new BigDecimal(amount)));
    }

    /** Asks what was bought, says what was filled in, or asks whether two are one. */
    static void ask(Context context, JSONObject purchase) {
        String state = purchase.optString("state");
        String money = money(context, purchase);
        String shop = purchase.optString("shop");
        Notification.Builder builder = base(context, ASK);
        if (state.equals(PurchaseList.UNSURE)) {
            builder.setContentTitle(context.getString(R.string.unsure_title, money))
                .setContentText(context.getString(R.string.unsure_text))
                .addAction(action(context, purchase, AnswerReceiver.SAME, R.string.same))
                .addAction(action(context, purchase, AnswerReceiver.DIFFERENT, R.string.different));
        } else if (state.equals(PurchaseList.FILLED)) {
            // Nothing is asked, so nothing pops up.
            builder.setContentTitle(context.getString(R.string.filled_title, money, purchase.optString("answer")))
                .setContentText(context.getString(R.string.filled_text, shop))
                .addAction(typed(context, purchase, R.string.change))
                .setOnlyAlertOnce(true);
            show(context, numberOf(purchase), builder.setGroup("filled").setGroupAlertBehavior(Notification.GROUP_ALERT_SUMMARY).build());
            return;
        } else {
            builder.setContentTitle(context.getString(R.string.ask_title, money))
                .setContentText(shop.isEmpty() ? context.getString(R.string.ask_text) : shop)
                .addAction(typed(context, purchase, R.string.write));
        }
        show(context, numberOf(purchase), builder.build());
    }

    private static Notification.Builder base(Context context, String channel) {
        createChannels(context);
        Intent open = new Intent(context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        // A locked phone shows that something came, not how much was spent where.
        Notification hidden = new Notification.Builder(context, channel)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(context.getString(R.string.locked_title))
            .build();
        return new Notification.Builder(context, channel)
            .setSmallIcon(R.drawable.ic_notification)
            .setColor(context.getColor(R.color.notification))
            .setAutoCancel(true)
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setPublicVersion(hidden)
            .setContentIntent(PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
    }

    private static Intent toReceiver(Context context, JSONObject purchase, String action) {
        // Ahead of the phone's background work: somebody just typed and is looking at it.
        return new Intent(context, AnswerReceiver.class).setAction(action).addFlags(Intent.FLAG_RECEIVER_FOREGROUND)
            .putExtra(AnswerReceiver.ID, purchase.optString("id"))
            .putExtra(AnswerReceiver.NUMBER, numberOf(purchase));
    }

    private static Notification.Action action(Context context, JSONObject purchase, String action, int label) {
        PendingIntent intent = PendingIntent.getBroadcast(context, numberOf(purchase), toReceiver(context, purchase, action),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Action.Builder((Icon) null, context.getString(label), intent).build();
    }

    /** The action with a field to type in, right in the notification. */
    private static Notification.Action typed(Context context, JSONObject purchase, int label) {
        // The typed words are put into this intent by the system, so it has to be open to change.
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
        PendingIntent intent = PendingIntent.getBroadcast(context, numberOf(purchase), toReceiver(context, purchase, AnswerReceiver.ANSWER), flags);
        return new Notification.Action.Builder((Icon) null, context.getString(label), intent)
            .addRemoteInput(new RemoteInput.Builder(ANSWER_KEY).setLabel(context.getString(R.string.what)).build())
            .build();
    }

    /** Takes the place of the question once it is answered, and goes by itself. */
    static void done(Context context, int number, String title) {
        show(context, number, base(context, ASK).setContentTitle(title).setOnlyAlertOnce(true).setTimeoutAfter(DONE_STAYS_MS).build());
    }

    static void notRead(Context context) {
        show(context, NOT_READ_ID, base(context, ASK)
            .setContentTitle(context.getString(R.string.not_read_title))
            .setContentText(context.getString(R.string.not_read_text))
            .build());
    }

    static void evening(Context context, int count) {
        show(context, EVENING_ID, base(context, EVENING)
            .setContentTitle(context.getString(R.string.evening_title, count))
            .setContentText(context.getString(R.string.evening_text))
            .build());
    }

    static void clear(Context context, int number) {
        manager(context).cancel(number);
    }

    private static void show(Context context, int number, Notification notification) {
        if (allowed(context)) manager(context).notify(number, notification);
    }
}
