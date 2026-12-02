const GUEST_ALARMS_KEY = 'aura_guest_alarms';
const GUEST_INIT_KEY = 'aura_guest_initialized';

const DEFAULT_GUEST_ALARM = {
  id: 'guest-sample-1',
  time: '07:00',
  label: 'Morning Wake-Up',
  days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
  active: false,
  soundId: 'gentle_chimes',
  soundName: 'Gentle Dawn Chimes (Soothing)',
  timezone: 'Local',
  lovedOneName: '',
  customMessage: '',
  greetingEnabled: true,
  speechGreeting: true,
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

export const createGuestAlarm = (alarmData) => {
  const existing = loadGuestAlarms();
  const newAlarm = {
    ...alarmData,
    id: `guest-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    active: alarmData.active !== false,
    isDefaultSample: false
  };
  return saveGuestAlarms([...existing, newAlarm]);
};

export const updateGuestAlarm = (id, alarmData) => {
  const existing = loadGuestAlarms();
  const next = existing.map((a) =>
    a.id === id ? { ...a, ...alarmData, id, isDefaultSample: false } : a
  );
  return saveGuestAlarms(next);
};

export const toggleGuestAlarm = (id) => {
  const existing = loadGuestAlarms();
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
