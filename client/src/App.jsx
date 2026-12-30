import React, { useEffect, useRef, useState } from 'react';
import { 
  Bell, 
  Plus, 
  Clock, 
  Sparkles, 
  ShieldCheck, 
  Heart, 
  Flame, 
  CheckCircle2, 
  AlertCircle,
  HelpCircle,
  Volume2,
  Crown,
  Shield,
  Mail,
  Moon,
  X
} from 'lucide-react';
import { useAuth } from './context/AuthContext.jsx';
import { useAlarm } from './context/AlarmContext.jsx';
import { api } from './services/api.js';
import { audioEngine } from './services/audioService.js';
import { trackAlarmCreated, trackAppSection, trackPageView } from './services/analytics.js';

// Components
import { Navbar } from './components/Navbar.jsx';
import { AlarmCard } from './components/AlarmCard.jsx';
import { AlarmEditModal } from './components/AlarmEditModal.jsx';
import { AlarmRingingModal } from './components/AlarmRingingModal.jsx';
import { SleepSoundPlayer } from './components/SleepSoundPlayer.jsx';
import { FitnessTracker } from './components/FitnessTracker.jsx';
import { LocationReminders } from './components/LocationReminders.jsx';
import { DashboardStats } from './components/DashboardStats.jsx';
import { LovedOnePeaceOfMind } from './components/LovedOnePeaceOfMind.jsx';
import { BiometricAuthModal } from './components/BiometricAuthModal.jsx';
import { FeedbackSupportModal } from './components/FeedbackSupportModal.jsx';
import { SocialShareModal } from './components/SocialShareModal.jsx';
import { InstallAppModal } from './components/InstallAppModal.jsx';
import { UpgradeProModal, VIP_HOME_STARTING_LABEL, VIP_HOME_STARTING_LABEL_INTL } from './components/UpgradeProModal.jsx';
import { WorldClock } from './components/WorldClock.jsx';
import { AdminProofModal } from './components/AdminProofModal.jsx';
import { ReferralRewards } from './components/ReferralRewards.jsx';
import { SettingsPage } from './components/SettingsPage.jsx';
import { notificationService } from './services/notificationService.js';
import { Stopwatch } from './components/Stopwatch.jsx';
import { AndroidAlarmPermissionModal } from './components/AndroidAlarmPermissionModal.jsx';
import { nativeAlarmService } from './services/nativeAlarm.js';
import { useSettings } from './context/SettingsContext.jsx';
import { useAppMode, triggerHaptic } from './utils/appMode.js';
import { getLocalGreeting } from './utils/greeting.js';
import { forceReleaseScrollLock, reconcileScrollLock } from './utils/scrollLock.js';
import {
  createGuestAlarm,
  toggleGuestAlarm
} from './utils/guestStorage.js';
import {
  hasPremiumAccess,
  isFreeTrialActive,
  isFreeTrialExpired,
  isFreeTrialExpiringSoon
} from './utils/planAccess.js';
import { BottomTabBar } from './components/BottomTabBar.jsx';
import { AccountSheet } from './components/AccountSheet.jsx';
import { AlarmListSkeleton, AppBootSkeleton } from './components/Skeletons.jsx';
import { AppSplash } from './components/AppSplash.jsx';

const getPasswordResetTokenFromHash = () => {
  const [route, query = ''] = window.location.hash.split('?', 2);
  return route === '#reset-password'
    ? new URLSearchParams(query).get('token') || ''
    : '';
};

const getVerifyEmailTokenFromHash = () => {
  const [route, query = ''] = window.location.hash.split('?', 2);
  return route === '#verify-email'
    ? new URLSearchParams(query).get('token') || ''
    : '';
};

const DISMISSED_BANNERS_KEY = 'aura_dismissed_banners_v1';
const DISMISSED_REJECTION_KEY = 'aura_dismissed_rejection_v1';
const BANNER_DISMISS_MS = 24 * 60 * 60 * 1000;

const readDismissedRejection = () => {
  try {
    const raw = localStorage.getItem(DISMISSED_REJECTION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && typeof parsed.userId === 'string') {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
};

const readDismissedBanners = () => {
  try {
    const raw = localStorage.getItem(DISMISSED_BANNERS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const now = Date.now();
    const active = {};
    for (const [key, until] of Object.entries(parsed)) {
      if (typeof until === 'number' && until > now) {
        active[key] = until;
      }
    }
    return active;
  } catch {
    return {};
  }
};

export default function App() {
  const { user, loading, refreshUser, logout } = useAuth();
  const { t } = useSettings();
  const isAppMode = useAppMode();
  const {
    alarms,
    alarmsLoading,
    setAlarms,
    loadAlarms,
    ringingAlarm,
    testAlarm,
    milestoneToast,
    setMilestoneToast,
    currentTime,
    notificationPermission,
    requestNotificationPermission
  } = useAlarm();
  const isPremium = hasPremiumAccess(user);
  const isTrialExpired = isFreeTrialExpired(user);
  const isTrialExpiringSoon = isFreeTrialExpiringSoon(user);

  const [activeTab, setActiveTabState] = useState('alarms');
  const [isMoreSheetOpen, setIsMoreSheetOpen] = useState(false);
  const [isAccountSheetOpen, setIsAccountSheetOpen] = useState(false);
  const tabHistoryRef = useRef(['alarms']);
  const setActiveTab = (nextTab) => {
    setActiveTabState(nextTab);
    if (nextTab === 'alarms') {
      tabHistoryRef.current = ['alarms'];
    } else if (tabHistoryRef.current[tabHistoryRef.current.length - 1] !== nextTab) {
      tabHistoryRef.current = [...tabHistoryRef.current, nextTab];
    }
  };
  const [referralStats, setReferralStats] = useState(null);
  const [referralReminderError, setReferralReminderError] = useState('');
  const expiryTimestamp = Date.parse(user?.proExpiresAt || '');
  const timeUntilExpiry = expiryTimestamp - currentTime.getTime();
  const shouldCheckReferralReminder = isPremium &&
    user.proPlan !== 'pro_lifetime' &&
    Number.isFinite(expiryTimestamp) &&
    timeUntilExpiry > 0 &&
    timeUntilExpiry <= 2 * 24 * 60 * 60 * 1000;

  // Modals state
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [alarmToEdit, setAlarmToEdit] = useState(null);
  const [resetToken, setResetToken] = useState(getPasswordResetTokenFromHash);
  const [verifyEmailToken, setVerifyEmailToken] = useState(getVerifyEmailTokenFromHash);
  const [isBiometricModalOpen, setIsBiometricModalOpen] = useState(() => Boolean(resetToken || verifyEmailToken));
  const [isFeedbackModalOpen, setIsFeedbackModalOpen] = useState(false);
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);
  const [isInstallModalOpen, setIsInstallModalOpen] = useState(false);
  const [isAndroidPermissionModalOpen, setIsAndroidPermissionModalOpen] = useState(false);
  const [isNigeriaVisitor, setIsNigeriaVisitor] = useState(true);

  useEffect(() => {
    let cancelled = false;
    api.getSubscriptionPlans().then(res => {
      if (!cancelled && typeof res?.isNigeria === 'boolean') {
        setIsNigeriaVisitor(res.isNigeria);
      }
    }).catch(() => {});
    return () => { cancelled = true; };
  }, []);

  // Refresh signed-in user when returning to foreground (e.g. from Paystack in browser)
  const lastResumeRefreshRef = useRef(0);
  useEffect(() => {
    if (!user?.id) return;
    const handleForegroundRefresh = () => {
      if (document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastResumeRefreshRef.current < 3000) return;
      lastResumeRefreshRef.current = now;
      refreshUser();
    };
    document.addEventListener('visibilitychange', handleForegroundRefresh);
    window.addEventListener('focus', handleForegroundRefresh);
    return () => {
      document.removeEventListener('visibilitychange', handleForegroundRefresh);
      window.removeEventListener('focus', handleForegroundRefresh);
    };
  }, [user?.id, refreshUser]);

  // Verify Paystack hosted checkout return (?payment=paystack&reference=...)
  useEffect(() => {
    if (loading || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('payment') !== 'paystack') return;
    const ref = params.get('reference') || params.get('trxref');
    if (!ref) return;

    const cleanParams = () => {
      params.delete('payment');
      params.delete('reference');
      params.delete('trxref');
      const nextQs = params.toString();
      const nextUrl = `${window.location.pathname}${nextQs ? `?${nextQs}` : ''}${window.location.hash}`;
      window.history.replaceState(null, '', nextUrl);
    };

    if (!user?.id) {
      setMilestoneToast('Card payment submitted! If you paid from the AuraAlarm app, switch back to the app now. Otherwise, sign in here to view your VIP status.');
      cleanParams();
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        await api.verifyPaystackPayment(ref);
        if (!cancelled) {
          await refreshUser();
          setMilestoneToast('Payment confirmed! Your VIP membership is now active.');
        }
      } catch (err) {
        if (!cancelled) {
          setMilestoneToast(err.message || 'Could not confirm card payment yet. If you paid, it will update shortly.');
        }
      } finally {
        cleanParams();
      }
    })();

    return () => { cancelled = true; };
  }, [loading, user?.id, refreshUser]);

  // Check Android Google Clock permissions on launch
  useEffect(() => {
    if (nativeAlarmService.isAndroidNative()) {
      const hasChecked = localStorage.getItem('aura_android_permissions_prompted');
      nativeAlarmService.checkPermissions().then(perms => {
        if (!perms.exactAlarm || !perms.notifications || !perms.batteryOptimization) {
          if (!hasChecked) {
            setIsAndroidPermissionModalOpen(true);
            localStorage.setItem('aura_android_permissions_prompted', 'true');
          }
        }
      });
    }
  }, []);
  const [isUpgradeModalOpen, setIsUpgradeModalOpen] = useState(false);
  const [isAdminModalOpen, setIsAdminModalOpen] = useState(false);
  const [authModalTab, setAuthModalTab] = useState(() => (resetToken ? 'reset' : (verifyEmailToken ? 'verify' : 'login')));
  const [authPromptMessage, setAuthPromptMessage] = useState('');
  const [guestActionNotice, setGuestActionNotice] = useState('');
  const [dismissedBanners, setDismissedBanners] = useState(readDismissedBanners);
  const [dismissedRejection, setDismissedRejection] = useState(readDismissedRejection);

  // Clear stored rejection dismissal once the user's status leaves 'rejected' (resubmitted, approved, Pro, or lifetime)
  useEffect(() => {
    if (!user?.id) return;
    if (user.subscriptionStatus !== 'rejected' || isPremium) {
      if (dismissedRejection && dismissedRejection.userId === user.id) {
        setDismissedRejection(null);
        try {
          localStorage.removeItem(DISMISSED_REJECTION_KEY);
        } catch {}
      }
    }
  }, [user?.id, user?.subscriptionStatus, isPremium, dismissedRejection]);

  const dismissBanner = (bannerKey) => {
    if (bannerKey === 'payment_rejected' && user?.id) {
      const record = { userId: user.id, dismissedAt: Date.now() };
      setDismissedRejection(record);
      try {
        localStorage.setItem(DISMISSED_REJECTION_KEY, JSON.stringify(record));
      } catch {}
      return;
    }
    const next = { ...readDismissedBanners(), [bannerKey]: Date.now() + BANNER_DISMISS_MS };
    setDismissedBanners(next);
    try {
      localStorage.setItem(DISMISSED_BANNERS_KEY, JSON.stringify(next));
    } catch {}
  };

  const resurfaceBillingBanners = () => {
    setDismissedBanners((prev) => {
      if (!prev.trial_ended) return prev;
      const next = { ...prev };
      delete next.trial_ended;
      try {
        localStorage.setItem(DISMISSED_BANNERS_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const SCREEN_TITLES = {
    alarms: t('Alarms'),
    world: t('World Clock'),
    sleep: t('Sleep'),
    fitness: t('Fitness'),
    location: t('Location Alerts'),
    stats: t('Dashboard'),
    peace: t('Loved One'),
    referrals: t('Refer & Earn'),
    stopwatch: t('Stopwatch'),
    settings: t('Settings')
  };

  const hasAnyOpenSheet = Boolean(
    isEditModalOpen ||
    isUpgradeModalOpen ||
    isFeedbackModalOpen ||
    isShareModalOpen ||
    isAdminModalOpen ||
    isAndroidPermissionModalOpen ||
    (isBiometricModalOpen && user) ||
    isAccountSheetOpen ||
    isMoreSheetOpen
  );

  const navTrapRef = useRef(false);
  const ignoreNextPopRef = useRef(false);
  const handleBackRef = useRef(() => false);

  handleBackRef.current = () => {
    if (isEditModalOpen) { setIsEditModalOpen(false); return true; }
    if (isUpgradeModalOpen) { setIsUpgradeModalOpen(false); return true; }
    if (isFeedbackModalOpen) { setIsFeedbackModalOpen(false); return true; }
    if (isShareModalOpen) { setIsShareModalOpen(false); return true; }
    if (isAdminModalOpen) { setIsAdminModalOpen(false); return true; }
    if (isAndroidPermissionModalOpen) { setIsAndroidPermissionModalOpen(false); return true; }
    if (isBiometricModalOpen && user) { setIsBiometricModalOpen(false); return true; }
    if (isAccountSheetOpen) { setIsAccountSheetOpen(false); return true; }
    if (isMoreSheetOpen) { setIsMoreSheetOpen(false); return true; }

    if (tabHistoryRef.current.length > 1) {
      const nextStack = tabHistoryRef.current.slice(0, -1);
      tabHistoryRef.current = nextStack;
      setActiveTabState(nextStack[nextStack.length - 1] || 'alarms');
      return true;
    }
    return false;
  };

  // Always reset page scroll to top on tab / More-page switch and clear any leftover scroll lock
  useEffect(() => {
    if (!hasAnyOpenSheet && !ringingAlarm) {
      forceReleaseScrollLock({ restoreScroll: false });
    }
    if (typeof window !== 'undefined') {
      window.scrollTo(0, 0);
    }
    if (typeof document !== 'undefined') {
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    }
  }, [activeTab]);

  // Safety net: ensure scroll lock is always released when no modal or sheet remains open
  useEffect(() => {
    if (!hasAnyOpenSheet && !ringingAlarm) {
      reconcileScrollLock();
    }
  }, [hasAnyOpenSheet, ringingAlarm]);

  // Sync browser history trap & native Capacitor/Cordova back button in app mode
  useEffect(() => {
    if (!isAppMode) return undefined;
    const shouldHold = hasAnyOpenSheet || tabHistoryRef.current.length > 1;
    if (shouldHold && !navTrapRef.current) {
      window.history.pushState({ auraAppTrap: true }, '', window.location.href);
      navTrapRef.current = true;
    } else if (!shouldHold && navTrapRef.current) {
      navTrapRef.current = false;
      ignoreNextPopRef.current = true;
      window.history.back();
    }
    return undefined;
  }, [isAppMode, hasAnyOpenSheet, activeTab]);

  useEffect(() => {
    if (!isAppMode) return undefined;
    const prevRestoration = window.history.scrollRestoration;
    if ('scrollRestoration' in window.history) {
      window.history.scrollRestoration = 'manual';
    }
    const onPopState = () => {
      if (ignoreNextPopRef.current) {
        ignoreNextPopRef.current = false;
        return;
      }
      navTrapRef.current = false;
      handleBackRef.current();
    };

    const onBackButton = (e) => {
      if (handleBackRef.current()) {
        e?.preventDefault?.();
      }
    };

    window.addEventListener('popstate', onPopState);
    document.addEventListener('backbutton', onBackButton);

    let capBackHandle = null;
    try {
      const appPlugin = window.Capacitor?.Plugins?.App;
      if (appPlugin?.addListener) {
        capBackHandle = appPlugin.addListener('backButton', () => {
          const handled = handleBackRef.current();
          if (!handled && appPlugin.exitApp) {
            appPlugin.exitApp();
          }
        });
      }
    } catch {}

    return () => {
      if ('scrollRestoration' in window.history && prevRestoration) {
        window.history.scrollRestoration = prevRestoration;
      }
      window.removeEventListener('popstate', onPopState);
      document.removeEventListener('backbutton', onBackButton);
      try {
        capBackHandle?.remove?.();
      } catch {}
    };
  }, [isAppMode]);

  useEffect(() => {
    if (user) {
      trackAppSection(activeTab);
    } else {
      trackPageView('AuraAlarm | Sign In');
    }
  }, [activeTab, user]);

  useEffect(() => {
    const handleHashAuthLinks = () => {
      const token = getPasswordResetTokenFromHash();
      if (token) {
        setResetToken(token);
        setAuthModalTab('reset');
        setIsBiometricModalOpen(true);
        return;
      }
      const vToken = getVerifyEmailTokenFromHash();
      if (vToken) {
        setVerifyEmailToken(vToken);
        setAuthModalTab('verify');
        setIsBiometricModalOpen(true);
      }
    };

    window.addEventListener('hashchange', handleHashAuthLinks);
    return () => window.removeEventListener('hashchange', handleHashAuthLinks);
  }, []);

  useEffect(() => {
    if (!shouldCheckReferralReminder || !user?.id) {
      setReferralStats(null);
      setReferralReminderError('');
      return undefined;
    }

    let cancelled = false;
    const loadReferralStats = async () => {
      try {
        const result = await api.getMyReferrals();
        if (cancelled) return;
        setReferralStats(result.stats);
        setReferralReminderError('');
      } catch (err) {
        if (cancelled) return;
        console.error('Referral expiry reminder load error:', err);
        setReferralReminderError('We could not check your referral progress. Open Refer & Earn to refresh it.');
      }
    };

    loadReferralStats();
    const refreshInterval = setInterval(loadReferralStats, 15 * 60 * 1000);
    return () => {
      cancelled = true;
      clearInterval(refreshInterval);
    };
  }, [shouldCheckReferralReminder, user?.id, user?.proExpiresAt]);

  const openAuth = (tab = 'login', promptMsg = '') => {
    setAuthPromptMessage(promptMsg || '');
    setAuthModalTab(user ? 'account' : tab);
    setIsBiometricModalOpen(true);
  };

  const requestAuthForFeature = (promptMsg, tab = 'register') => {
    openAuth(tab, promptMsg);
  };

  const handlePasswordResetComplete = () => {
    api.setToken(null);
    refreshUser();
    setResetToken('');
    setAuthModalTab('login');
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
  };

  const openSubscription = () => {
    resurfaceBillingBanners();
    setIsUpgradeModalOpen(true);
  };

  const handleOpenStreakShare = () => {
    if (!user) {
      requestAuthForFeature('Sign in to share your wake streak milestone.', 'register');
      return;
    }
    if (!isPremium) {
      openSubscription();
      return;
    }
    setIsShareModalOpen(true);
  };

  // Alarm Handlers (Guests & signed-in Free Plan share identical 3-active-alarm basic tier; Pro/trial unlock all features)
  const handleOpenAddAlarm = () => {
    audioEngine.unlockAudio();
    setAlarmToEdit(null);
    setIsEditModalOpen(true);
  };

  const handleOpenEditAlarm = (alarm) => {
    audioEngine.unlockAudio();
    if (!user) {
      setGuestActionNotice('edit');
      return;
    }
    setAlarmToEdit(alarm);
    setIsEditModalOpen(true);
  };

  const handleSetAlarmForCountry = (countryItem) => {
    audioEngine.unlockAudio();
    setAlarmToEdit({
      timezone: countryItem.timezone,
      label: `Wake Up in ${countryItem.city}`,
      time: '07:00',
      days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']
    });
    setIsEditModalOpen(true);
  };

  const handleSaveAlarm = async (alarmData) => {
    audioEngine.unlockAudio();
    console.log('[App] 💾 handleSaveAlarm called with data:', alarmData);
    if (!user) {
      try {
        if (alarmData.id) {
          setGuestActionNotice('edit');
        } else {
          setAlarms(createGuestAlarm(alarmData));
          trackAlarmCreated();
        }
      } catch (err) {
        setMilestoneToast(err.message || 'Free plan allows up to 3 active alarms.');
        openSubscription();
      }
      return;
    }
    try {
      if (alarmData.id) {
        await api.updateAlarm(alarmData.id, alarmData);
        console.log('[App] ✅ Alarm updated successfully:', alarmData.id);
      } else {
        await api.createAlarm(alarmData);
        trackAlarmCreated();
        console.log('[App] ✅ New alarm created successfully');
      }
      loadAlarms();
    } catch (err) {
      console.error('[App] Save alarm error:', err);
      if (err?.code === 'FREE_PLAN_ALARM_LIMIT' || err?.code === 'SUBSCRIPTION_REQUIRED') {
        setMilestoneToast(err.message);
        openSubscription();
      }
    }
  };

  const handleToggleAlarm = async (id) => {
    audioEngine.unlockAudio();
    console.log('[App] 🔄 handleToggleAlarm called for alarm ID:', id);
    if (notificationPermission === 'default') {
      try {
        await requestNotificationPermission();
      } catch (e) {}
    }
    if (!user) {
      try {
        setAlarms(toggleGuestAlarm(id));
      } catch (err) {
        setMilestoneToast(err.message || 'Free plan allows up to 3 active alarms.');
        openSubscription();
      }
      return;
    }
    try {
      await api.toggleAlarm(id);
      loadAlarms();
    } catch (err) {
      console.error('Toggle error:', err);
      if (err?.code === 'FREE_PLAN_ALARM_LIMIT' || err?.code === 'SUBSCRIPTION_REQUIRED') {
        setMilestoneToast(err.message);
        openSubscription();
      }
    }
  };

  const handleToggleAmPm = async (id) => {
    if (!user) {
      setGuestActionNotice('edit');
      return;
    }
    const target = alarms.find(a => a.id === id);
    if (!target || !target.time) return;
    const [hStr, mStr] = String(target.time).split(':');
    let h = parseInt(hStr, 10);
    if (isNaN(h)) return;
    // Flip by 12 hours: e.g. 01:57 -> 13:57, 13:57 -> 01:57
    h = (h + 12) % 24;
    const newTime = `${String(h).padStart(2, '0')}:${mStr || '00'}`;
    try {
      await api.updateAlarm(id, { time: newTime });
      loadAlarms();
    } catch (err) {
      console.error('Toggle AM/PM error:', err);
    }
  };

  const handleDeleteAlarm = async (id) => {
    if (!user) {
      setGuestActionNotice('delete');
      return;
    }
    if (!confirm('Are you sure you want to delete this alarm?')) return;
    try {
      await api.deleteAlarm(id);
      loadAlarms();
    } catch (err) {
      console.error('Delete error:', err);
    }
  };

  if (loading) {
    if (isAppMode) {
      return (
        <>
          <AppSplash isAppMode={isAppMode} />
          <AppBootSkeleton />
        </>
      );
    }
    return (
      <div className="min-h-screen bg-[#0a0d14] text-slate-100 flex items-center justify-center">
        <p className="text-sm text-slate-400">Checking your account...</p>
      </div>
    );
  }

  const trialDaysLeftBadge = (() => {
    if (!user || user.isPro) return 0;
    const ends = Date.parse(user.trialEndsAt || '');
    return Number.isFinite(ends) && ends > Date.now()
      ? Math.max(0, Math.ceil((ends - Date.now()) / 86_400_000))
      : 0;
  })();

  const isBannerDismissed = (key) => {
    const until = dismissedBanners[key];
    return typeof until === 'number' && until > Date.now();
  };

  const activeStatusBanner = (() => {
    const candidates = [];

    const isRejectionDismissed = Boolean(
      user?.id &&
      dismissedRejection &&
      dismissedRejection.userId === user.id
    );

    if (user?.subscriptionStatus === 'rejected' && !isPremium && !isRejectionDismissed) {
      candidates.push({
        key: 'payment_rejected',
        tone: 'error',
        Icon: AlertCircle,
        text: user.rejectionReason
          ? `Payment not confirmed: ${user.rejectionReason}`
          : 'Payment not confirmed — resubmit your transfer proof.',
        actionLabel: 'Resubmit Proof',
        onAction: openSubscription
      });
    }

    if (isTrialExpired) {
      candidates.push({
        key: 'trial_ended',
        tone: 'warning',
        Icon: Clock,
        text: 'Your free trial ended. You are on the free plan. Upgrade to unlock greetings, VIP sounds and more.',
        actionLabel: 'Upgrade PRO',
        onAction: openSubscription
      });
    }

    if (user?.subscriptionStatus === 'pending_verification') {
      candidates.push({
        key: 'payment_pending',
        tone: 'warning',
        Icon: Clock,
        text: 'Payment proof received — verification takes up to 24 hours.',
        actionLabel: 'View Proof',
        onAction: openSubscription
      });
    }

    if (isTrialExpiringSoon) {
      candidates.push({
        key: 'trial_expiring',
        tone: 'warning',
        Icon: Clock,
        text: 'Your 7-day free trial ends within 24 hours.',
        actionLabel: 'Upgrade PRO',
        onAction: openSubscription
      });
    }

    if (notificationPermission !== 'granted') {
      if (notificationPermission !== 'unsupported') {
        candidates.push({
          key: 'enable_alerts',
          tone: 'warning',
          Icon: Bell,
          text: notificationPermission === 'denied'
            ? 'Phone alerts are blocked — allow notifications in browser settings.'
            : 'Enable alerts so alarms ring on your lock screen.',
          actionLabel: notificationPermission === 'default' ? 'Enable Alerts' : 'Settings',
          onAction: notificationPermission === 'default'
            ? requestNotificationPermission
            : () => setActiveTab('settings')
        });
      } else if (!isAppMode && notificationService.isIOSBrowser() && !notificationService.isStandalonePWA()) {
        candidates.push({
          key: 'enable_alerts',
          tone: 'warning',
          Icon: Bell,
          text: 'Add AuraAlarm to your Home Screen to enable iPhone alerts.',
          actionLabel: 'How to Install',
          onAction: () => setIsInstallModalOpen(true)
        });
      }
    }

    return candidates.find(b => !isBannerDismissed(b.key)) || null;
  })();

  const isIOS = typeof window !== 'undefined' && (/iPad|iPhone|iPod/.test(navigator.userAgent || '') || ((navigator.platform || '') === 'MacIntel' && navigator.maxTouchPoints > 1));
  const isAndroidNative = typeof window !== 'undefined' && (nativeAlarmService.isAndroidNative() || window.location.protocol === 'capacitor:' || (window.location.hostname === 'localhost' && window.location.port === '') || Boolean(window.Capacitor?.isNativePlatform?.()));
  const showInstallOption = !isIOS && !isAndroidNative && !isAppMode;

  return (
    <div className="min-h-screen bg-[#0a0d14] text-slate-100 flex flex-col font-sans selection:bg-indigo-500 selection:text-white overflow-x-clip">
      <AppSplash isAppMode={isAppMode} />
      
      {/* Top Navbar */}
      <Navbar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        isAppMode={isAppMode}
        screenTitle={SCREEN_TITLES[activeTab] || 'AuraAlarm'}
        onOpenAccountSheet={() => setIsAccountSheetOpen(true)}
        onOpenBiometrics={() => openAuth(user ? 'account' : 'login')}
        onOpenFeedback={() => setIsFeedbackModalOpen(true)}
        onOpenShare={handleOpenStreakShare}
        onOpenInstall={() => setIsInstallModalOpen(true)}
        onOpenUpgrade={openSubscription}
        onOpenAdmin={user?.isAdmin ? () => setIsAdminModalOpen(true) : undefined}
      />

      {/* Single Slim Priority Status Banner (~48px tall) */}
      {activeStatusBanner && (
        <div
          role="status"
          data-banner-key={activeStatusBanner.key}
          className={`border-b ${
            activeStatusBanner.tone === 'error'
              ? 'bg-rose-950/50 border-rose-500/35 text-rose-100'
              : 'bg-amber-950/45 border-amber-500/35 text-amber-100'
          }`}
        >
          <div className="max-w-[1200px] mx-auto px-3 sm:px-6 lg:px-8 min-h-[48px] py-2 flex flex-wrap sm:flex-nowrap items-center justify-between gap-x-2.5 gap-y-1.5">
            <div className="flex items-center gap-2 min-w-0 flex-1 basis-[210px]">
              <activeStatusBanner.Icon className={`w-4 h-4 shrink-0 ${activeStatusBanner.tone === 'error' ? 'text-rose-300' : 'text-amber-300'}`} />
              <p className="text-xs sm:text-sm font-medium leading-snug break-words">
                {activeStatusBanner.text}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0 ml-auto">
              {activeStatusBanner.actionLabel && (
                <button
                  type="button"
                  onClick={activeStatusBanner.onAction}
                  className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-bold whitespace-nowrap transition-colors ${
                    activeStatusBanner.tone === 'error'
                      ? 'bg-rose-500/25 hover:bg-rose-500/35 text-rose-100 border border-rose-400/40'
                      : 'bg-amber-400 hover:bg-amber-300 text-slate-950'
                  }`}
                >
                  {activeStatusBanner.actionLabel}
                </button>
              )}
              <button
                type="button"
                onClick={() => dismissBanner(activeStatusBanner.key)}
                aria-label="Dismiss notification banner"
                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-200 hover:text-white hover:bg-white/10 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Guest Edit / Delete Prompt Banner */}
      {guestActionNotice && !user && (
        <div role="status" className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 pt-4 w-full animate-fadeIn">
          <div className="p-3.5 sm:p-4 rounded-2xl bg-indigo-950/85 border border-indigo-500/40 text-indigo-100 text-xs sm:text-sm font-semibold flex flex-wrap items-center justify-between gap-3 shadow-xl">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <AlertCircle className="w-4 h-4 text-amber-300 shrink-0" />
              <span>
                {t(
                  guestActionNotice === 'edit'
                    ? 'Sign in with a free account to edit alarms.'
                    : 'Sign in with a free account to delete alarms.'
                )}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0 ml-auto">
              <button
                type="button"
                onClick={() => {
                  const msg = guestActionNotice === 'edit'
                    ? 'Sign in with a free account to edit alarms.'
                    : 'Sign in with a free account to delete alarms.';
                  setGuestActionNotice('');
                  openAuth('login', msg);
                }}
                className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold transition-colors"
              >
                {t('Sign in')}
              </button>
              <button
                type="button"
                onClick={() => setGuestActionNotice('')}
                className="text-xs text-indigo-300 hover:text-white underline px-1.5 py-1"
              >
                {t('Dismiss')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Habit Milestone / Notification Toast Bar */}
      {milestoneToast && (
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 pt-4 w-full animate-fadeIn">
          <div className="p-4 rounded-2xl bg-indigo-950/80 border border-indigo-500/40 text-indigo-200 text-xs sm:text-sm font-semibold flex items-center justify-between shadow-xl">
            <div className="flex items-center gap-3">
              <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
              <span>{milestoneToast}</span>
            </div>
            <button
              onClick={() => setMilestoneToast(null)}
              className="text-xs text-indigo-400 hover:text-white underline ml-4"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {shouldCheckReferralReminder
        && referralStats?.subscriberReferralsIn48Hours < 5
        && !referralStats?.subscriberWindowExpired && (
        <div role="status" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-4 w-full animate-fadeIn">
          <div className="flex flex-col gap-3 rounded-2xl border border-amber-500/40 bg-amber-950/40 p-4 text-amber-100 shadow-xl sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <Clock className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
              <div>
                <p className="text-sm font-bold">{t('Your subscription expires within 2 days')}</p>
                <p className="mt-1 text-xs text-amber-100/80">
                  {t('You have {{count}} of 5 invited people with active paid subscriptions. Reach 5 to qualify for the ₦5,000 subscriber reward. Your current expiry date will not change.', {
                    count: referralStats.subscriberReferralsIn48Hours || 0
                  })}
                </p>
              </div>
            </div>
            <button
              onClick={() => setActiveTab('referrals')}
              className="shrink-0 rounded-xl bg-amber-400 px-4 py-2 text-xs font-extrabold text-slate-950 hover:bg-amber-300"
            >
              {t('View referral progress')}
            </button>
          </div>
        </div>
      )}

      {shouldCheckReferralReminder && referralReminderError && !referralStats && (
        <div role="alert" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-4 w-full animate-fadeIn">
          <div className="flex flex-col gap-3 rounded-2xl border border-amber-500/40 bg-amber-950/40 p-4 text-amber-100 shadow-xl sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm">{t(referralReminderError)}</p>
            <button
              onClick={() => setActiveTab('referrals')}
              className="shrink-0 rounded-xl bg-amber-400 px-4 py-2 text-xs font-extrabold text-slate-950 hover:bg-amber-300"
            >
              {t('View referral progress')}
            </button>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <main className={`flex-1 w-full max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-7 ${isAppMode ? 'app-main-content' : ''}`}>
        <div key={isAppMode ? activeTab : 'web'} className={isAppMode ? 'app-tab-panel' : undefined}>
        
        {/* TAB 1: ALARMS */}
        {activeTab === 'alarms' && (
          <div className="space-y-5 sm:space-y-7 animate-fadeIn">
            {/* Concise 1-line summary on first screen */}
            <p className="text-sm text-slate-300 font-medium">
              Smart alarm clock with sleep soundscapes, a global world clock, and local alarms saved right on your device.
            </p>

            {/* Public Landing Section for Unauthenticated Web Visitors (hidden in app-mode) */}
            {!user && !isAppMode && (
              <div className="scroll-mt-24 rounded-3xl glass-panel border border-indigo-500/30 p-6 sm:p-8 lg:p-10 bg-gradient-to-br from-indigo-950/60 via-slate-950 to-slate-900/90 shadow-2xl relative overflow-hidden">
                <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] gap-8 lg:gap-10 items-center">
                  {/* Left Column: Headline, Copy & CTAs */}
                  <div className="min-w-0">
                    <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-500/10 border border-indigo-500/30 text-indigo-300 text-xs font-semibold mb-4">
                      <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      <span>7-Day Free Trial • No Credit Card Required to Start</span>
                    </div>
                    <h1 className="text-3xl sm:text-4xl xl:text-[2.5rem] font-extrabold tracking-normal leading-[1.2] text-balance text-white mb-5">
                      Wake Up Energized with Smart <span className="whitespace-nowrap">Loved-One</span> Alarms &amp; Sleep Soundscapes
                    </h1>
                    <p className="text-base sm:text-[17px] text-slate-300 mb-8 leading-relaxed max-w-2xl">
                      AuraAlarm transforms your wake-up routine with personalized voice greetings, soothing 528Hz relaxing tones, and manual <span className="whitespace-nowrap">check-ins</span> saved in the app only.
                    </p>

                    {/* Call to Action Buttons */}
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3.5">
                      <button
                        onClick={() => openAuth('register')}
                        className="w-full sm:w-auto flex items-center justify-center gap-2.5 px-7 py-4 rounded-2xl bg-gradient-to-r from-indigo-600 via-indigo-500 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white font-extrabold text-base shadow-xl shadow-indigo-600/30 transition-all hover:scale-[1.02] active:scale-95"
                      >
                        <Sparkles className="w-5 h-5 text-amber-300 shrink-0" />
                        <span>Start Free 7-Day Trial</span>
                      </button>
                      <button
                        onClick={() => openAuth('login')}
                        className="w-full sm:w-auto flex items-center justify-center gap-2 px-6 py-4 rounded-2xl bg-slate-900 hover:bg-slate-800 text-slate-300 font-bold text-sm border border-slate-700 transition-all"
                      >
                        <span>Already have an account? Sign In</span>
                      </button>
                    </div>
                    <div className="mt-4">
                      <a
                        href="/learn/"
                        className="inline-flex items-center gap-1.5 text-sm font-semibold text-indigo-300 hover:text-indigo-200 underline underline-offset-4 transition-colors"
                      >
                        <span>Learn: Sleep &amp; Wake-Up Guides &rarr;</span>
                      </a>
                    </div>
                  </div>

                  {/* Right Column (~45% on 1024px+): Pure HTML/CSS App Preview Card (decorative only) */}
                  <div className="hidden lg:flex items-center justify-center min-w-0 relative" aria-hidden="true">
                    <div className="absolute -inset-6 bg-gradient-to-tr from-indigo-600/20 via-violet-500/10 to-emerald-500/15 rounded-full blur-3xl pointer-events-none" />
                    <div className="relative w-full max-w-[380px] rounded-[2rem] border border-slate-700/80 bg-[#0b0f19]/95 p-4 shadow-2xl shadow-black/60 space-y-3.5">
                      {/* Phone Notch / Status Accent */}
                      <div className="flex items-center justify-between px-1">
                        <span className="text-[10px] font-semibold tracking-wider uppercase text-slate-400">
                          AuraAlarm Live
                        </span>
                        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-bold text-emerald-300">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                          Active
                        </span>
                      </div>

                      {/* Loved-One Greeting Header */}
                      <div className="flex items-center gap-3 p-3 rounded-2xl bg-slate-900/90 border border-slate-800">
                        <div className="w-10 h-10 rounded-full bg-gradient-to-br from-indigo-500 via-violet-500 to-pink-500 p-[2px] shrink-0">
                          <div className="w-full h-full rounded-full bg-slate-950 flex items-center justify-center text-xs font-extrabold text-indigo-200">
                            C
                          </div>
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-white truncate">
                            {getLocalGreeting(currentTime)}, champion!
                          </p>
                          <p className="text-[11px] text-slate-400 truncate">
                            Loved-one greeting ready · &ldquo;Today is yours&rdquo;
                          </p>
                        </div>
                        <Heart className="w-4 h-4 text-pink-400 fill-pink-500/30 shrink-0" />
                      </div>

                      {/* Main Preview Alarm Card */}
                      <div className="p-4 rounded-2xl bg-gradient-to-br from-slate-900 via-[#12192b] to-indigo-950/50 border border-indigo-500/35 shadow-lg space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <span className="text-[11px] font-semibold uppercase tracking-wider text-indigo-300">
                              Morning Wake-Up
                            </span>
                            <div className="text-3xl font-extrabold tracking-normal text-white font-mono mt-0.5">
                              06:30 <span className="text-base font-bold text-indigo-300">AM</span>
                            </div>
                          </div>
                          {/* CSS-only Active Toggle Switch */}
                          <div className="w-11 h-6 rounded-full bg-indigo-600 p-0.5 flex items-center justify-end shadow-inner">
                            <span className="w-5 h-5 rounded-full bg-white shadow" />
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 flex-wrap">
                          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].map((d) => (
                            <span
                              key={d}
                              className="px-2 py-0.5 rounded-md bg-indigo-500/20 border border-indigo-400/30 text-[10px] font-bold text-indigo-200"
                            >
                              {d}
                            </span>
                          ))}
                          {['Sat', 'Sun'].map((d) => (
                            <span
                              key={d}
                              className="px-2 py-0.5 rounded-md bg-slate-800/80 text-[10px] font-semibold text-slate-500"
                            >
                              {d}
                            </span>
                          ))}
                        </div>
                      </div>

                      {/* Sleep-Sound Chip & Safe Status */}
                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <div className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-900/90 border border-slate-800 min-w-0 flex-1">
                          <span className="w-6 h-6 rounded-lg bg-amber-500/15 text-amber-300 flex items-center justify-center shrink-0">
                            <Moon className="w-3.5 h-3.5" />
                          </span>
                          <span className="text-[11px] font-semibold text-slate-200 truncate">
                            528Hz Solfeggio · Sleep Aid
                          </span>
                        </div>
                        <span className="px-2.5 py-2 rounded-xl bg-indigo-500/15 border border-indigo-500/30 text-[11px] font-bold text-indigo-300 shrink-0">
                          45m
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 3 Core Benefits — full-width row below hero top so cards have generous width and equal height */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-8 pt-7 border-t border-slate-800/70 items-stretch">
                  <div className="h-full flex flex-col p-5 rounded-2xl bg-slate-900/80 border border-slate-800">
                    <div className="w-9 h-9 rounded-xl bg-pink-500/10 border border-pink-500/20 flex items-center justify-center text-pink-400 mb-3 shrink-0">
                      <Heart className="w-5 h-5 fill-pink-500/30 text-pink-400" />
                    </div>
                    <h3 className="text-sm font-bold text-white mb-1.5 sm:whitespace-nowrap">
                      <span className="whitespace-nowrap">Loved-One</span> Wake Calls
                    </h3>
                    <p className="text-sm text-slate-300 leading-relaxed">
                      Wake up to your special someone&apos;s photo and custom spoken morning greeting every day.
                    </p>
                  </div>

                  <div className="h-full flex flex-col p-5 rounded-2xl bg-slate-900/80 border border-slate-800">
                    <div className="w-9 h-9 rounded-xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400 mb-3 shrink-0">
                      <Moon className="w-5 h-5 text-indigo-400" />
                    </div>
                    <h3 className="text-sm font-bold text-white mb-1.5 sm:whitespace-nowrap">
                      Sleep Aid Sounds
                    </h3>
                    <p className="text-sm text-slate-300 leading-relaxed">
                      Wind down naturally with rain on window, ocean tides, and 528Hz relaxing tones.
                    </p>
                  </div>

                  <div className="h-full flex flex-col p-5 rounded-2xl bg-slate-900/80 border border-slate-800">
                    <div className="w-9 h-9 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400 mb-3 shrink-0">
                      <ShieldCheck className="w-5 h-5 text-emerald-400" />
                    </div>
                    <h3 className="text-sm font-bold text-white mb-1.5 sm:whitespace-nowrap">
                      Private &amp; Reliable
                    </h3>
                    <p className="text-sm text-slate-300 leading-relaxed">
                      Runs smoothly in your browser with screen wake-lock, loud chimes, and zero clutter.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Minimalist Hero Section (shown in browser; app mode uses FAB + clean app bar) */}
            {!isAppMode && (
              <div className="rounded-3xl glass-panel border border-slate-800 p-6 sm:p-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6 relative overflow-hidden">
                <div className="relative z-10 max-w-2xl">
                  <div className="web-only-chrome inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 text-xs font-semibold mb-3">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Secure sign-in • Encrypted in transit (HTTPS)</span>
                  </div>
                  <h1 className="text-3xl sm:text-4xl font-extrabold tracking-normal leading-[1.2] text-white mb-2.5">
                    Minimalist Smart Alarms
                  </h1>
                  <p className="text-sm leading-relaxed text-slate-300">
                    Wake up greeting your special someone, accompanied by adaptive time greetings (&ldquo;Good night&rdquo;, &ldquo;Good morning&rdquo;, &ldquo;Good afternoon&rdquo;, or &ldquo;Good evening&rdquo; — currently &ldquo;{t(getLocalGreeting(currentTime))}&rdquo;) and built-in chimes.
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full md:w-auto">
                  <button
                    onClick={() => setActiveTab('world')}
                    className="flex items-center justify-center gap-2 px-5 py-3.5 rounded-2xl bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700 text-sm font-bold shadow-md transition-all duration-200 active:scale-95"
                  >
                    <Clock className="w-4 h-4 text-indigo-400" />
                    <span>World Clock</span>
                  </button>
                  <button
                    onClick={handleOpenAddAlarm}
                    className="flex items-center justify-center gap-2 px-6 py-3.5 rounded-2xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-bold shadow-xl shadow-indigo-600/30 transition-all duration-200 active:scale-95"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Create Alarm</span>
                  </button>
                </div>
              </div>
            )}

            {/* Calm Membership / VIP Callout (payment errors & pending status live in the single slim priority banner) */}
            {isPremium ? (
              <div className="rounded-2xl p-4 bg-gradient-to-r from-amber-500/15 via-slate-900 to-amber-500/10 border border-amber-500/30 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-amber-500/20 flex items-center justify-center text-amber-400 shrink-0">
                    <Crown className="w-5 h-5 fill-amber-400" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-white">
                        {user.isPro && user.subscriptionStatus === 'active'
                          ? (user.proExpiresAt
                              ? `Your VIP plan is active until ${new Date(user.proExpiresAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}. Thank you!`
                              : 'Your VIP plan is active (Lifetime). Thank you!')
                          : `Aura ${user.proPlanName || 'VIP Member'} Active`}
                      </span>
                      <span className="text-xs font-extrabold uppercase px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-200 border border-amber-500/30">
                        {user.proBadge || 'VIP'}
                      </span>
                    </div>
                    <p className="text-sm text-slate-300 mt-0.5">
                      All VIP sleep frequencies, loved-one greetings, and saved location reminders are unlocked.
                    </p>
                  </div>
                </div>
                <button
                  onClick={openSubscription}
                  className="text-xs font-semibold text-amber-300 hover:underline shrink-0"
                >
                  View Membership Pass
                </button>
              </div>
            ) : (
              <div className="rounded-2xl p-4 bg-gradient-to-r from-indigo-950/80 via-slate-900 to-purple-950/70 border border-indigo-500/30 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-amber-500 to-yellow-400 flex items-center justify-center text-slate-950 font-bold shadow-md shadow-amber-500/20 shrink-0">
                    <Crown className="w-5 h-5 fill-slate-950" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-white flex flex-wrap items-center gap-2">
                      <span>Unlock AuraAlarm VIP</span>
                      <span className="text-xs font-extrabold uppercase px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30">
                        {isNigeriaVisitor ? VIP_HOME_STARTING_LABEL : VIP_HOME_STARTING_LABEL_INTL}
                      </span>
                    </h4>
                    <p className="text-sm text-slate-300 mt-0.5">
                      Unlock loved-one wake screens, 528Hz Solfeggio soundscapes, and unlimited alarms.
                    </p>
                  </div>
                </div>
                <button
                  onClick={openSubscription}
                  className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-500 hover:from-amber-400 hover:to-yellow-400 text-slate-950 text-xs font-extrabold shadow-md shadow-amber-500/20 transition-all shrink-0 active:scale-95"
                >
                  Upgrade to VIP PRO
                </button>
              </div>
            )}

            {/* Alarms Grid */}
            {alarmsLoading && alarms.length === 0 ? (
              <AlarmListSkeleton count={3} />
            ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {alarms.map((alarm) => (
                <AlarmCard
                  key={alarm.id}
                  alarm={alarm}
                  onToggle={handleToggleAlarm}
                  onToggleAmPm={handleToggleAmPm}
                  onEdit={handleOpenEditAlarm}
                  onDelete={handleDeleteAlarm}
                  onTest={testAlarm}
                />
              ))}

              {alarms.length === 0 && (
                <div className="app-card col-span-2 text-center py-14 rounded-3xl glass-card border border-slate-800 px-4">
                  <Clock className="w-12 h-12 text-slate-600 mx-auto mb-3" />
                  <h3 className="text-base font-bold text-white mb-1">No Active Alarms</h3>
                  <p className="text-xs text-slate-400 mb-4">Set your first wake schedule with loved one photo and custom audio.</p>
                  <button
                    onClick={handleOpenAddAlarm}
                    className="px-5 py-2.5 rounded-xl bg-indigo-600 text-xs font-bold text-white"
                  >
                    Set Alarm Now
                  </button>
                </div>
              )}
            </div>
            )}

            {/* Quick Test Feature Callout */}
            <div className="rounded-2xl bg-slate-900/60 border border-slate-800 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm text-slate-300">
              <div className="flex items-center gap-2.5">
                <Volume2 className="w-4 h-4 text-indigo-300 shrink-0" />
                <span>Want to see how your customized alarm looks when ringing? Click the <strong>Play (▶)</strong> button on any alarm card.</span>
              </div>
              <button
                onClick={() => alarms[0] && testAlarm(alarms[0])}
                className="text-xs font-bold text-indigo-300 hover:text-indigo-200 underline shrink-0 self-start sm:self-auto"
              >
                Test Preview
              </button>
            </div>

            {alarms.some(a => a && a.active) && (
              <p className="text-xs text-slate-300 text-center px-2">
                🌙 Tip for tonight: Keep AuraAlarm open and your phone plugged in, and keep your phone&apos;s built-in alarm as a backup.
              </p>
            )}

          </div>
        )}

        {/* TAB 2: GLOBAL WORLD CLOCK & COUNTRY TIMEZONES */}
        {activeTab === 'world' && (
          <WorldClock onSetAlarmForCountry={handleSetAlarmForCountry} />
        )}

        {/* TAB 3: SLEEP AID SOUND GENERATOR */}
        {activeTab === 'sleep' && (
          <SleepSoundPlayer
            onOpenUpgrade={openSubscription}
            onRequestAuth={(msg, tab) => requestAuthForFeature(msg, tab)}
            hasVipAccess={isPremium}
          />
        )}

        {/* TAB 3: FITNESS & NUTRITION */}
        {activeTab === 'fitness' && (
          <FitnessTracker
            onRequestAuth={(msg, tab) => requestAuthForFeature(msg, tab)}
            hasPremiumAccess={isPremium}
            onOpenUpgrade={openSubscription}
          />
        )}

        {/* TAB 4: LOCATION REMINDERS */}
        {activeTab === 'location' && (
          <LocationReminders
            onRequestAuth={(msg, tab) => requestAuthForFeature(msg, tab)}
            hasPremiumAccess={isPremium}
            onOpenUpgrade={openSubscription}
          />
        )}

        {/* TAB 5: DASHBOARD & STREAKS */}
        {activeTab === 'stats' && (
          <DashboardStats
            onOpenShare={handleOpenStreakShare}
            onRequestAuth={(msg, tab) => requestAuthForFeature(msg, tab)}
            hasPremiumAccess={isPremium}
            onOpenUpgrade={openSubscription}
          />
        )}

        {/* TAB 6: LOVED ONE PEACE OF MIND */}
        {activeTab === 'peace' && (
          <LovedOnePeaceOfMind
            onRequestAuth={(msg, tab) => requestAuthForFeature(msg, tab)}
            hasPremiumAccess={isPremium}
            onOpenUpgrade={openSubscription}
          />
        )}

        {activeTab === 'referrals' && (
          <ReferralRewards
            onLogin={() => openAuth('login')}
            onRegister={() => openAuth('register')}
          />
        )}

        {activeTab === 'stopwatch' && <Stopwatch />}
        {activeTab === 'settings' && (
          <SettingsPage
            onOpenAuth={(tab) => openAuth(tab || 'register')}
            onOpenShare={handleOpenStreakShare}
            onOpenFeedback={() => setIsFeedbackModalOpen(true)}
            onOpenInstall={() => setIsInstallModalOpen(true)}
            showInstallOption={showInstallOption}
          />
        )}

        </div>
      </main>

      {/* Native Floating Action Button on Alarms tab in app mode */}
      {isAppMode && activeTab === 'alarms' && (
        <button
          type="button"
          onClick={() => {
            triggerHaptic(10);
            handleOpenAddAlarm();
          }}
          aria-label="Create Alarm"
          style={{ bottom: 'calc(80px + env(safe-area-inset-bottom, 0px))' }}
          className="fixed right-4 z-30 min-w-[56px] h-14 px-4 rounded-2xl bg-indigo-600 hover:bg-indigo-500 text-white shadow-xl shadow-indigo-600/35 flex items-center justify-center gap-2 font-bold text-sm border border-indigo-400/30"
        >
          <Plus className="w-6 h-6" />
          <span>Create Alarm</span>
        </button>
      )}

      {/* Native Fixed Bottom Tab Bar & More Sheet (app mode only) */}
      {isAppMode && (
        <BottomTabBar
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          isMoreOpen={isMoreSheetOpen}
          onOpenMore={() => setIsMoreSheetOpen(true)}
          onCloseMore={() => setIsMoreSheetOpen(false)}
          t={t}
        />
      )}

      {/* Account Sheet (app mode & mobile web avatar menu) */}
      <AccountSheet
        isOpen={isAccountSheetOpen}
        onClose={() => setIsAccountSheetOpen(false)}
        user={user}
        isTrialActive={isFreeTrialActive(user)}
        isTrialExpired={isTrialExpired}
        trialDaysLeft={trialDaysLeftBadge}
        onOpenUpgrade={openSubscription}
        onOpenStreak={() => setActiveTab('stats')}
        onOpenShare={handleOpenStreakShare}
        onOpenFeedback={() => setIsFeedbackModalOpen(true)}
        onOpenInstall={() => setIsInstallModalOpen(true)}
        showInstallOption={showInstallOption}
        onOpenAdmin={user?.isAdmin ? () => setIsAdminModalOpen(true) : undefined}
        onOpenAccountModal={() => openAuth(user ? 'account' : 'login')}
        onOpenSettings={() => setActiveTab('settings')}
        onLogout={logout}
        isAppMode={isAppMode}
      />

      {/* Fullscreen Alarm Ringing Modal */}
      <AlarmRingingModal />

      {/* Alarm Add/Edit Modal */}
      <AlarmEditModal
        isOpen={isEditModalOpen}
        onClose={() => setIsEditModalOpen(false)}
        alarmToEdit={alarmToEdit}
        onSave={handleSaveAlarm}
        isPremium={isPremium}
        onOpenUpgrade={openSubscription}
      />

      {/* Biometric Security Modal */}
      <BiometricAuthModal
        isOpen={isBiometricModalOpen}
        onClose={() => { setIsBiometricModalOpen(false); setAuthPromptMessage(''); }}
        initialTab={authModalTab}
        resetToken={resetToken}
        verifyEmailToken={verifyEmailToken}
        onVerifyComplete={() => {
          setVerifyEmailToken('');
          window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
        }}
        onResetComplete={handlePasswordResetComplete}
        promptMessage={authPromptMessage}
      />

      {/* Feedback & Direct Support Modal (okeke12347@gmail.com) */}
      <FeedbackSupportModal
        isOpen={isFeedbackModalOpen}
        onClose={() => setIsFeedbackModalOpen(false)}
      />

      {/* Social Share Streak Modal */}
      <SocialShareModal
        isOpen={isShareModalOpen}
        onClose={() => setIsShareModalOpen(false)}
        onOpenUpgrade={openSubscription}
      />

      {/* Install Mobile App Modal */}
      <InstallAppModal
        isOpen={isInstallModalOpen}
        onClose={() => setIsInstallModalOpen(false)}
      />

      {/* Android Google Clock Permissions Onboarding Modal */}
      <AndroidAlarmPermissionModal
        isOpen={isAndroidPermissionModalOpen}
        onClose={() => setIsAndroidPermissionModalOpen(false)}
      />

      {/* Direct Monetization & VIP Pro Modal */}
      <UpgradeProModal
        isOpen={isUpgradeModalOpen}
        onClose={() => setIsUpgradeModalOpen(false)}
        onOpenAdmin={user?.isAdmin ? () => setIsAdminModalOpen(true) : undefined}
        onRequestAuth={(msg, tab) => requestAuthForFeature(msg, tab)}
      />

      {/* Owner / Admin Payment Proof Verification Modal */}
      <AdminProofModal
        isOpen={isAdminModalOpen}
        isAdmin={user?.isAdmin}
        onClose={() => setIsAdminModalOpen(false)}
      />

      {/* Minimalist Footer (website only; hidden in app-mode) */}
      <footer className="web-site-footer border-t border-slate-800/80 glass-panel py-6 mt-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col md:flex-row items-center justify-between gap-4 text-xs text-slate-400">
          <div className="flex flex-col sm:flex-row items-center gap-2 sm:gap-4 text-center sm:text-left">
            <div className="flex items-center gap-2">
              <span className="font-bold text-slate-200">AuraAlarm</span>
              <span>• Next-Gen Alarm, Sleep & Wellness Platform</span>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 text-xs">
              <a href="/learn/" target="_blank" rel="noopener noreferrer" className="text-slate-400 hover:text-indigo-400 transition-colors">Learn</a>
              <span>•</span>
              <a href="/about.html" target="_blank" rel="noopener noreferrer" className="text-slate-400 hover:text-indigo-400 transition-colors">About</a>
              <span>•</span>
              <a href="/contact.html" target="_blank" rel="noopener noreferrer" className="text-slate-400 hover:text-indigo-400 transition-colors">Contact</a>
              <span>•</span>
              <a href="/privacy.html" target="_blank" rel="noopener noreferrer" className="text-slate-400 hover:text-indigo-400 transition-colors">Privacy Policy</a>
              <span>•</span>
              <a href="/terms.html" target="_blank" rel="noopener noreferrer" className="text-slate-400 hover:text-indigo-400 transition-colors">Terms of Service</a>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 sm:gap-4">
            <button
              onClick={openSubscription}
              aria-label="VIP"
              title="VIP"
              className="p-2.5 rounded-lg text-amber-400 hover:text-amber-300 hover:bg-slate-800/80 transition-colors"
            >
              <Crown className="w-5 h-5 fill-amber-400" />
            </button>
            <button
              onClick={() => setIsAdminModalOpen(true)}
              aria-label="Owner Portal"
              title="Owner Portal"
              className="p-2.5 rounded-lg text-slate-400 hover:text-amber-400 hover:bg-slate-800/80 transition-colors"
            >
              <Shield className="w-5 h-5" />
            </button>
            <button
              onClick={() => setIsFeedbackModalOpen(true)}
              aria-label="Support: okeke12347@gmail.com"
              title="Support: okeke12347@gmail.com"
              className="p-2.5 rounded-lg text-slate-400 hover:text-indigo-400 hover:bg-slate-800/80 transition-colors"
            >
              <Mail className="w-5 h-5" />
            </button>
            <button
              onClick={() => setIsBiometricModalOpen(true)}
              aria-label="Encrypted in transit (HTTPS)"
              title="Encrypted in transit (HTTPS)"
              className="p-2.5 rounded-lg text-emerald-400 hover:text-emerald-300 hover:bg-slate-800/80 transition-colors"
            >
              <ShieldCheck className="w-5 h-5" />
            </button>
          </div>
        </div>
      </footer>

    </div>
  );
}
