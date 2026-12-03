import { useState, useEffect } from 'react';
import { Capacitor } from '@capacitor/core';

export const APP_VERSION = '1.5.1';

/**
 * Detects whether AuraAlarm is running as an installed app
 * (installed PWA/standalone display-mode, iOS home screen, TWA android-app referrer, or Capacitor/Android WebView).
 */
export const detectAppMode = () => {
  if (typeof window === 'undefined') return false;

  try {
    if (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) {
      return true;
    }
  } catch {}

  if (window.navigator?.standalone === true) {
    return true;
  }

  try {
    if (document.referrer && document.referrer.startsWith('android-app://')) {
      return true;
    }
  } catch {}

  try {
    if (Capacitor?.isNativePlatform?.() || window.Capacitor?.isNativePlatform?.()) {
      return true;
    }
  } catch {}

  if (window.location?.protocol === 'capacitor:') {
    return true;
  }

  const ua = navigator.userAgent || '';
  if (/AuraAlarm/i.test(ua) || /\bwv\b/.test(ua) || /; wv\)/i.test(ua)) {
    return true;
  }

  return false;
};

export const syncAppModeClass = () => {
  if (typeof document === 'undefined') return false;
  const active = detectAppMode();
  document.documentElement.classList.toggle('app-mode', active);
  return active;
};

export const useAppMode = () => {
  const [isAppMode, setIsAppMode] = useState(() => syncAppModeClass());

  useEffect(() => {
    const update = () => setIsAppMode(syncAppModeClass());
    update();

    let mql = null;
    try {
      mql = window.matchMedia('(display-mode: standalone)');
      if (mql?.addEventListener) {
        mql.addEventListener('change', update);
      } else if (mql?.addListener) {
        mql.addListener(update);
      }
    } catch {}

    window.addEventListener('appinstalled', update);
    return () => {
      try {
        if (mql?.removeEventListener) {
          mql.removeEventListener('change', update);
        } else if (mql?.removeListener) {
          mql.removeListener(update);
        }
      } catch {}
      window.removeEventListener('appinstalled', update);
    };
  }, []);

  return isAppMode;
};

/**
 * Triggers short native haptic vibration on supported devices in app mode.
 */
export const triggerHaptic = (duration = 10) => {
  if (typeof navigator === 'undefined' || !detectAppMode()) return;
  try {
    if (typeof navigator.vibrate === 'function') {
      navigator.vibrate(duration);
    }
  } catch {}
};
