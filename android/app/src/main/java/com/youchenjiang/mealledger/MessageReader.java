package com.youchenjiang.mealledger;

import android.content.Context;

import app.cash.quickjs.QuickJs;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;

/**
 * Reads one message with the same rules the page has (src/purchases/nativeReader.ts,
 * built into assets/purchase-reader.js). The text is handed in, read and let go.
 */
final class MessageReader {
    private MessageReader() {}

    static JSONObject read(Context context, String text) throws IOException, JSONException {
        String rules = asset(context, "purchase-reader.js");
        try (QuickJs engine = QuickJs.create()) {
            engine.evaluate(rules, "purchase-reader.js");
            Object answer = engine.evaluate("readMessageAsJson(" + JSONObject.quote(text) + "," + JSONObject.quote(LocalDate.now().toString()) + ")");
            return new JSONObject(String.valueOf(answer));
        }
    }

    private static String asset(Context context, String name) throws IOException {
        try (InputStream in = context.getAssets().open(name)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[16384];
            for (int n = in.read(buffer); n > 0; n = in.read(buffer)) out.write(buffer, 0, n);
            return out.toString(StandardCharsets.UTF_8.name());
        }
    }
}
