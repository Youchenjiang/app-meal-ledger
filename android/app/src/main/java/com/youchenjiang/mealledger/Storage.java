package com.youchenjiang.mealledger;

import android.content.Context;
import android.util.AtomicFile;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;

/** The one file the purchases are kept in, in the app's own private folder. */
final class Storage {
    interface Work<T> {
        T on(PurchaseList list) throws JSONException;
    }

    private static final Object LOCK = new Object();

    private Storage() {}

    private static AtomicFile file(Context context) {
        return new AtomicFile(new File(context.getFilesDir(), "purchases.json"));
    }

    private static PurchaseList load(AtomicFile file) throws IOException, JSONException {
        if (!file.getBaseFile().exists()) return new PurchaseList(new JSONObject());
        return new PurchaseList(new JSONObject(new String(file.readFully(), StandardCharsets.UTF_8)));
    }

    static <T> T read(Context context, Work<T> work) throws IOException, JSONException {
        synchronized (LOCK) {
            return work.on(load(file(context)));
        }
    }

    /** Runs the change and writes it, or throws and leaves the file as it was. */
    static <T> T change(Context context, Work<T> work) throws IOException, JSONException {
        synchronized (LOCK) {
            AtomicFile file = file(context);
            PurchaseList list = load(file);
            T result = work.on(list);
            list.forgetOld(System.currentTimeMillis());
            FileOutputStream out = file.startWrite();
            try {
                out.write(list.json().toString().getBytes(StandardCharsets.UTF_8));
                file.finishWrite(out);
            } catch (IOException e) {
                file.failWrite(out);
                throw e;
            }
            return result;
        }
    }
}
