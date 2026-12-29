package com.youchenjiang.mealledger;

import android.app.RemoteInput;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.util.Log;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;

/** What the user typed or pressed on a notification. */
public class AnswerReceiver extends BroadcastReceiver {
    static final String ANSWER = "com.youchenjiang.mealledger.ANSWER";
    static final String SAME = "com.youchenjiang.mealledger.SAME";
    static final String DIFFERENT = "com.youchenjiang.mealledger.DIFFERENT";
    static final String ID = "id";
    static final String NUMBER = "number";

    @Override
    public void onReceive(Context context, Intent intent) {
        String id = intent.getStringExtra(ID);
        int number = intent.getIntExtra(NUMBER, 0);
        String action = intent.getAction();
        if (id == null || action == null) return;
        try {
            if (action.equals(ANSWER)) answer(context, intent, id, number);
            else decide(context, id, number, action.equals(SAME));
        } catch (IOException | JSONException e) {
            Log.w("MealLedger", "An answer could not be saved: " + e.getClass().getSimpleName());
            Notifier.done(context, number, context.getString(R.string.not_saved));
        }
        Inbox.onChange.run();
    }

    private static void answer(Context context, Intent intent, String id, int number) throws IOException, JSONException {
        Bundle typed = RemoteInput.getResultsFromIntent(intent);
        CharSequence said = typed == null ? null : typed.getCharSequence(Notifier.ANSWER_KEY);
        String answer = said == null ? "" : said.toString().trim();
        if (id.equals(Notifier.TEST_ID)) {
            Notifier.done(context, number, context.getString(R.string.test_done, answer));
            return;
        }
        JSONObject saved = Storage.change(context, list -> list.answer(id, answer));
        if (saved != null) {
            Notifier.done(context, number, context.getString(R.string.saved, Notifier.money(context, saved), answer));
            return;
        }
        // An empty answer leaves the question where it was.
        JSONObject open = Storage.read(context, list -> list.find(id));
        if (open == null || open.optString("state").equals(PurchaseList.REMOVED)) Notifier.clear(context, number);
        else Notifier.ask(context, open);
    }

    private static void decide(Context context, String id, int number, boolean same) throws IOException, JSONException {
        JSONObject decided = Storage.change(context, list -> list.decide(id, same));
        if (decided == null || same) Notifier.clear(context, number);
        else Notifier.ask(context, decided);
    }
}
