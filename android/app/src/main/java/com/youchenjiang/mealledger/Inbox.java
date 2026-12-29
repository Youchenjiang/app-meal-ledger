package com.youchenjiang.mealledger;

import android.content.Context;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

/** What happens to a message from a sender or an app the user chose. */
final class Inbox {
    private static final String TAG = "MealLedger";
    /** Tells the open page, if there is one, that the list changed. */
    static volatile Runnable onChange = () -> {};

    private Inbox() {}

    static void receive(Context context, String source, String text, long at) {
        try {
            JSONObject reading = MessageReader.read(context, text);
            switch (reading.getString("kind")) {
                case "code":
                    Storage.change(context, list -> {
                        list.noteCode();
                        return null;
                    });
                    break;
                case "purchase":
                    record(context, source, reading.getJSONArray("purchases"), at);
                    break;
                case "unknown":
                    notRead(context, "unknown", at);
                    Notifier.notRead(context);
                    break;
                default:
                    notRead(context, "other", at);
            }
        } catch (IOException | JSONException | RuntimeException e) {
            // Only the kind of failure: a message must never end up in a log.
            Log.w(TAG, "A message could not be read: " + e.getClass().getSimpleName());
            try {
                notRead(context, "unknown", at);
                Notifier.notRead(context);
            } catch (IOException | JSONException again) {
                Log.w(TAG, "The list could not be written: " + again.getClass().getSimpleName());
            }
        }
        onChange.run();
    }

    private static void notRead(Context context, String why, long at) throws IOException, JSONException {
        Storage.change(context, list -> {
            list.noteNotRead(why, at);
            return null;
        });
    }

    private static void record(Context context, String source, JSONArray purchases, long at) throws IOException, JSONException {
        List<JSONObject> added = Storage.change(context, list -> {
            List<JSONObject> items = new ArrayList<>();
            for (int i = 0; i < purchases.length(); i++) {
                JSONObject said = purchases.getJSONObject(i);
                String date = said.optString("date");
                JSONObject item = list.add(source, said.optString("amount"), said.optString("foreign"), said.optString("shop"),
                    date.isEmpty() ? LocalDate.now().toString() : date, at);
                if (item != null) items.add(item);
            }
            return items;
        });
        for (JSONObject item : added) Notifier.ask(context, item);
    }
}
