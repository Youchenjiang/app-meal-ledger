package com.youchenjiang.mealledger;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/**
 * The purchases read from messages, and what is known about each. Holds no text
 * of any message. Plain logic without Android, so it is tested on its own.
 */
final class PurchaseList {
    static final String WAITING = "waiting";
    static final String FILLED = "filled";
    static final String LEFT = "left";
    static final String UNSURE = "unsure";
    static final String REMOVED = "removed";

    /** Two messages this close with one amount may be about one purchase. */
    static final long SAME_WITHIN_MS = 10 * 60 * 1000L;
    /** What the ledger has taken over is forgotten here after this long. */
    static final long KEEP_MS = 60L * 24 * 60 * 60 * 1000;
    private static final int MOST_NOT_READ = 20;

    private final JSONObject data;

    PurchaseList(JSONObject data) throws JSONException {
        this.data = data;
        if (!data.has("purchases")) data.put("purchases", new JSONArray());
        if (!data.has("shops")) data.put("shops", new JSONObject());
        if (!data.has("notRead")) data.put("notRead", new JSONArray());
    }

    JSONObject json() {
        return data;
    }

    JSONArray all() {
        return data.optJSONArray("purchases");
    }

    JSONArray notRead() {
        return data.optJSONArray("notRead");
    }

    int codes() {
        return data.optInt("codes");
    }

    JSONObject find(String id) {
        for (int i = 0; i < all().length(); i++) {
            JSONObject item = all().optJSONObject(i);
            if (item.optString("id").equals(id)) return item;
        }
        return null;
    }

    /** Adds what a message said was bought. Returns null when it is certainly known already. */
    JSONObject add(String source, String amount, String foreign, String shop, String date, long at) throws JSONException {
        JSONObject twin = twinOf(amount, foreign, at);
        if (twin != null && !twin.optString("source").equals(source) && !shop.isEmpty() && shop.equals(twin.optString("shop"))) {
            // The bank's text and its app told the same purchase.
            return null;
        }
        int number = data.optInt("last") + 1;
        data.put("last", number);
        JSONObject item = new JSONObject()
            .put("id", UUID.randomUUID().toString())
            .put("n", number)
            .put("source", source)
            .put("amount", amount)
            .put("foreign", foreign)
            .put("shop", shop)
            .put("date", date)
            .put("at", at)
            .put("answer", "")
            .put("remembered", false)
            .put("sameAs", "")
            .put("rev", 1)
            .put("taken", 0);
        if (twin == null) {
            fillFromMemory(item);
        } else {
            item.put("state", UNSURE).put("sameAs", twin.optString("id"));
        }
        all().put(item);
        return item;
    }

    private JSONObject twinOf(String amount, String foreign, long at) {
        for (int i = all().length() - 1; i >= 0; i--) {
            JSONObject other = all().optJSONObject(i);
            String state = other.optString("state");
            if (state.equals(REMOVED) || state.equals(UNSURE)) continue;
            if (Math.abs(at - other.optLong("at")) > SAME_WITHIN_MS) continue;
            if (sameAmount(amount, other.optString("amount")) && foreign.equals(other.optString("foreign"))) return other;
        }
        return null;
    }

    static boolean sameAmount(String left, String right) {
        if (left.isEmpty() || right.isEmpty()) return left.equals(right);
        try {
            return new BigDecimal(left).compareTo(new BigDecimal(right)) == 0;
        } catch (NumberFormatException e) {
            return false;
        }
    }

    private void fillFromMemory(JSONObject item) throws JSONException {
        String known = shops().optString(item.optString("shop"), "");
        boolean remembered = !item.optString("shop").isEmpty() && !known.isEmpty();
        item.put("state", remembered ? FILLED : WAITING)
            .put("answer", remembered ? known : "")
            .put("remembered", remembered);
    }

    private JSONObject shops() {
        return data.optJSONObject("shops");
    }

    /** What the user said was bought. */
    JSONObject answer(String id, String answer) throws JSONException {
        JSONObject item = find(id);
        String said = answer.trim();
        if (item == null || said.isEmpty() || item.optString("state").equals(REMOVED)) return null;
        item.put("state", FILLED).put("answer", said).put("remembered", false);
        remember(item.optString("shop"), said);
        return changed(item);
    }

    private void remember(String shop, String answer) throws JSONException {
        if (!shop.isEmpty() && !answer.isEmpty()) shops().put(shop, answer);
    }

    /** One purchase told twice, or two that cost the same. */
    JSONObject decide(String id, boolean same) throws JSONException {
        JSONObject item = find(id);
        if (item == null || !item.optString("state").equals(UNSURE)) return null;
        if (same) {
            JSONObject first = find(item.optString("sameAs"));
            if (first != null && first.optString("shop").isEmpty() && first.optString("state").equals(WAITING) && first.optInt("taken") == 0) {
                first.put("shop", item.optString("shop"));
                fillFromMemory(first);
                changed(first);
            }
            item.put("state", REMOVED);
        } else {
            fillFromMemory(item);
        }
        return changed(item);
    }

    /** What the ledger page decided. It knows this already, so nothing goes back to it. */
    void settle(String id, String state, String answer, String shop, String amount) throws JSONException {
        JSONObject item = find(id);
        if (item == null) return;
        String wasState = item.optString("state");
        if (amount != null && !amount.isEmpty() && item.optString("amount").isEmpty()) {
            // The local price of a foreign one: the ledger still has to record it.
            item.put("amount", amount);
            changed(item);
            if (state.isEmpty() || state.equals(wasState)) return;
        }
        if (state.equals(wasState) && (answer == null || answer.equals(item.optString("answer")))) return;
        boolean inLedger = item.optInt("taken") > 0;
        item.put("state", state);
        if (answer != null) item.put("answer", answer).put("remembered", false);
        if (shop != null && !shop.isEmpty()) item.put("shop", shop);
        if (state.equals(FILLED)) remember(item.optString("shop"), item.optString("answer"));
        changed(item);
        if (inLedger) item.put("taken", item.optInt("rev"));
    }

    void taken(String id, int rev) throws JSONException {
        JSONObject item = find(id);
        if (item != null && rev > item.optInt("taken")) item.put("taken", Math.min(rev, item.optInt("rev")));
    }

    private static JSONObject changed(JSONObject item) throws JSONException {
        return item.put("rev", item.optInt("rev") + 1);
    }

    int waiting() {
        int count = 0;
        for (int i = 0; i < all().length(); i++) {
            String state = all().optJSONObject(i).optString("state");
            if (state.equals(WAITING) || state.equals(UNSURE)) count++;
        }
        return count;
    }

    /** That a message came and was not recorded. Never what it said. */
    void noteNotRead(String why, long at) throws JSONException {
        JSONArray kept = new JSONArray().put(new JSONObject().put("at", at).put("why", why));
        for (int i = 0; i < Math.min(notRead().length(), MOST_NOT_READ - 1); i++) kept.put(notRead().get(i));
        data.put("notRead", kept);
    }

    /** A code is only counted; not even when it came is kept. */
    void noteCode() throws JSONException {
        data.put("codes", codes() + 1);
    }

    void forgetOld(long now) throws JSONException {
        List<JSONObject> kept = new ArrayList<>();
        for (int i = 0; i < all().length(); i++) {
            JSONObject item = all().optJSONObject(i);
            boolean settled = item.optInt("taken") >= item.optInt("rev") || item.optString("state").equals(REMOVED);
            boolean open = item.optString("state").equals(WAITING) || item.optString("state").equals(UNSURE);
            if (open || !settled || now - item.optLong("at") < KEEP_MS) kept.add(item);
        }
        data.put("purchases", new JSONArray(kept));
    }
}
