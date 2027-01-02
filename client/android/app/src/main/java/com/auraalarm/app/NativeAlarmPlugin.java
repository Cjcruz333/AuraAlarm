package com.auraalarm.app;

import android.app.AlarmManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import android.util.Base64;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "NativeAlarm")
public class NativeAlarmPlugin extends Plugin {
    private static final ExecutorService PHOTO_EXECUTOR = Executors.newSingleThreadExecutor();
    private static final int MAX_PHOTO_DIM = 600;

    private static String safeFileName(String alarmId) {
        return alarmId.replaceAll("[^a-zA-Z0-9_-]", "_") + ".jpg";
    }

    private static File getPhotoFile(Context context, String alarmId) {
        File dir = new File(context.getFilesDir(), "alarm_photos");
        if (!dir.exists()) {
            dir.mkdirs();
        }
        return new File(dir, safeFileName(alarmId));
    }

    private static void cachePhotoAsync(Context context, String alarmId, String photoUrl) {
        if (alarmId == null || alarmId.isEmpty()) return;
        final Context appContext = context.getApplicationContext();
        PHOTO_EXECUTOR.execute(() -> {
            File target = getPhotoFile(appContext, alarmId);
            if (photoUrl == null || photoUrl.trim().isEmpty()) {
                if (target.exists()) {
                    target.delete();
                }
                AlarmStorage.updatePhotoPath(appContext, alarmId, "");
                return;
            }
            try {
                byte[] rawBytes = null;
                if (photoUrl.startsWith("data:image/")) {
                    int comma = photoUrl.indexOf(',');
                    if (comma > 0) {
                        rawBytes = Base64.decode(photoUrl.substring(comma + 1), Base64.DEFAULT);
                    }
                } else if (photoUrl.startsWith("http://") || photoUrl.startsWith("https://")) {
                    HttpURLConnection conn = (HttpURLConnection) new URL(photoUrl).openConnection();
                    conn.setConnectTimeout(8000);
                    conn.setReadTimeout(10000);
                    conn.setInstanceFollowRedirects(true);
                    if (conn.getResponseCode() >= 200 && conn.getResponseCode() < 300) {
                        try (InputStream is = conn.getInputStream(); ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
                            byte[] buf = new byte[8192];
                            int read;
                            int total = 0;
                            while ((read = is.read(buf)) != -1 && total < 8 * 1024 * 1024) {
                                bos.write(buf, 0, read);
                                total += read;
                            }
                            rawBytes = bos.toByteArray();
                        }
                    }
                    conn.disconnect();
                }
                if (rawBytes == null || rawBytes.length == 0) return;

                BitmapFactory.Options bounds = new BitmapFactory.Options();
                bounds.inJustDecodeBounds = true;
                BitmapFactory.decodeByteArray(rawBytes, 0, rawBytes.length, bounds);
                int sample = 1;
                while (bounds.outWidth / sample > MAX_PHOTO_DIM * 2 || bounds.outHeight / sample > MAX_PHOTO_DIM * 2) {
                    sample *= 2;
                }
                BitmapFactory.Options opts = new BitmapFactory.Options();
                opts.inSampleSize = sample;
                Bitmap decoded = BitmapFactory.decodeByteArray(rawBytes, 0, rawBytes.length, opts);
                if (decoded == null) return;

                int w = decoded.getWidth();
                int h = decoded.getHeight();
                Bitmap scaled = decoded;
                if (w > MAX_PHOTO_DIM || h > MAX_PHOTO_DIM) {
                    float ratio = Math.min((float) MAX_PHOTO_DIM / w, (float) MAX_PHOTO_DIM / h);
                    scaled = Bitmap.createScaledBitmap(decoded, Math.max(1, Math.round(w * ratio)), Math.max(1, Math.round(h * ratio)), true);
                    if (scaled != decoded) decoded.recycle();
                }

                try (FileOutputStream fos = new FileOutputStream(target)) {
                    scaled.compress(Bitmap.CompressFormat.JPEG, 85, fos);
                }
                scaled.recycle();
                AlarmStorage.updatePhotoPath(appContext, alarmId, target.getAbsolutePath());
            } catch (Exception ignored) {
                // Never fail alarm scheduling if image download/decode fails
            }
        });
    }

    @PluginMethod
    public void scheduleAlarm(PluginCall call) {
        String id = call.getString("id");
        Long triggerTime = call.getLong("triggerTime");
        String label = call.getString("label", "Wake-Up Call");
        String sound = call.getString("sound", "alarm_chime");
        String days = call.getString("days", "");
        String photoUrl = call.getString("photoUrl", "");

        if (id == null || triggerTime == null) {
            call.reject("id and triggerTime are required");
            return;
        }

        Context context = getContext();
        File existingFile = getPhotoFile(context, id);
        String initialPhotoPath = (photoUrl != null && !photoUrl.trim().isEmpty() && existingFile.exists())
            ? existingFile.getAbsolutePath()
            : "";
        AlarmScheduler.scheduleAlarm(context, id, triggerTime, label, sound, days, initialPhotoPath);
        cachePhotoAsync(context, id, photoUrl);

        JSObject ret = new JSObject();
        ret.put("success", true);
        ret.put("id", id);
        ret.put("triggerTime", triggerTime);
        call.resolve(ret);
    }

    @PluginMethod
    public void cancelAlarm(PluginCall call) {
        String id = call.getString("id");
        if (id == null) {
            call.reject("id is required");
            return;
        }

        Context context = getContext();
        AlarmScheduler.cancelAlarm(context, id);

        JSObject ret = new JSObject();
        ret.put("success", true);
        ret.put("id", id);
        call.resolve(ret);
    }

    @PluginMethod
    public void cancelAllAlarms(PluginCall call) {
        Context context = getContext();
        AlarmScheduler.cancelAllAlarms(context);
        JSObject ret = new JSObject();
        ret.put("success", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void setActiveUser(PluginCall call) {
        String userId = call.getString("userId", "");
        AlarmStorage.setActiveUserId(getContext(), userId);
        JSObject ret = new JSObject();
        ret.put("success", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void consumePendingDismissals(PluginCall call) {
        String userId = call.getString("userId", "");
        org.json.JSONArray list = AlarmStorage.consumePendingDismissals(getContext(), userId);
        JSArray out = new JSArray();
        for (int i = 0; i < list.length(); i++) {
            out.put(list.opt(i));
        }
        JSObject ret = new JSObject();
        ret.put("dismissals", out);
        call.resolve(ret);
    }

    @PluginMethod
    public void syncAlarms(PluginCall call) {
        JSArray alarmsArray = call.getArray("alarms");
        Context context = getContext();

        if (alarmsArray == null) {
            call.reject("alarms array is required");
            return;
        }

        try {
            // First cancel all previous to reconcile
            AlarmScheduler.cancelAllAlarms(context);

            int scheduledCount = 0;
            for (int i = 0; i < alarmsArray.length(); i++) {
                JSONObject item = alarmsArray.getJSONObject(i);
                boolean active = item.optBoolean("active", true);
                if (!active) continue;

                String id = item.optString("id");
                long triggerTime = item.optLong("triggerTime", 0);
                String label = item.optString("label", "Wake-Up Alarm");
                String sound = item.optString("sound", "alarm_chime");
                String days = item.optString("days", "");
                String photoUrl = item.optString("photoUrl", "");

                if (id != null && !id.isEmpty() && triggerTime > System.currentTimeMillis()) {
                    File existingFile = getPhotoFile(context, id);
                    String initialPhotoPath = (!photoUrl.trim().isEmpty() && existingFile.exists())
                        ? existingFile.getAbsolutePath()
                        : "";
                    AlarmScheduler.scheduleAlarm(context, id, triggerTime, label, sound, days, initialPhotoPath);
                    cachePhotoAsync(context, id, photoUrl);
                    scheduledCount++;
                }
            }

            JSObject ret = new JSObject();
            ret.put("success", true);
            ret.put("count", scheduledCount);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Failed to sync alarms: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void checkPermissions(PluginCall call) {
        Context context = getContext();
        JSObject ret = new JSObject();

        // 1. Exact Alarm permission (Android 12+)
        boolean exactAlarm = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            exactAlarm = (am != null && am.canScheduleExactAlarms());
        }
        ret.put("exactAlarm", exactAlarm);

        // 2. Notifications permission
        boolean notifications = NotificationManagerCompat.from(context).areNotificationsEnabled();
        ret.put("notifications", notifications);

        // 3. Battery Optimization exemption
        boolean ignoringBattery = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
            ignoringBattery = (pm != null && pm.isIgnoringBatteryOptimizations(context.getPackageName()));
        }
        ret.put("batteryOptimization", ignoringBattery);

        call.resolve(ret);
    }

    @PluginMethod
    public void requestExactAlarmPermission(PluginCall call) {
        Context context = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            try {
                Intent intent = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM);
                intent.setData(Uri.parse("package:" + context.getPackageName()));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(intent);
                call.resolve(new JSObject().put("opened", true));
                return;
            } catch (Exception e) {
                // fallback to general settings
            }
        }
        openAppSettings(call);
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        Context context = getContext();
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                Intent intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                intent.putExtra(Settings.EXTRA_APP_PACKAGE, context.getPackageName());
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(intent);
                call.resolve(new JSObject().put("opened", true));
                return;
            }
        } catch (Exception ignored) {}
        openAppSettings(call);
    }

    @PluginMethod
    public void requestBatteryOptimization(PluginCall call) {
        Context context = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                intent.setData(Uri.parse("package:" + context.getPackageName()));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(intent);
                call.resolve(new JSObject().put("opened", true));
                return;
            } catch (Exception e) {
                try {
                    Intent intent = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    context.startActivity(intent);
                    call.resolve(new JSObject().put("opened", true));
                    return;
                } catch (Exception ignored) {}
            }
        }
        openAppSettings(call);
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        Context context = getContext();
        try {
            Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            intent.setData(Uri.parse("package:" + context.getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(intent);
            call.resolve(new JSObject().put("opened", true));
        } catch (Exception e) {
            call.reject("Could not open settings: " + e.getMessage());
        }
    }
}
