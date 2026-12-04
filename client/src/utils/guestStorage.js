import {
  FREE_MAX_ACTIVE_ALARMS,
  FREE_STANDARD_SOUND_ID,
  FREE_STANDARD_SOUND_NAME
} from './planAccess.js';

const GUEST_ALARMS_KEY = 'aura_guest_alarms';
const GUEST_INIT_KEY = 'aura_guest_initialized';

const DEFAULT_GUEST_ALARM = {
  id: 'guest-sample-1',
  time: '07:00',
  label: 'Morning Wake-Up',
  days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
  active: false,
  soundId: FREE_STANDARD_SOUND_ID,
  soundName: FREE_STANDARD_SOUND_NAME,
  timezone: 'Local',
  lovedOneName: '',
  customMessage: '',
  greetingEnabled: false,
  speechGreeting: false,
  isDefaultSample: true
};

export const loadGuestAlarms = () => {
  if (typeof window === 'undefined') return [DEFAULT_GUEST_ALARM];
  try {
    const raw = localStorage.getItem(GUEST_ALARMS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
    if (!localStorage.getItem(GUEST_INIT_KEY)) {
      const starter = [{ ...DEFAULT_GUEST_ALARM }];
      localStorage.setItem(GUEST_INIT_KEY, '1');
      localStorage.setItem(GUEST_ALARMS_KEY, JSON.stringify(starter));
      return starter;
    }
    return [];
  } catch {
    return [{ ...DEFAULT_GUEST_ALARM }];
  }
};

export const saveGuestAlarms = (alarms) => {
  if (typeof window === 'undefined') return alarms;
  try {
    localStorage.setItem(GUEST_INIT_KEY, '1');
    localStorage.setItem(GUEST_ALARMS_KEY, JSON.stringify(alarms));
  } catch (err) {
    console.warn('Could not save guest alarms locally:', err);
  }
  return alarms;
};

const sanitizeFreeGuestAlarm = (alarmData) => ({
  ...alarmData,
  soundId: FREE_STANDARD_SOUND_ID,
  soundName: FREE_STANDARD_SOUND_NAME,
  customSoundUrl: '',
  photoUrl: '',
  lovedOneName: '',
  customMessage: '',
  greetingEnabled: false,
  speechGreeting: false,
  e2eeEncryptedNotes: ''
});

export const createGuestAlarm = (alarmData) => {
  const existing = loadGuestAlarms();
  const wantsActive = alarmData.active !== false;
  if (wantsActive && existing.filter(a => a.active).length >= FREE_MAX_ACTIVE_ALARMS) {
    const err = new Error(`Free plan allows up to ${FREE_MAX_ACTIVE_ALARMS} active alarms. Turn one off or start your 7-day trial.`);
    err.code = 'FREE_PLAN_ALARM_LIMIT';
    throw err;
  }
  const newAlarm = {
    ...sanitizeFreeGuestAlarm(alarmData),
    id: `guest-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    active: wantsActive,
    isDefaultSample: false
  };
  return saveGuestAlarms([...existing, newAlarm]);
};

export const updateGuestAlarm = (id, alarmData) => {
  const existing = loadGuestAlarms();
  const target = existing.find(a => a.id === id);
  const wantsActive = alarmData.active !== undefined ? Boolean(alarmData.active) : Boolean(target?.active);
  if (wantsActive && target && !target.active) {
    const otherActiveCount = existing.filter(a => a.id !== id && a.active).length;
    if (otherActiveCount >= FREE_MAX_ACTIVE_ALARMS) {
      const err = new Error(`Free plan allows up to ${FREE_MAX_ACTIVE_ALARMS} active alarms. Turn one off or start your 7-day trial.`);
      err.code = 'FREE_PLAN_ALARM_LIMIT';
      throw err;
    }
  }
  const next = existing.map((a) =>
    a.id === id ? { ...a, ...sanitizeFreeGuestAlarm(alarmData), id, isDefaultSample: false } : a
  );
  return saveGuestAlarms(next);
};

export const toggleGuestAlarm = (id) => {
  const existing = loadGuestAlarms();
  const target = existing.find(a => a.id === id);
  if (target && !target.active) {
    const otherActiveCount = existing.filter(a => a.id !== id && a.active).length;
    if (otherActiveCount >= FREE_MAX_ACTIVE_ALARMS) {
      const err = new Error(`Free plan allows up to ${FREE_MAX_ACTIVE_ALARMS} active alarms. Turn one off or start your 7-day trial.`);
      err.code = 'FREE_PLAN_ALARM_LIMIT';
      throw err;
    }
  }
  const next = existing.map((a) =>
    a.id === id ? { ...a, active: !a.active, isDefaultSample: false } : a
  );
  return saveGuestAlarms(next);
};

export const deleteGuestAlarm = (id) => {
  const existing = loadGuestAlarms();
  return saveGuestAlarms(existing.filter((a) => a.id !== id));
};

export const getImportableGuestAlarms = () => {
  const existing = loadGuestAlarms();
  return existing.filter((a) => a && !a.isDefaultSample);
};

export const clearGuestAlarms = () => {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(GUEST_ALARMS_KEY);
    localStorage.removeItem(GUEST_INIT_KEY);
  } catch {}
};
