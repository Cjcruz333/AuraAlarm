export const FREE_MAX_ACTIVE_ALARMS = 3;
export const FREE_STANDARD_SOUND_ID = 'gentle_chimes';
export const FREE_STANDARD_SOUND_NAME = 'Gentle Dawn Chimes';

export const FREE_STANDARD_SLEEP_SOUNDS = new Set([
  'rain_window',
  'ocean_tide',
  'binaural_theta',
  'deep_white_noise',
  'campfire_ember',
  'zen_bamboo'
]);

export const hasPaidSubscription = (user, now = Date.now()) => {
  if (!user?.isPro || user.username === 'demo' || user.subscriptionStatus !== 'active') {
    return false;
  }
  if (user.proPlan === 'pro_lifetime' && !user.proExpiresAt) {
    return true;
  }
  const expiresAt = Date.parse(user.proExpiresAt || '');
  return Number.isFinite(expiresAt) && expiresAt > now;
};

export const isFreeTrialActive = (user, now = Date.now()) => {
  if (!user || user.username === 'demo') return false;
  if (hasPaidSubscription(user, now) || user.duoProActive) return false;
  const trialEndsAt = Date.parse(user.trialEndsAt || '');
  return Number.isFinite(trialEndsAt) && trialEndsAt > now;
};

export const hasPremiumAccess = (user, now = Date.now()) => {
  return isFreeTrialActive(user, now) || hasPaidSubscription(user, now) || Boolean(user?.duoProActive);
};

export const isFreePlan = (user, now = Date.now()) => !hasPremiumAccess(user, now);

export const getTrialDaysRemaining = (user, now = Date.now()) => {
  if (!isFreeTrialActive(user, now)) return 0;
  const trialEndsAt = Date.parse(user.trialEndsAt);
  return Math.max(1, Math.ceil((trialEndsAt - now) / (1000 * 60 * 60 * 24)));
};

export const isFreeTrialExpired = (user, now = Date.now()) => {
  if (!user || user.username === 'demo') return false;
  if (hasPaidSubscription(user, now) || user.duoProActive) return false;
  const trialEndsAt = Date.parse(user.trialEndsAt || '');
  return Number.isFinite(trialEndsAt) && trialEndsAt <= now;
};

export const isFreeTrialExpiringSoon = (user, now = Date.now()) => {
  if (!isFreeTrialActive(user, now)) return false;
  return getTrialDaysRemaining(user, now) <= 2;
};
