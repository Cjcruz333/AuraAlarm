package com.auraalarm.app;

import android.app.KeyguardManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.TextView;
import android.widget.Toast;
import androidx.appcompat.app.AppCompatActivity;
import java.io.File;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class AlarmScreenActivity extends AppCompatActivity {
    private static final ExecutorService IMAGE_LOADER = Executors.newSingleThreadExecutor();
    private String alarmId = "";
    private String label = "Wake-Up Call";
    private String photoPath = "";
    private ImageView photoView;

    private final BroadcastReceiver closeReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (AlarmService.ACTION_STOP_ALARM_SCREEN.equals(intent.getAction())) {
                finish();
            } else if (Intent.ACTION_USER_PRESENT.equals(intent.getAction())) {
                refreshAlarmPhoto();
            }
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Turn screen on and show over lock screen
        setupLockScreenFlags();

        setContentView(R.layout.activity_alarm_screen);

        if (getIntent() != null) {
            alarmId = getIntent().getStringExtra("alarmId");
            String extraLabel = getIntent().getStringExtra("label");
            if (extraLabel != null && !extraLabel.trim().isEmpty()) {
                label = extraLabel;
            }
            String extraPhoto = getIntent().getStringExtra("photoPath");
            if (extraPhoto != null && !extraPhoto.trim().isEmpty()) {
                photoPath = extraPhoto;
            }
        }
        if (photoPath.isEmpty() && alarmId != null && !alarmId.isEmpty()) {
            photoPath = AlarmStorage.findPhotoPath(this, alarmId);
        }

        photoView = findViewById(R.id.alarm_photo);
        refreshAlarmPhoto();

        TextView labelView = findViewById(R.id.alarm_label);
        if (labelView != null) {
            labelView.setText(label);
        }

        Button btnDismiss = findViewById(R.id.btn_dismiss);
        if (btnDismiss != null) {
            btnDismiss.setOnClickListener(v -> handleDismiss());
        }

        Button btnSnooze = findViewById(R.id.btn_snooze);
        if (btnSnooze != null) {
            btnSnooze.setOnClickListener(v -> handleSnooze());
        }

        // Register receiver to auto-close if dismissed from notification, and refresh photo on unlock
        IntentFilter filter = new IntentFilter();
        filter.addAction(AlarmService.ACTION_STOP_ALARM_SCREEN);
        filter.addAction(Intent.ACTION_USER_PRESENT);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(closeReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
        } else {
            registerReceiver(closeReceiver, filter);
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        refreshAlarmPhoto();
    }

    private void refreshAlarmPhoto() {
        if (photoView == null) return;
        KeyguardManager km = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
        boolean isLocked = (km != null && km.isKeyguardLocked());
        if (isLocked || photoPath == null || photoPath.trim().isEmpty()) {
            photoView.setImageResource(R.drawable.alarm_default_art);
            return;
        }
        final String targetPath = photoPath;
        IMAGE_LOADER.execute(() -> {
            try {
                File f = new File(targetPath);
                if (!f.exists() || !f.isFile()) {
                    runOnUiThread(() -> {
                        if (photoView != null) photoView.setImageResource(R.drawable.alarm_default_art);
                    });
                    return;
                }
                BitmapFactory.Options bounds = new BitmapFactory.Options();
                bounds.inJustDecodeBounds = true;
                BitmapFactory.decodeFile(targetPath, bounds);
                int sample = 1;
                while (bounds.outWidth / sample > 600 || bounds.outHeight / sample > 600) {
                    sample *= 2;
                }
                BitmapFactory.Options opts = new BitmapFactory.Options();
                opts.inSampleSize = sample;
                final Bitmap bmp = BitmapFactory.decodeFile(targetPath, opts);
                runOnUiThread(() -> {
                    if (photoView == null) return;
                    KeyguardManager currentKm = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
                    boolean lockedNow = (currentKm != null && currentKm.isKeyguardLocked());
                    if (!lockedNow && bmp != null) {
                        photoView.setImageBitmap(bmp);
                    } else {
                        photoView.setImageResource(R.drawable.alarm_default_art);
                    }
                });
            } catch (Exception ignored) {
                runOnUiThread(() -> {
                    if (photoView != null) photoView.setImageResource(R.drawable.alarm_default_art);
                });
            }
        });
    }

    private void setupLockScreenFlags() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
            KeyguardManager km = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
            if (km != null) {
                km.requestDismissKeyguard(this, null);
            }
        } else {
            getWindow().addFlags(
                WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED |
                WindowManager.LayoutParams.FLAG_DISMISS_KEYGUARD |
                WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON |
                WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
            );
        }

        // Full screen immersive UI
        getWindow().getDecorView().setSystemUiVisibility(
            View.SYSTEM_UI_FLAG_LAYOUT_STABLE |
            View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN |
            View.SYSTEM_UI_FLAG_FULLSCREEN |
            View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
        );
    }

    private void handleDismiss() {
        Intent dismissIntent = new Intent(this, AlarmService.class);
        dismissIntent.setAction(AlarmService.ACTION_DISMISS);
        dismissIntent.putExtra("alarmId", alarmId);
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
            startForegroundService(dismissIntent);
        } else {
            startService(dismissIntent);
        }
        Toast.makeText(this, "Alarm dismissed", Toast.LENGTH_SHORT).show();
        finish();
    }

    private void handleSnooze() {
        Intent snoozeIntent = new Intent(this, AlarmService.class);
        snoozeIntent.setAction(AlarmService.ACTION_SNOOZE);
        snoozeIntent.putExtra("alarmId", alarmId);
        snoozeIntent.putExtra("label", label);
        startService(snoozeIntent);
        Toast.makeText(this, "Alarm snoozed for 5 minutes", Toast.LENGTH_LONG).show();
        finish();
    }

    @Override
    protected void onDestroy() {
        try {
            unregisterReceiver(closeReceiver);
        } catch (Exception ignored) {}
        super.onDestroy();
    }
}
