package com.youchenjiang.mealledger;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.provider.Telephony;
import android.telephony.SmsMessage;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Woken by the phone when a text message arrives, also while the app is closed. */
public class SmsReceiver extends BroadcastReceiver {
    private static final ExecutorService WORK = Executors.newSingleThreadExecutor();

    @Override
    public void onReceive(Context context, Intent intent) {
        if (!Telephony.Sms.Intents.SMS_RECEIVED_ACTION.equals(intent.getAction())) return;
        SmsMessage[] parts = Telephony.Sms.Intents.getMessagesFromIntent(intent);
        if (parts == null || parts.length == 0 || parts[0] == null) return;
        // Who sent it is looked at first. The words of anyone else's message are never touched.
        if (!new Settings(context).readsSender(parts[0].getDisplayOriginatingAddress())) return;

        StringBuilder text = new StringBuilder();
        for (SmsMessage part : parts) if (part != null && part.getDisplayMessageBody() != null) text.append(part.getDisplayMessageBody());
        Context app = context.getApplicationContext();
        PendingResult result = goAsync();
        WORK.execute(() -> {
            try {
                Inbox.receive(app, "sms", text.toString(), System.currentTimeMillis());
            } finally {
                result.finish();
            }
        });
    }
}
