package com.youchenjiang.mealledger;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.json.JSONException;
import org.json.JSONObject;
import org.junit.Before;
import org.junit.Test;

import java.time.ZoneId;
import java.time.ZonedDateTime;

public class PurchaseListTest {
    private static final long NOON = 1_798_000_000_000L;
    private static final long MINUTE = 60_000L;
    private PurchaseList list;

    @Before
    public void empty() throws JSONException {
        list = new PurchaseList(new JSONObject());
    }

    private JSONObject add(String source, String amount, String shop, long at) throws JSONException {
        return list.add(source, amount, "", shop, "2026-12-30", at);
    }

    private static String state(JSONObject item) {
        return item.optString("state");
    }

    @Test
    public void asksAboutANewPurchaseAndRemembersTheShop() throws JSONException {
        JSONObject first = add("sms", "249", "全聯", NOON);
        assertEquals(PurchaseList.WAITING, state(first));
        assertEquals(1, list.waiting());
        list.answer(first.getString("id"), " 買菜 ");
        assertEquals(0, list.waiting());

        JSONObject next = add("sms", "90", "全聯", NOON + 60 * MINUTE);
        assertEquals(PurchaseList.FILLED, state(next));
        assertEquals("買菜", next.getString("answer"));
        assertTrue(next.getBoolean("remembered"));
        assertEquals(PurchaseList.WAITING, state(add("sms", "50", "", NOON + 90 * MINUTE)));
    }

    @Test
    public void countsOnePurchaseToldByTextAndAppOnce() throws JSONException {
        add("sms", "249", "全聯", NOON);
        assertNull(add("app", "249.00", "全聯", NOON + MINUTE));
        assertEquals(1, list.all().length());
    }

    @Test
    public void asksWhenItIsNotCertainThatTwoAreOne() throws JSONException {
        JSONObject first = add("sms", "35", "", NOON);
        JSONObject second = add("app", "35", "7-ELEVEN", NOON + MINUTE);
        assertEquals(PurchaseList.UNSURE, state(second));
        assertEquals(first.getString("id"), second.getString("sameAs"));
        assertEquals(2, list.waiting());

        list.decide(second.getString("id"), true);
        assertEquals(PurchaseList.REMOVED, state(second));
        assertEquals("7-ELEVEN", first.getString("shop"));
        assertEquals(1, list.waiting());
    }

    @Test
    public void keepsTwoRealPurchasesOfOnePrice() throws JSONException {
        add("sms", "35", "7-ELEVEN", NOON);
        JSONObject second = add("sms", "35", "7-ELEVEN", NOON + MINUTE);
        assertEquals(PurchaseList.UNSURE, state(second));
        list.decide(second.getString("id"), false);
        assertEquals(PurchaseList.WAITING, state(second));
        assertEquals(PurchaseList.WAITING, state(add("sms", "35", "7-ELEVEN", NOON + 30 * MINUTE)));
    }

    @Test
    public void anAnswerIsSeenByTheLedgerOnceMore() throws JSONException {
        JSONObject item = add("sms", "249", "", NOON);
        String id = item.getString("id");
        list.taken(id, 1);
        list.answer(id, "午餐");
        assertTrue(item.getInt("rev") > item.getInt("taken"));
        assertNull(list.answer(id, "   "));
        assertEquals("午餐", item.getString("answer"));
    }

    @Test
    public void whatTheLedgerDecidedDoesNotGoBackToIt() throws JSONException {
        JSONObject item = add("sms", "249", "全聯", NOON);
        list.taken(item.getString("id"), 1);
        list.settle(item.getString("id"), PurchaseList.FILLED, "買菜", "全聯", null);
        assertEquals(item.getInt("rev"), item.getInt("taken"));
        int rev = item.getInt("rev");
        list.settle(item.getString("id"), PurchaseList.FILLED, "買菜", "全聯", null);
        assertEquals(rev, item.getInt("rev"));
        assertEquals("買菜", add("sms", "10", "全聯", NOON + 60 * MINUTE).getString("answer"));
    }

    @Test
    public void takesTheLocalPriceOfAForeignPurchase() throws JSONException {
        JSONObject item = list.add("sms", "", "USD 12.5", "", "2026-12-30", NOON);
        list.settle(item.getString("id"), PurchaseList.WAITING, null, null, "400");
        assertEquals("400", item.getString("amount"));
        assertEquals(0, item.getInt("taken"));
    }

    @Test
    public void forgetsOnlyWhatIsSettledAndOld() throws JSONException {
        JSONObject old = add("sms", "1", "", NOON);
        JSONObject open = add("sms", "2", "", NOON);
        list.answer(old.getString("id"), "x");
        list.forgetOld(NOON + PurchaseList.KEEP_MS + 1);
        assertNotNull("not in the ledger yet", list.find(old.getString("id")));
        list.taken(old.getString("id"), old.getInt("rev"));
        list.forgetOld(NOON + PurchaseList.KEEP_MS + 1);
        assertNull(list.find(old.getString("id")));
        assertNotNull(list.find(open.getString("id")));
    }

    @Test
    public void keepsNoTraceOfACodeButANumber() throws JSONException {
        list.noteCode();
        assertEquals("{\"purchases\":[],\"shops\":{},\"notRead\":[],\"codes\":1}".length(), list.json().toString().length());
        for (int i = 0; i < 30; i++) list.noteNotRead("other", i);
        assertEquals(20, list.notRead().length());
        assertEquals(29, list.notRead().getJSONObject(0).getInt("at"));
    }

    @Test
    public void knowsOneSenderInItsWritings() {
        assertEquals("0912345678", Settings.plainSender("+886 912-345-678"));
        assertEquals("0912345678", Settings.plainSender("0912345678"));
        assertEquals(Settings.plainSender("POST"), Settings.plainSender(" Post "));
        assertFalse(Settings.plainSender("0912345678").equals(Settings.plainSender("0912345679")));
    }

    @Test
    public void plansTheNextEvening() {
        ZonedDateTime noon = ZonedDateTime.of(2026, 12, 30, 12, 0, 0, 0, ZoneId.of("Asia/Taipei"));
        assertEquals(noon.plusHours(9).toInstant().toEpochMilli(), (long) EveningReceiver.next("21:00", noon));
        assertEquals(noon.plusHours(33).toInstant().toEpochMilli(), (long) EveningReceiver.next("21:00", noon.plusHours(9)));
        assertNull(EveningReceiver.next("", noon));
    }
}
