package com.mediatrash;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.MediaStore;

import com.facebook.react.bridge.ActivityEventListener;
import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.BaseActivityEventListener;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.ReadableArray;
import com.facebook.react.bridge.WritableMap;

import java.io.InputStream;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MediaTrashModule extends ReactContextBaseJavaModule {
    private static final int TRASH_REQUEST = 4711;

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private Promise pending;

    private final ActivityEventListener listener = new BaseActivityEventListener() {
        @Override
        public void onActivityResult(Activity activity, int requestCode, int resultCode, Intent data) {
            if (requestCode != TRASH_REQUEST || pending == null) {
                return;
            }
            // true only when the user pressed "Allow" in the system dialog.
            pending.resolve(resultCode == Activity.RESULT_OK);
            pending = null;
        }
    };

    public MediaTrashModule(ReactApplicationContext context) {
        super(context);
        context.addActivityEventListener(listener);
    }

    @Override
    public String getName() {
        return "MediaTrash";
    }

    private static Uri uriFor(String id, boolean isVideo) {
        Uri collection = isVideo
                ? MediaStore.Video.Media.EXTERNAL_CONTENT_URI
                : MediaStore.Images.Media.EXTERNAL_CONTENT_URI;
        return ContentUris.withAppendedId(collection, Long.parseLong(id));
    }

    /** Resolves with { size, hash, favorite } of the file's real content. */
    @ReactMethod
    public void fingerprint(String id, boolean isVideo, Promise promise) {
        executor.execute(() -> {
            try {
                ContentResolver resolver = getReactApplicationContext().getContentResolver();
                Uri uri = uriFor(id, isVideo);

                MessageDigest digest = MessageDigest.getInstance("SHA-256");
                long size = 0;
                byte[] buffer = new byte[256 * 1024];
                try (InputStream in = resolver.openInputStream(uri)) {
                    if (in == null) {
                        throw new IllegalStateException("Cannot open " + uri);
                    }
                    int read;
                    while ((read = in.read(buffer)) != -1) {
                        digest.update(buffer, 0, read);
                        size += read;
                    }
                }

                StringBuilder hex = new StringBuilder();
                for (byte b : digest.digest()) {
                    hex.append(String.format("%02x", b & 0xff));
                }

                boolean favorite = false;
                String[] columns = {MediaStore.MediaColumns.IS_FAVORITE};
                try (Cursor cursor = resolver.query(uri, columns, null, null, null)) {
                    if (cursor != null && cursor.moveToFirst()) {
                        favorite = cursor.getInt(0) == 1;
                    }
                }

                WritableMap result = Arguments.createMap();
                result.putDouble("size", (double) size);
                result.putString("hash", hex.toString());
                result.putBoolean("favorite", favorite);
                promise.resolve(result);
            } catch (Exception e) {
                promise.reject("E_FINGERPRINT", e);
            }
        });
    }

    /** Shows the system dialog and moves the items to the Trash (not a permanent delete). */
    @ReactMethod
    public void moveToTrash(ReadableArray photoIds, ReadableArray videoIds, Promise promise) {
        Activity activity = getReactApplicationContext().getCurrentActivity();
        if (activity == null) {
            promise.reject("E_NO_ACTIVITY", "App is not in the foreground");
            return;
        }
        if (pending != null) {
            promise.reject("E_BUSY", "A delete request is already open");
            return;
        }
        try {
            List<Uri> uris = new ArrayList<>();
            for (int i = 0; i < photoIds.size(); i++) {
                uris.add(uriFor(photoIds.getString(i), false));
            }
            for (int i = 0; i < videoIds.size(); i++) {
                uris.add(uriFor(videoIds.getString(i), true));
            }
            PendingIntent request = MediaStore.createTrashRequest(
                    activity.getContentResolver(), uris, true);
            pending = promise;
            activity.startIntentSenderForResult(
                    request.getIntentSender(), TRASH_REQUEST, null, 0, 0, 0);
        } catch (Exception e) {
            pending = null;
            promise.reject("E_TRASH", e);
        }
    }
}
