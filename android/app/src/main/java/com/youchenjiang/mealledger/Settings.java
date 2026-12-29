package com.youchenjiang.mealledger;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.text.Normalizer;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/** What the user allowed to be read. Everything is off until they turn it on. */
final class Settings {
    static final String DEFAULT_REMINDER = "21:00";

    private final SharedPreferences stored;

    Settings(Context context) {
        stored = context.getSharedPreferences("purchases", Context.MODE_PRIVATE);
    }

    boolean smsOn() {
        return stored.getBoolean("smsOn", false);
    }

    boolean appsOn() {
        return stored.getBoolean("appsOn", false);
    }

    List<String> senders() {
        return list("senders");
    }

    List<String> apps() {
        return list("apps");
    }

    String remindAt() {
        return stored.getString("remindAt", DEFAULT_REMINDER);
    }

    private List<String> list(String key) {
        List<String> items = new ArrayList<>();
        try {
            JSONArray array = new JSONArray(stored.getString(key, "[]"));
            for (int i = 0; i < array.length(); i++) items.add(array.getString(i));
        } catch (JSONException e) {
            // Nothing is read when the choice cannot be.
            items.clear();
        }
        return items;
    }

    boolean readsSender(String address) {
        if (!smsOn() || address == null) return false;
        String came = plainSender(address);
        if (came.isEmpty()) return false;
        for (String sender : senders()) if (plainSender(sender).equals(came)) return true;
        return false;
    }

    /** +886 912-345-678 and 0912345678 are one number. */
    static String plainSender(String address) {
        String plain = Normalizer.normalize(address, Normalizer.Form.NFKC).trim().toLowerCase(Locale.ROOT);
        String digits = plain.replaceAll("[\\s()-]", "");
        if (digits.matches("\\+?\\d+")) return digits.replaceFirst("^(?:\\+|00)886", "0").replaceFirst("^00", "0");
        return plain;
    }

    void change(JSONObject next) throws JSONException {
        SharedPreferences.Editor editor = stored.edit();
        for (String key : new String[] {"smsOn", "appsOn"}) if (next.has(key)) editor.putBoolean(key, next.getBoolean(key));
        for (String key : new String[] {"senders", "apps"}) if (next.has(key)) editor.putString(key, next.getJSONArray(key).toString());
        if (next.has("remindAt")) editor.putString("remindAt", next.getString("remindAt"));
        editor.commit();
    }

    JSONObject json() throws JSONException {
        return new JSONObject()
            .put("smsOn", smsOn())
            .put("senders", new JSONArray(senders()))
            .put("appsOn", appsOn())
            .put("apps", new JSONArray(apps()))
            .put("remindAt", remindAt());
    }
}
