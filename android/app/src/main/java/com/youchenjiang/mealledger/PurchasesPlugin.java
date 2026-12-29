package com.youchenjiang.mealledger;

import android.Manifest;
import android.content.ClipData;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Build;
import android.provider.Telephony;
import android.util.Base64;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.HashSet;
import java.util.Set;

/** What the page can ask of the phone (src/purchases/bridge.ts). */
@CapacitorPlugin(name = "Purchases", permissions = {
    @Permission(alias = "sms", strings = {Manifest.permission.RECEIVE_SMS}),
    @Permission(alias = "notifications", strings = {"android.permission.POST_NOTIFICATIONS"}),
})
public class PurchasesPlugin extends Plugin {
    private final Runnable tellPage = () -> notifyListeners("changed", new JSObject());

    @Override
    public void load() {
        Notifier.createChannels(getContext());
        EveningReceiver.plan(getContext());
        Inbox.onChange = tellPage;
    }

    @Override
    protected void handleOnDestroy() {
        if (Inbox.onChange == tellPage) Inbox.onChange = () -> {};
    }

    private interface Answer {
        JSObject get() throws IOException, JSONException;
    }

    private static void resolve(PluginCall call, Answer answer) {
        try {
            JSObject result = answer.get();
            if (result == null) call.resolve();
            else call.resolve(result);
        } catch (IOException | JSONException e) {
            call.reject(e.getClass().getSimpleName());
        }
    }

    private JSObject currentStatus() throws IOException, JSONException {
        JSONObject status = Storage.read(getContext(), list -> new JSONObject().put("notRead", list.notRead()).put("codes", list.codes()));
        status.put("settings", new Settings(getContext()).json())
            .put("smsAllowed", getPermissionState("sms") == PermissionState.GRANTED)
            .put("notificationsAllowed", Notifier.allowed(getContext()))
            .put("appsAllowed", mayReadNotifications());
        return JSObject.fromJSONObject(status);
    }

    private boolean mayReadNotifications() {
        String enabled = android.provider.Settings.Secure.getString(getContext().getContentResolver(), "enabled_notification_listeners");
        if (enabled == null) return false;
        ComponentName own = new ComponentName(getContext(), AppNotifications.class);
        for (String name : enabled.split(":")) if (own.equals(ComponentName.unflattenFromString(name))) return true;
        return false;
    }

    @PluginMethod
    public void status(PluginCall call) {
        resolve(call, this::currentStatus);
    }

    @PluginMethod
    public void configure(PluginCall call) {
        resolve(call, () -> {
            new Settings(getContext()).change(call.getData());
            EveningReceiver.plan(getContext());
            return currentStatus();
        });
    }

    @PluginMethod
    public void askForSms(PluginCall call) {
        if (getPermissionState("sms") == PermissionState.GRANTED) status(call);
        else requestPermissionForAlias("sms", call, "answered");
    }

    @PluginMethod
    public void askForNotifications(PluginCall call) {
        if (Build.VERSION.SDK_INT < 33 || Notifier.allowed(getContext())) status(call);
        else requestPermissionForAlias("notifications", call, "answered");
    }

    @PermissionCallback
    private void answered(PluginCall call) {
        status(call);
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        getActivity().startActivity(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getContext().getPackageName(), null)));
        call.resolve();
    }

    @PluginMethod
    public void openNotificationAccess(PluginCall call) {
        getActivity().startActivity(new Intent(android.provider.Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS));
        call.resolve();
    }

    /** The apps with an icon, for the user to pick from. The list stays on the phone. */
    @PluginMethod
    public void apps(PluginCall call) {
        PackageManager packages = getContext().getPackageManager();
        Set<String> skipped = new HashSet<>();
        skipped.add(getContext().getPackageName());
        skipped.add(Telephony.Sms.getDefaultSmsPackage(getContext()));
        JSArray apps = new JSArray();
        for (ResolveInfo found : packages.queryIntentActivities(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0)) {
            String id = found.activityInfo.packageName;
            if (!skipped.add(id)) continue;
            apps.put(new JSObject().put("id", id).put("name", found.loadLabel(packages).toString()));
        }
        call.resolve(new JSObject().put("apps", apps));
    }

    @PluginMethod
    public void list(PluginCall call) {
        resolve(call, () -> JSObject.fromJSONObject(Storage.read(getContext(), list -> new JSONObject().put("purchases", list.all()))));
    }

    @PluginMethod
    public void taken(PluginCall call) {
        resolve(call, () -> {
            JSONArray items = call.getData().getJSONArray("items");
            Storage.change(getContext(), list -> {
                for (int i = 0; i < items.length(); i++) list.taken(items.getJSONObject(i).getString("id"), items.getJSONObject(i).getInt("rev"));
                return null;
            });
            return null;
        });
    }

    @PluginMethod
    public void settle(PluginCall call) {
        String id = call.getString("id", "");
        String state = call.getString("state", "");
        resolve(call, () -> {
            JSONObject settled = Storage.change(getContext(), list -> {
                JSONObject item = list.find(id);
                boolean unsure = item != null && item.optString("state").equals(PurchaseList.UNSURE);
                if (unsure && (state.equals(PurchaseList.REMOVED) || state.equals(PurchaseList.WAITING))) list.decide(id, state.equals(PurchaseList.REMOVED));
                else list.settle(id, state, call.getString("answer"), call.getString("shop"), call.getString("amount"));
                return item;
            });
            // Answered in the app, so the question in the notification bar goes.
            if (settled != null && !settled.optString("state").equals(PurchaseList.WAITING)) Notifier.clear(getContext(), Notifier.numberOf(settled));
            return null;
        });
    }

    @PluginMethod
    public void tryText(PluginCall call) {
        boolean show = Boolean.TRUE.equals(call.getBoolean("show", false));
        resolve(call, () -> {
            JSONObject reading = MessageReader.read(getContext(), call.getString("text", ""));
            JSONArray purchases = reading.optJSONArray("purchases");
            if (show && purchases != null && purchases.length() > 0) {
                Notifier.ask(getContext(), purchases.getJSONObject(0).put("id", Notifier.TEST_ID).put("state", PurchaseList.WAITING));
            }
            return JSObject.fromJSONObject(reading);
        });
    }

    /** A web page inside an app cannot download a file, so it goes to the phone's share sheet. */
    @PluginMethod
    public void shareFile(PluginCall call) {
        resolve(call, () -> {
            File folder = new File(getContext().getCacheDir(), "shared");
            if (!folder.isDirectory() && !folder.mkdirs()) throw new IOException("no folder");
            File file = new File(folder, new File(call.getString("name", "mealledger.csv")).getName());
            try (FileOutputStream out = new FileOutputStream(file)) {
                out.write(Base64.decode(call.getString("base64", ""), Base64.DEFAULT));
            }
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
            Intent send = new Intent(Intent.ACTION_SEND).setType(call.getString("type", "text/csv")).putExtra(Intent.EXTRA_STREAM, uri)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            send.setClipData(ClipData.newRawUri("", uri));
            getActivity().startActivity(Intent.createChooser(send, null));
            return null;
        });
    }
}
