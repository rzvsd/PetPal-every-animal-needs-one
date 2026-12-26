package com.petpal.app;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.location.Location;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Keeps Memories safe without a PetPal server: photos taken on a walk go to the
 * phone's gallery, and a small copy of the memories goes to the one folder that
 * Android's own backup saves (see res/xml/memories_backup_rules.xml). It also
 * watches over a walk that goes on after PetPal is closed (see WalkGuard).
 */
@CapacitorPlugin(name = "MemoryKeeper")
public class MemoryKeeperPlugin extends Plugin {

    private File folder() throws IOException {
        File folder = new File(getContext().getFilesDir(), "memories");
        if (!folder.isDirectory() && !folder.mkdirs()) throw new IOException("No folder for the copy.");
        return folder;
    }

    private File file(String name) throws IOException {
        if (name == null || !name.matches("[A-Za-z0-9-]+\\.[A-Za-z0-9.-]+")) throw new IOException("Not a file of the copy.");
        return new File(folder(), name);
    }

    @PluginMethod
    public void list(PluginCall call) {
        try {
            JSArray files = new JSArray();
            File[] found = folder().listFiles();
            if (found != null) for (File file : found) files.put(new JSObject().put("name", file.getName()).put("size", file.length()));
            call.resolve(new JSObject().put("files", files));
        } catch (IOException error) {
            call.reject("The copy could not be read.", error);
        }
    }

    @PluginMethod
    public void read(PluginCall call) {
        try {
            File file = file(call.getString("name"));
            byte[] bytes = new byte[(int) file.length()];
            try (FileInputStream in = new FileInputStream(file)) {
                for (int at = 0; at < bytes.length; ) {
                    int count = in.read(bytes, at, bytes.length - at);
                    if (count < 0) throw new IOException("The file ended early.");
                    at += count;
                }
            }
            call.resolve(new JSObject().put("data", Base64.encodeToString(bytes, Base64.NO_WRAP)));
        } catch (IOException error) {
            call.reject("The copy could not be read.", error);
        }
    }

    /** Each file is replaced in one step, so a backup never sees half of one. */
    @PluginMethod
    public void write(PluginCall call) {
        try {
            JSArray files = call.getArray("files", new JSArray());
            for (int i = 0; i < files.length(); i++) {
                JSONObject entry = files.getJSONObject(i);
                File file = file(entry.getString("name"));
                File part = new File(getContext().getCacheDir(), file.getName() + ".part");
                try (FileOutputStream out = new FileOutputStream(part)) {
                    out.write(Base64.decode(entry.getString("data"), Base64.DEFAULT));
                    out.getFD().sync();
                }
                if (!part.renameTo(file)) throw new IOException("The file could not be replaced.");
            }
            call.resolve();
        } catch (IOException | JSONException | IllegalArgumentException error) {
            call.reject("The copy could not be written.", error);
        }
    }

    @PluginMethod
    public void remove(PluginCall call) {
        try {
            JSArray names = call.getArray("names", new JSArray());
            for (int i = 0; i < names.length(); i++) {
                File file = file(names.getString(i));
                if (file.exists() && !file.delete()) throw new IOException("The file could not be deleted.");
            }
            call.resolve();
        } catch (IOException | JSONException error) {
            call.reject("The copy could not be tidied.", error);
        }
    }

    /** Puts a photo beside the phone's other photos. Its own photos need no permission from Android 10 on. */
    @PluginMethod
    public void saveToGallery(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            call.unavailable("The gallery needs a permission on this Android version.");
            return;
        }
        ContentResolver resolver = getContext().getContentResolver();
        Uri uri = null;
        try {
            byte[] photo = Base64.decode(call.getString("data", ""), Base64.DEFAULT);
            ContentValues values = new ContentValues();
            values.put(MediaStore.Images.Media.DISPLAY_NAME, call.getString("name"));
            values.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
            values.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_DCIM + "/Camera");
            values.put(MediaStore.Images.Media.IS_PENDING, 1);
            uri = resolver.insert(MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), values);
            if (uri == null) throw new IOException("The gallery gave no place.");
            try (OutputStream out = resolver.openOutputStream(uri)) {
                if (out == null) throw new IOException("The gallery could not be opened.");
                out.write(photo);
            }
            ContentValues done = new ContentValues();
            done.put(MediaStore.Images.Media.IS_PENDING, 0);
            resolver.update(uri, done, null, null);
            call.resolve();
        } catch (IOException | RuntimeException | OutOfMemoryError error) {
            // A very large photo may not fit in memory; the walk must go on.
            if (uri != null) resolver.delete(uri, null, null);
            call.reject("The photo was not saved in the gallery: " + error.getMessage());
        }
    }

    /** `latitude` and `longitude` say where the walk started; without them it starts now. */
    @PluginMethod
    public void guardWalk(PluginCall call) {
        Double latitude = call.getDouble("latitude");
        Double longitude = call.getDouble("longitude");
        Location home = null;
        if (latitude != null && longitude != null) {
            home = new Location("walk");
            home.setLatitude(latitude);
            home.setLongitude(longitude);
        }
        WalkGuard.start(getContext(), home);
        call.resolve();
    }

    @PluginMethod
    public void releaseWalk(PluginCall call) {
        WalkGuard.release();
        call.resolve();
    }
}
