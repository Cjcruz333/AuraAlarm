package com.auraalarm.app;

import android.content.Context;
import android.content.SharedPreferences;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.util.ArrayList;
import java.util.List;

public class AlarmStorage {
    private static final String PREF_NAME = "aura_native_alarms_pref";
    private static final String KEY_ALARMS = "active_alarms_json";
    private static final String KEY_PENDING_DISMISSALS = "pending_dismissals_json";
    private static final String KEY_ACTIVE_USER_ID = "active_user_id";

    public static class StoredAlarm {
        public String id;
        public long triggerTime;
        public String label;
        public String sound;
        public String days;
        public String photoPath;
        public boolean active;

        public StoredAlarm(String id, long triggerTime, String label, String sound, String days, boolean active) {
            this(id, triggerTime, label, sound, days, "", active);
        }

        public StoredAlarm(String id, long triggerTime, String label, String sound, String days, String photoPath, boolean active) {
            this.id = id;
            this.triggerTime = triggerTime;
            this.label = label;
            this.sound = sound;
            this.days = days;
            this.photoPath = photoPath != null ? photoPath : "";
            this.active = active;
        }

        public JSONObject toJson() throws JSONException {
            JSONObject obj = new JSONObject();
            obj.put("id", id);
            obj.put("triggerTime", triggerTime);
            obj.put("label", label);
            obj.put("sound", sound);
            obj.put("days", days);
            obj.put("photoPath", photoPath != null ? photoPath : "");
            obj.put("active", active);
            return obj;
        }

        public static StoredAlarm fromJson(JSONObject obj) {
            return new StoredAlarm(
                obj.optString("id", ""),
                obj.optLong("triggerTime", 0),
                obj.optString("label", "Alarm"),
                obj.optString("sound", "alarm_chime"),
                obj.optString("days", ""),
                obj.optString("photoPath", ""),
                obj.optBoolean("active", true)
            );
        }
    }

    public static synchronized void updatePhotoPath(Context context, String alarmId, String photoPath) {
        if (alarmId == null || alarmId.isEmpty()) return;
        List<StoredAlarm> alarms = getAlarms(context);
        boolean changed = false;
        for (StoredAlarm a : alarms) {
            if (alarmId.equals(a.id)) {
                a.photoPath = photoPath != null ? photoPath : "";
                changed = true;
            }
        }
        if (changed) {
            persistAlarms(context, alarms);
        }
    }

    public static synchronized String findPhotoPath(Context context, String alarmId) {
        if (alarmId == null || alarmId.isEmpty()) return "";
        List<StoredAlarm> alarms = getAlarms(context);
        for (StoredAlarm a : alarms) {
            if (alarmId.equals(a.id) && a.photoPath != null) {
                return a.photoPath;
            }
        }
        return "";
    }

    public static synchronized void saveAlarm(Context context, StoredAlarm alarm) {
        List<StoredAlarm> alarms = getAlarms(context);
        alarms.removeIf(a -> a.id.equals(alarm.id));
        if (alarm.active) {
            alarms.add(alarm);
        }
        persistAlarms(context, alarms);
    }

    public static synchronized void removeAlarm(Context context, String id) {
        List<StoredAlarm> alarms = getAlarms(context);
        alarms.removeIf(a -> a.id.equals(id));
        persistAlarms(context, alarms);
    }

    public static synchronized void clearAll(Context context) {
        SharedPreferences sp = context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
        sp.edit().remove(KEY_ALARMS).apply();
    }

    public static synchronized void setActiveUserId(Context context, String userId) {
        SharedPreferences sp = context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
        sp.edit().putString(KEY_ACTIVE_USER_ID, userId != null ? userId.trim() : "").apply();
    }

    public static synchronized String getActiveUserId(Context context) {
        SharedPreferences sp = context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
        return sp.getString(KEY_ACTIVE_USER_ID, "");
    }

    public static synchronized void recordPendingDismissal(Context context, String alarmId, long dismissedAtMs, int tzOffsetMinutes) {
        if (alarmId == null || alarmId.trim().isEmpty()) return;
        if (alarmId.startsWith("snooze_") || alarmId.startsWith("guest-") || alarmId.startsWith("test")) return;
        String userId = getActiveUserId(context);
        if (userId == null || userId.isEmpty()) return;

        SharedPreferences sp = context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
        String raw = sp.getString(KEY_PENDING_DISMISSALS, "[]");
        try {
            JSONArray arr = new JSONArray(raw);
            JSONObject entry = new JSONObject();
            entry.put("alarmId", alarmId);
            entry.put("userId", userId);
            entry.put("dismissedAtMs", dismissedAtMs);
            entry.put("tzOffsetMinutes", tzOffsetMinutes);
            arr.put(entry);

            // Keep at most the latest 50 entries
            JSONArray trimmed = new JSONArray();
            int start = Math.max(0, arr.length() - 50);
            for (int i = start; i < arr.length(); i++) {
                trimmed.put(arr.get(i));
            }
            sp.edit().putString(KEY_PENDING_DISMISSALS, trimmed.toString()).apply();
        } catch (JSONException ignored) {}
    }

    public static synchronized JSONArray consumePendingDismissals(Context context, String expectedUserId) {
        JSONArray matched = new JSONArray();
        if (expectedUserId == null || expectedUserId.trim().isEmpty()) {
            return matched;
        }
        String targetUserId = expectedUserId.trim();
        SharedPreferences sp = context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
        String raw = sp.getString(KEY_PENDING_DISMISSALS, "[]");
        try {
            JSONArray arr = new JSONArray(raw);
            JSONArray remaining = new JSONArray();
            for (int i = 0; i < arr.length(); i++) {
                JSONObject item = arr.optJSONObject(i);
                if (item == null) continue;
                if (targetUserId.equals(item.optString("userId", ""))) {
                    matched.put(item);
                } else {
                    remaining.put(item);
                }
            }
            sp.edit().putString(KEY_PENDING_DISMISSALS, remaining.toString()).apply();
        } catch (JSONException ignored) {}
        return matched;
    }

    public static synchronized List<StoredAlarm> getAlarms(Context context) {
        List<StoredAlarm> list = new ArrayList<>();
        SharedPreferences sp = context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
        String raw = sp.getString(KEY_ALARMS, "[]");
        try {
            JSONArray arr = new JSONArray(raw);
            for (int i = 0; i < arr.length(); i++) {
                list.add(StoredAlarm.fromJson(arr.getJSONObject(i)));
            }
        } catch (JSONException e) {
            e.printStackTrace();
        }
        return list;
    }

    private static void persistAlarms(Context context, List<StoredAlarm> alarms) {
        SharedPreferences sp = context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
        JSONArray arr = new JSONArray();
        for (StoredAlarm a : alarms) {
            try {
                arr.put(a.toJson());
            } catch (JSONException ignored) {}
        }
        sp.edit().putString(KEY_ALARMS, arr.toString()).apply();
    }
}
