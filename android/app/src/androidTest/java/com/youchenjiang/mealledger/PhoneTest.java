package com.youchenjiang.mealledger;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.RemoteInput;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.service.notification.StatusBarNotification;

import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;

import java.io.File;
import java.nio.file.Files;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

/**
 * One check after another, run by scripts/android/try-on-emulator.sh, which
 * sends the text messages in between. Everything in them is made up.
 */
@RunWith(AndroidJUnit4.class)
public class PhoneTest {
    private final Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();

    private interface Check {
        boolean holds() throws Exception;
    }

    private static void eventually(String what, Check check) throws Exception {
        for (int i = 0; i < 40; i++) {
            if (check.holds()) return;
            Thread.sleep(500);
        }
        throw new AssertionError(what);
    }

    private JSONArray purchases() throws Exception {
        return Storage.read(context, PurchaseList::all);
    }

    private JSONObject last() throws Exception {
        JSONArray all = purchases();
        return all.getJSONObject(all.length() - 1);
    }

    private Notification notification(int number) {
        for (StatusBarNotification shown : context.getSystemService(NotificationManager.class).getActiveNotifications()) {
            if (shown.getId() == number) return shown.getNotification();
        }
        return null;
    }

    private static String title(Notification notification) {
        return String.valueOf(notification.extras.getCharSequence(Notification.EXTRA_TITLE));
    }

    /** What the system does when the user types into the notification and presses send. */
    private void type(Notification notification, String words) throws Exception {
        Notification.Action action = notification.actions[0];
        Bundle typed = new Bundle();
        typed.putCharSequence(action.getRemoteInputs()[0].getResultKey(), words);
        Intent fill = new Intent();
        RemoteInput.addResultsToIntent(action.getRemoteInputs(), fill, typed);
        action.actionIntent.send(context, 0, fill);
    }

    private String inPage(ActivityScenario<MainActivity> app, String script) throws Exception {
        AtomicReference<String> answer = new AtomicReference<>();
        CountDownLatch done = new CountDownLatch(1);
        app.onActivity(activity -> activity.getBridge().getWebView().evaluateJavascript(script, value -> {
            answer.set(value);
            done.countDown();
        }));
        assertTrue("the page does not answer", done.await(20, TimeUnit.SECONDS));
        return answer.get();
    }

    @Test
    public void saysWhatToUpdate() throws Exception {
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            eventually("the page that explains it", () -> inPage(app, "document.body.innerText").contains("WebView"));
        }
    }

    /** Nothing sticks out at the side or lies under the clock, on the pages this app adds to. */
    @Test
    public void fitsTheScreen() throws Exception {
        String measure = "(() => { const wide = [...document.querySelectorAll('.workspace *')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > innerWidth + 1; })"
            + ".filter(e => !e.closest('.settings-tabs')).map(e => e.className || e.tagName);"
            + "const top = document.querySelector('.workspace').getBoundingClientRect().top; const box = document.querySelector('.purchases-panel, .purchase-settings').getBoundingClientRect();"
            + "return JSON.stringify({ screen: innerWidth + 'x' + innerHeight, wide: wide.slice(0, 5), top, inset: getComputedStyle(document.documentElement).getPropertyValue('--safe-area-inset-top'), panel: [box.left, box.top, box.right, box.bottom].map(Math.round) }); })()";
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            for (String path : new String[] {"/", "/settings#purchases"}) {
                inPage(app, "location.href = '" + path + "'; 1");
                Thread.sleep(4000);
                String measured = inPage(app, measure);
                android.util.Log.i("MealLedgerTest", path + " " + measured);
                assertTrue(path + " " + measured, measured.contains("wide\\\":[]"));
            }
        }
    }

    @Test
    public void setUp() throws Exception {
        new Settings(context).change(new JSONObject()
            .put("smsOn", true)
            .put("senders", new JSONArray().put("+886912345678")));
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            eventually("the page opens", () -> inPage(app, "String(document.querySelectorAll('nav button, nav a').length > 0)").contains("true"));
            inPage(app, "localStorage.setItem('mealledger.manual-ledger.accounts', JSON.stringify([{id:'card',name:'測試銀行 VISA',currency:'TWD'}]));"
                + "localStorage.setItem('mealledger.purchases.account','card'); location.reload(); 1");
            Thread.sleep(3000);
            assertEquals("\"card\"", inPage(app, "JSON.parse(localStorage.getItem('mealledger.manual-ledger.accounts'))[0].id"));
        }
    }

    @Test
    public void askedWhatWasBought() throws Exception {
        eventually("the message is recorded", () -> purchases().length() == 1);
        assertEquals("249", last().getString("amount"));
        assertEquals(PurchaseList.WAITING, last().getString("state"));
        Notification asked = notification(Notifier.numberOf(last()));
        assertNotNull("no notification", asked);
        assertTrue(title(asked), title(asked).contains("249") && title(asked).contains("買了什麼"));
        assertEquals(NotificationManager.IMPORTANCE_HIGH, context.getSystemService(NotificationManager.class).getNotificationChannel(Notifier.ASK).getImportance());
        // A locked screen shows neither the amount nor the shop.
        assertFalse(title(asked.publicVersion).contains("249"));
    }

    @Test
    public void answersInTheNotification() throws Exception {
        type(notification(Notifier.numberOf(last())), "午餐便當");
        eventually("the answer is kept", () -> last().getString("answer").equals("午餐便當"));
        assertEquals(PurchaseList.FILLED, last().getString("state"));
    }

    @Test
    public void ignoresOtherSenders() throws Exception {
        assertEquals(1, purchases().length());
        assertEquals(0, (int) Storage.read(context, list -> list.notRead().length()));
    }

    @Test
    public void keepsNothingOfACode() throws Exception {
        eventually("it is counted", () -> Storage.read(context, PurchaseList::codes) == 1);
        assertEquals(1, purchases().length());
        String kept = new String(Files.readAllBytes(new File(context.getFilesDir(), "purchases.json").toPath()), "UTF-8");
        assertFalse(kept.contains("483920") || kept.contains("555") || kept.contains("蝦皮"));
    }

    @Test
    public void answersTheShop() throws Exception {
        eventually("the message is recorded", () -> purchases().length() == 2);
        assertEquals("全聯", last().getString("shop"));
        type(notification(Notifier.numberOf(last())), "買菜");
        eventually("the answer is kept", () -> last().getString("answer").equals("買菜"));
    }

    @Test
    public void remembersTheShop() throws Exception {
        eventually("the message is recorded", () -> purchases().length() == 3);
        assertEquals("買菜", last().getString("answer"));
        assertTrue(last().getBoolean("remembered"));
        assertTrue(title(notification(Notifier.numberOf(last()))).contains("買菜"));
    }

    @Test
    public void asksWhetherTwoAreOne() throws Exception {
        eventually("the message is recorded", () -> purchases().length() == 4);
        assertEquals(PurchaseList.UNSURE, last().getString("state"));
        Notification asked = notification(Notifier.numberOf(last()));
        assertEquals(2, asked.actions.length);
        asked.actions[1].actionIntent.send();
        eventually("it counts as another one", () -> last().getString("state").equals(PurchaseList.FILLED));
    }

    @Test
    public void saysItWasNotUnderstood() throws Exception {
        eventually("it is noted", () -> Storage.read(context, list -> list.notRead().length()) == 1);
        assertEquals(4, purchases().length());
        assertNotNull(notification(Notifier.NOT_READ_ID));
    }

    @Test
    public void readsAPickedAppOnly() throws Exception {
        String service = context.getPackageName() + "/" + AppNotifications.class.getName();
        InstrumentationRegistry.getInstrumentation().getUiAutomation().executeShellCommand("cmd notification allow_listener " + service).close();
        Thread.sleep(3000);
        String shell = "cmd notification post -t 推播銀行 %s 您的VISA金融卡末四碼1234消費66元";
        InstrumentationRegistry.getInstrumentation().getUiAutomation().executeShellCommand(String.format(shell, "one")).close();
        Thread.sleep(4000);
        assertEquals("read before it was picked", 4, purchases().length());

        new Settings(context).change(new JSONObject().put("appsOn", true).put("apps", new JSONArray().put("com.android.shell")));
        InstrumentationRegistry.getInstrumentation().getUiAutomation().executeShellCommand(String.format(shell, "two")).close();
        eventually("the picked app is read", () -> purchases().length() == 5);
        assertEquals("66", last().getString("amount"));
        assertEquals("app", last().getString("source"));
        new Settings(context).change(new JSONObject().put("appsOn", false));
    }

    @Test
    public void remindsInTheEvening() throws Exception {
        assertEquals(1, (int) Storage.read(context, PurchaseList::waiting));
        context.sendBroadcast(new Intent(context, EveningReceiver.class).setAction(EveningReceiver.EVENING));
        eventually("the reminder shows", () -> notification(Notifier.EVENING_ID) != null);
        assertTrue(title(notification(Notifier.EVENING_ID)).contains("1 筆"));
    }

    @Test
    public void ledgerHasThemAll() throws Exception {
        String count = "JSON.parse(localStorage.getItem('mealledger.manual-ledger.records')||'[]').filter(r=>r.recordState==='active').map(r=>r.amount+r.itemName).join()";
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            eventually("all five are in the ledger", () -> {
                String ledger = inPage(app, count);
                return ledger.contains("249午餐便當") && ledger.contains("90買菜") && ledger.split("120買菜", -1).length == 3 && ledger.contains("66");
            });
            eventually("the phone knows that", () -> last().getInt("taken") == last().getInt("rev"));
            assertTrue("one is still open", inPage(app, "String(document.querySelectorAll('.purchases-panel form').length)").contains("1"));
        }
        // Opened again, nothing is there twice.
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            Thread.sleep(5000);
            assertEquals("5", inPage(app, "JSON.parse(localStorage.getItem('mealledger.manual-ledger.records')).length"));
        }
    }
}
