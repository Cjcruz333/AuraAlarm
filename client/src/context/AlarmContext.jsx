import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { api } from '../services/api.js';
import { audioEngine } from '../services/audioService.js';
import { speechService } from '../services/speechService.js';
import { notificationService } from '../services/notificationService.js';
import { nativeAlarmService } from '../services/nativeAlarm.js';
import { alarmLogService } from '../services/alarmLogService.js';
import confetti from 'canvas-confetti';
import { useAuth } from './AuthContext.jsx';
import { useSettings } from './SettingsContext.jsx';
import {
  loadGuestAlarms,
  saveGuestAlarms,
  getImportableGuestAlarms,
  clearGuestAlarms
} from '../utils/guestStorage.js';
import {
  FREE_STANDARD_SOUND_ID,
  FREE_STANDARD_SOUND_NAME,
  hasPremiumAccess
} from '../utils/planAccess.js';

// Robust time normalizer supporting 24h ('06:30', '18:45') and 12h ('6:30 AM', '06:30 PM')
export const normalizeTime = (t) => {
  if (!t) return '';
  const str = String(t).trim();
  const match = str.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i);
  if (match) {
    let hours = parseInt(match[1], 10);
    const minutes = match[2];
    const modifier = match[3] ? match[3].toUpperCase() : null;

    if (modifier === 'PM' && hours < 12) {
      hours += 12;
    } else if (modifier === 'AM' && hours === 12) {
      hours = 0;
    }
    return `${String(hours).padStart(2, '0')}:${minutes}`;
  }
  const p = str.split(':');
  return p.length >= 2 ? `${p[0].padStart(2, '0')}:${p[1].padStart(2, '0')}` : str;
};

const AlarmContext = createContext(null);

export const AlarmProvider = ({ children }) => {
  const { user, setUser } = useAuth();
  const PENDING_DISMISS_KEY = 'aura_pending_alarm_dismissals';

  const queuePendingDismissal = (alarmId, userId, dismissedAt, tzOffsetMinutes) => {
    if (!userId || !alarmId) return;
    try {
      const existing = JSON.parse(localStorage.getItem(PENDING_DISMISS_KEY) || '[]');
      existing.push({
        alarmId,
        userId,
        dismissedAt: dismissedAt || new Date().toISOString(),
        tzOffsetMinutes: Number.isFinite(tzOffsetMinutes) ? tzOffsetMinutes : -new Date().getTimezoneOffset()
      });
      localStorage.setItem(PENDING_DISMISS_KEY, JSON.stringify(existing.slice(-30)));
    } catch {}
  };

  const flushPendingDismissals = async () => {
    if (!user?.id) return;
    let queue = [];
    try {
      queue = JSON.parse(localStorage.getItem(PENDING_DISMISS_KEY) || '[]');
      if (!Array.isArray(queue)) queue = [];
    } catch {
      queue = [];
    }

    // Drain any native Android lock-screen/notification dismissals belonging strictly to user.id
    try {
      const nativeList = await nativeAlarmService.consumePendingDismissals(user.id);
      for (const n of nativeList) {
        if (n?.alarmId && n?.userId === user.id) {
          queue.push({
            alarmId: n.alarmId,
            userId: user.id,
            dismissedAt: n.dismissedAtMs ? new Date(n.dismissedAtMs).toISOString() : new Date().toISOString(),
            tzOffsetMinutes: Number.isFinite(Number(n.tzOffsetMinutes)) ? Number(n.tzOffsetMinutes) : -new Date().getTimezoneOffset()
          });
        }
      }
    } catch {}

    if (queue.length === 0) return;

    const remaining = [];
    for (const item of queue) {
      // Never sync another account's saved dismissal to the current account
      if (item?.userId !== user.id) {
        if (item?.userId) remaining.push(item);
        continue;
      }
      try {
        const dismissRes = await api.dismissAlarm(item.alarmId, {
          dismissedAt: item.dismissedAt,
          tzOffsetMinutes: item.tzOffsetMinutes
        });
        if (typeof dismissRes?.streak === 'number') {
          setUser?.(prev => prev ? {
            ...prev,
            streak: dismissRes.streak,
            bestStreak: dismissRes.bestStreak ?? prev.bestStreak,
            totalWakes: dismissRes.totalWakes ?? prev.totalWakes,
            lastAwakeDate: dismissRes.lastAwakeDate ?? prev.lastAwakeDate
          } : prev);
        }
      } catch {
        remaining.push(item);
      }
    }
    try {
      localStorage.setItem(PENDING_DISMISS_KEY, JSON.stringify(remaining));
    } catch {}
  };

  useEffect(() => {
    if (!user) return;
    flushPendingDismissals();
    const onOnline = () => flushPendingDismissals();
    const onVisible = () => {
      if (document.visibilityState === 'visible') flushPendingDismissals();
    };
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [user?.id]);
  const { snoozeDurationMinutes, t } = useSettings();
  const [alarms, setAlarms] = useState([]);
  const [alarmsLoading, setAlarmsLoading] = useState(false);
  const [ringingAlarm, setRingingAlarm] = useState(null);
  const [currentTime, setCurrentTime] = useState(new Date());

  // Sleep Aid State
  const [sleepTrack, setSleepTrack] = useState(null);
  const [sleepTimerMinutes, setSleepTimerMinutes] = useState(null);
  const [sleepRemainingSeconds, setSleepRemainingSeconds] = useState(0);
  const [sleepVolume, setSleepVolume] = useState(0.7);

  // Milestone alerts / Habit toast
  const [milestoneToast, setMilestoneToast] = useState(null);
  const [notificationPermission, setNotificationPermission] = useState('default');

  const lastTriggeredMinuteRef = useRef('');
  const importingGuestRef = useRef(false);

  useEffect(() => {
    notificationService.registerServiceWorker();
    notificationService.getPermissionStatus().then(setNotificationPermission);
  }, []);

  const requestNotificationPermission = async () => {
    audioEngine.init();
    const activeList = alarms.filter(a => a && a.active);
    if (activeList.length > 0) {
      audioEngine.startKeepAlive(`Next alarm: ${activeList[0].time}`);
    }
    const status = await notificationService.requestPermission();
    setNotificationPermission(status);
    if (status === 'granted') {
      notificationService.syncAlarmsToDevice(alarms, {
        isPremium: hasPremiumAccess(user),
        defaultLovedOnePhotoUrl: user?.lovedOne?.photoUrl || ''
      });
      showMilestoneToast('🔔 Phone alarm alerts & reminders enabled!');
    }
    return status;
  };

  // Screen Wake Lock API management when any alarm is active
  useEffect(() => {
    let wakeLockSentinel = null;
    const activeList = alarms.filter(a => a && a.active);

    const requestWakeLock = async () => {
      if ('wakeLock' in navigator && activeList.length > 0 && document.visibilityState === 'visible') {
        try {
          wakeLockSentinel = await navigator.wakeLock.request('screen');
        } catch (err) {
          console.warn('Wake Lock request error:', err);
        }
      }
    };

    requestWakeLock();

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        requestWakeLock();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (wakeLockSentinel) {
        wakeLockSentinel.release().catch(() => {});
      }
    };
  }, [alarms]);

  // Keep background audio session alive on mobile (iOS PWA / Web) when any alarm is active
  useEffect(() => {
    const activeList = alarms.filter(a => a && a.active);
    if (activeList.length > 0 && !ringingAlarm) {
      console.log(`[AlarmContext] 🛡️ Active alarm present (${activeList[0].time}), starting keep-alive audio session.`);
      audioEngine.startKeepAlive(`Next alarm: ${activeList[0].time}`);
    } else if (activeList.length === 0) {
      audioEngine.stopKeepAlive();
    }
  }, [alarms, ringingAlarm]);

  // Load alarms: local guest alarms when signed out, or import + load cloud alarms for all signed-in accounts.
  useEffect(() => {
    if (!user) {
      setAlarms(loadGuestAlarms());
      setAlarmsLoading(false);
      return;
    }

    const isPremium = hasPremiumAccess(user);
    const pendingGuest = getImportableGuestAlarms();
    if (pendingGuest.length > 0 && !importingGuestRef.current) {
      importingGuestRef.current = true;
      (async () => {
        const remaining = [];
        let importedCount = 0;
        for (const g of pendingGuest) {
          try {
            const { id: _gid, isDefaultSample: _ds, ...rest } = g;
            if (typeof rest.photoUrl === 'string' && rest.photoUrl.startsWith('blob:')) rest.photoUrl = '';
            if (typeof rest.customSoundUrl === 'string' && rest.customSoundUrl.startsWith('blob:')) rest.customSoundUrl = '';
            const payload = isPremium
              ? rest
              : {
                  ...rest,
                  soundId: FREE_STANDARD_SOUND_ID,
                  soundName: FREE_STANDARD_SOUND_NAME,
                  customSoundUrl: '',
                  photoUrl: '',
                  lovedOneName: '',
                  customMessage: '',
                  greetingEnabled: false,
                  speechGreeting: false,
                  e2eeEncryptedNotes: ''
                };
            try {
              await api.createAlarm(payload);
            } catch (createErr) {
              if (createErr?.code === 'FREE_PLAN_ALARM_LIMIT' && payload.active !== false) {
                await api.createAlarm({ ...payload, active: false });
              } else {
                throw createErr;
              }
            }
            importedCount += 1;
          } catch (err) {
            console.warn('Guest alarm import failed for item, keeping locally:', err);
            remaining.push(g);
          }
        }
        if (remaining.length === 0) {
          clearGuestAlarms();
        } else {
          saveGuestAlarms(remaining);
        }
        await loadAlarms();
        if (importedCount > 0) {
          showMilestoneToast(`✅ Imported ${importedCount} local alarm${importedCount > 1 ? 's' : ''} into your account.`);
        }
        importingGuestRef.current = false;
      })();
    } else {
      loadAlarms();
    }
  }, [user?.id, user?.isPro, user?.subscriptionStatus, user?.proPlan, user?.proExpiresAt, user?.trialEndsAt]);

  // Sync active alarms and reminders to phone/device whenever alarms, plan, or permission change
  useEffect(() => {
    notificationService.syncAlarmsToDevice(alarms, {
      isPremium: hasPremiumAccess(user),
      defaultLovedOnePhotoUrl: user?.lovedOne?.photoUrl || ''
    });
  }, [alarms, notificationPermission, user?.id, user?.isPro, user?.subscriptionStatus, user?.proPlan, user?.proExpiresAt, user?.trialEndsAt, user?.lovedOne?.photoUrl]);

  const loadAlarms = async () => {
    setAlarmsLoading(true);
    try {
      const res = await api.getAlarms();
      setAlarms(res.alarms || []);
    } catch (err) {
      console.warn('Could not load alarms from server, using local defaults:', err);
    } finally {
      setAlarmsLoading(false);
    }
  };

  // Clock tick & Alarm Checker (runs every 1 second + on screen unlock / focus)
  useEffect(() => {
    const checkAlarms = () => {
      const now = new Date();
      setCurrentTime(now);

      const hours = String(now.getHours()).padStart(2, '0');
      const minutes = String(now.getMinutes()).padStart(2, '0');
      const timeStr = `${hours}:${minutes}`;

      // Check current day abbreviation (e.g., 'Mon', 'Tue')
      const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      const currentDay = days[now.getDay()];

      // Avoid double-triggering in the same minute
      if (lastTriggeredMinuteRef.current !== timeStr && !ringingAlarm) {
        const matching = alarms.find(a => {
          if (!a.active) return false;

          let alarmTimeStr = timeStr;
          let alarmDay = currentDay;

          // If alarm is set for a specific international country / timezone
          if (a.timezone && a.timezone !== 'Local') {
            try {
              const parts = new Intl.DateTimeFormat('en-GB', {
                timeZone: a.timezone,
                hour: '2-digit',
                minute: '2-digit',
                weekday: 'short',
                hour12: false
              }).formatToParts(now);

              const h = parts.find(p => p.type === 'hour')?.value || hours;
              const m = parts.find(p => p.type === 'minute')?.value || minutes;
              alarmTimeStr = `${h}:${m}`;
              alarmDay = parts.find(p => p.type === 'weekday')?.value || currentDay;
            } catch {}
          }

          // Use the shared normalizeTime helper for robust HH:MM comparison
          const normalizedAlarmTime = normalizeTime(a.time);
          const normalizedCurrentTime = normalizeTime(alarmTimeStr);

          // Debug: log every second for active alarms only on the final 2 seconds of a minute
          if (now.getSeconds() >= 58) {
            console.log(`[AlarmChecker] ⏰ Checking alarm "${a.label}" | alarm time: ${normalizedAlarmTime} | current time: ${normalizedCurrentTime} | day: ${alarmDay} | alarm days: ${(a.days || []).join(',') || 'any'}`);
          }

          if (normalizedAlarmTime !== normalizedCurrentTime) return false;
          if (a.days && a.days.length > 0 && !a.days.includes(alarmDay)) return false;
          return true;
        });

        if (matching) {
          console.log(`[AlarmChecker] 🚨 ALARM MATCHED! Triggering alarm: "${matching.label}" at ${matching.time}`);
          lastTriggeredMinuteRef.current = timeStr;
          triggerAlarm(matching);
        }
      }

      // Check habit milestone reminders (e.g. 10:00, 14:30 hydration, 21:30 wind-down)
      if (timeStr === '10:00' && now.getSeconds() === 0) {
        showMilestoneToast('💧 Hydration Checkpoint: Drink a glass of water to fuel peak focus!', true);
      } else if (timeStr === '14:30' && now.getSeconds() === 0) {
        showMilestoneToast('⚡ Posture & Mobility: Take a 2-minute stretch break!', true);
      } else if (timeStr === '21:30' && now.getSeconds() === 0) {
        showMilestoneToast('🌙 Twilight Wind-Down: Dim ambient lights and prepare for deep sleep.', true);
      }
    };

    const timer = setInterval(checkAlarms, 1000);
    const onResume = () => {
      if (document.visibilityState === 'visible') {
        checkAlarms();
      }
    };
    document.addEventListener('visibilitychange', onResume);
    window.addEventListener('focus', checkAlarms);

    notificationService.registerListeners((alarmId) => {
      const found = alarms.find(a => a.id === alarmId);
      if (found) {
        triggerAlarm(found);
      }
    });

    // Listen for Service Worker messages (from lock screen notification taps / actions)
    const handleSwMessage = (event) => {
      const { type, action, alarmId } = event.data || {};
      if (type === 'TRIGGER_ALARM' && alarmId) {
        const found = alarms.find(a => a.id === alarmId);
        if (found) triggerAlarm(found);
      } else if (type === 'ALARM_ACTION') {
        if (action === 'snooze') snoozeAlarm();
        if (action === 'dismiss') dismissAlarm();
      }
    };
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', handleSwMessage);
    }

    // Check if launched with ?ringingAlarmId= parameter
    try {
      const params = new URLSearchParams(window.location.search);
      const ringingParam = params.get('ringingAlarmId');
      if (ringingParam && alarms.length > 0) {
        const match = alarms.find(a => a.id === ringingParam);
        if (match) {
          triggerAlarm(match);
          const cleanUrl = window.location.pathname + window.location.hash;
          window.history.replaceState({}, document.title, cleanUrl);
        }
      }
    } catch {}

    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onResume);
      window.removeEventListener('focus', checkAlarms);
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', handleSwMessage);
      }
    };
  }, [alarms, ringingAlarm]);

  // Sleep Aid Timer Countdown
  useEffect(() => {
    let interval = null;
    if (sleepRemainingSeconds > 0) {
      interval = setInterval(() => {
        setSleepRemainingSeconds(prev => {
          if (prev <= 1) {
            audioEngine.stopSleepSound();
            setSleepTrack(null);
            setSleepTimerMinutes(null);
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [sleepRemainingSeconds]);

  const showMilestoneToast = (msg, notifyPhone = false) => {
    setMilestoneToast(msg);
    setTimeout(() => setMilestoneToast(null), 8000);
    if (notifyPhone) {
      notificationService.showReminderNotification('AuraAlarm Reminder', msg);
    }
  };

  // Trigger Alarm
  const triggerAlarm = (alarm) => {
    if (!alarm) return;
    const now = new Date();
    const hours = String(now.getHours()).padStart(2, '0');
    const minutes = String(now.getMinutes()).padStart(2, '0');
    lastTriggeredMinuteRef.current = `${hours}:${minutes}`;

    console.log(`[AlarmContext] 🔔 triggerAlarm called for: "${alarm.label}" at ${alarm.time}`);
    setRingingAlarm(alarm);
    
    // Log alarm trigger event to localStorage history
    alarmLogService.logTrigger({
      alarmId: alarm.id,
      scheduledTime: alarm.time,
      label: alarm.label,
      soundStatus: audioEngine.audioState || 'playing'
    });

    // 1. Play the actual alarm sound (HTML5 single audio player + WebAudio synth fallback)
    const isPremium = hasPremiumAccess(user);
    audioEngine.playAlarmSound(
      isPremium ? (alarm.soundId || FREE_STANDARD_SOUND_ID) : FREE_STANDARD_SOUND_ID,
      isPremium ? api.resolveAssetUrl(alarm.customSoundUrl) : ''
    );

    // 2. Ring/vibrate & show system notification on phone
    notificationService.showAlarmNotification(alarm);

    // 3. Play dynamic voice greeting if enabled (Pro / active trial only)
    if (isPremium && alarm.speechGreeting !== false) {
      setTimeout(() => {
        const timeGreeting = speechService.getTimeBasedGreeting();
        let msg = alarm.customMessage || `${timeGreeting}! You are capable of amazing things.`;
        if (/good morning/i.test(msg) && !timeGreeting.toLowerCase().includes('morning')) {
          msg = msg.replace(/good morning/i, timeGreeting);
        }
        speechService.speakGreeting(
          '',
          alarm.lovedOneName || 'Your Loved One',
          msg
        );
      }, 1000);
    }
  };

  // Snooze Alarm
  const snoozeAlarm = () => {
    console.log('[AlarmContext] 🌙 snoozeAlarm triggered');
    alarmLogService.logAction('snoozed');
    const now = new Date();
    const hours = String(now.getHours()).padStart(2, '0');
    const minutes = String(now.getMinutes()).padStart(2, '0');
    lastTriggeredMinuteRef.current = `${hours}:${minutes}`;

    const current = ringingAlarm;
    audioEngine.stopAlarmSound();
    speechService.stop();
    setRingingAlarm(null);

    showMilestoneToast(t('Alarm snoozed for {{minutes}} minutes. Take a gentle breath.', {
      minutes: snoozeDurationMinutes
    }));
    setTimeout(() => {
      if (current) {
        triggerAlarm(current);
      }
    }, snoozeDurationMinutes * 60 * 1000);
  };

  // Dismiss Alarm
  const dismissAlarm = async () => {
    console.log('[AlarmContext] ☀️ dismissAlarm triggered');
    alarmLogService.logAction('dismissed');
    const now = new Date();
    const hours = String(now.getHours()).padStart(2, '0');
    const minutes = String(now.getMinutes()).padStart(2, '0');
    lastTriggeredMinuteRef.current = `${hours}:${minutes}`;

    audioEngine.stopAlarmSound();
    speechService.stop();
    const current = ringingAlarm;
    setRingingAlarm(null);

    // Confetti celebration
    try {
      confetti({
        particleCount: 80,
        spread: 70,
        origin: { y: 0.6 }
      });
    } catch (e) {
      // ignore
    }

    // Call server to record dismissal & ping loved one when signed in with real cloud alarm
    const isTestPreview = Boolean(current?.isTestPreview);
    const isGuestAlarm = !user || String(current?.id || '').startsWith('guest-');
    if (current?.id && !isGuestAlarm && !isTestPreview) {
      const dismissedAt = new Date().toISOString();
      const tzOffsetMinutes = -new Date().getTimezoneOffset();
      try {
        const dismissRes = await api.dismissAlarm(current.id, { dismissedAt, tzOffsetMinutes });
        if (typeof dismissRes?.streak === 'number') {
          setUser?.(prev => prev ? {
            ...prev,
            streak: dismissRes.streak,
            bestStreak: dismissRes.bestStreak ?? prev.bestStreak,
            totalWakes: dismissRes.totalWakes ?? prev.totalWakes,
            lastAwakeDate: dismissRes.lastAwakeDate ?? prev.lastAwakeDate
          } : prev);
        }
      } catch (err) {
        console.warn('Could not record alarm dismissal to server; queued for retry:', err);
        queuePendingDismissal(current.id, user.id, dismissedAt, tzOffsetMinutes);
      }
    }

    const isPremium = hasPremiumAccess(user);
    showMilestoneToast(
      isTestPreview
        ? '✨ Test preview dismissed!'
        : (isGuestAlarm
          ? '✨ Alarm dismissed! Sign in anytime to sync alarms across devices.'
          : (isPremium
            ? '✨ Rise & Conquer! Daily streak updated.'
            : '✨ Alarm dismissed!'))
    );
  };

  // Sleep Aid controls
  const startSleepSound = (soundId, durationMinutes = 45) => {
    setSleepTrack(soundId);
    setSleepTimerMinutes(durationMinutes);
    setSleepRemainingSeconds(durationMinutes * 60);
    audioEngine.playSleepSound(soundId, sleepVolume);
  };

  const stopSleepSound = () => {
    audioEngine.stopSleepSound();
    setSleepTrack(null);
    setSleepTimerMinutes(null);
    setSleepRemainingSeconds(0);
  };

  const adjustSleepVolume = (vol) => {
    setSleepVolume(vol);
    audioEngine.setVolume(vol);
  };

  // Manual Alarm testing trigger (must never count toward wake streak)
  const testAlarm = (alarm) => {
    if (!alarm) return;
    triggerAlarm({ ...alarm, isTestPreview: true });
  };

  return (
    <AlarmContext.Provider
      value={{
        alarms,
        alarmsLoading,
        setAlarms,
        ringingAlarm,
        currentTime,
        loadAlarms,
        triggerAlarm,
        testAlarm,
        snoozeAlarm,
        dismissAlarm,
        sleepTrack,
        sleepTimerMinutes,
        sleepRemainingSeconds,
        sleepVolume,
        startSleepSound,
        stopSleepSound,
        adjustSleepVolume,
        milestoneToast,
        setMilestoneToast,
        notificationPermission,
        requestNotificationPermission
      }}
    >
      {children}
    </AlarmContext.Provider>
  );
};

export const useAlarm = () => useContext(AlarmContext);
