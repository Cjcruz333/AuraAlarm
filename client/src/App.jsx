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
  Moon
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
import { UpgradeProModal } from './components/UpgradeProModal.jsx';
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
import {
  createGuestAlarm,
  updateGuestAlarm,
  toggleGuestAlarm,
  deleteGuestAlarm
} from './utils/guestStorage.js';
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

const isFreeTrialActive = (user) => {
  if (!user || user.username === 'demo') return false;
  if (user.isPro && user.subscriptionStatus === 'active') return false;
  const trialEndsAt = Date.parse(user.trialEndsAt || '');
  return Number.isFinite(trialEndsAt) && trialEndsAt > Date.now();
};

const isFreeTrialExpired = (user) => {
  if (!user || user.username === 'demo' || user.isPro) return false;
  const trialEndsAt = Date.parse(user.trialEndsAt || '');
  return Number.isFinite(trialEndsAt) && trialEndsAt <= Date.now();
};

const isFreeTrialExpiringSoon = (user) => {
  if (!isFreeTrialActive(user)) return false;
  const trialEndsAt = Date.parse(user?.trialEndsAt || '');
  const msRemaining = trialEndsAt - Date.now();
  return msRemaining > 0 && msRemaining <= 24 * 60 * 60 * 1000;
};

const hasActiveSubscription = (user) => {
  if (isFreeTrialActive(user)) return true;
  if (!user?.isPro || user.username === 'demo' || user.subscriptionStatus !== 'active') return false;
  if (user.proPlan === 'pro_lifetime' && !user.proExpiresAt) return true;
  const expiresAt = Date.parse(user.proExpiresAt || '');
  return Number.isFinite(expiresAt) && expiresAt > Date.now();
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
    testAlarm,
    milestoneToast,
    setMilestoneToast,
    currentTime,
    notificationPermission,
    requestNotificationPermission
  } = useAlarm();
  const isPreview = !hasActiveSubscription(user);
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
  const shouldCheckReferralReminder = hasActiveSubscription(user) &&
    user.proPlan !== 'pro_lifetime' &&
    Number.isFinite(expiryTimestamp) &&
    timeUntilExpiry > 0 &&
    timeUntilExpiry <= 2 * 24 * 60 * 60 * 1000;

  // Modals state
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [alarmToEdit, setAlarmToEdit] = useState(null);
  const [resetToken, setResetToken] = useState(getPasswordResetTokenFromHash);
  const [isBiometricModalOpen, setIsBiometricModalOpen] = useState(() => Boolean(resetToken));
  const [isFeedbackModalOpen, setIsFeedbackModalOpen] = useState(false);
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);
  const [isInstallModalOpen, setIsInstallModalOpen] = useState(false);
  const [isAndroidPermissionModalOpen, setIsAndroidPermissionModalOpen] = useState(false);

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
  const [authModalTab, setAuthModalTab] = useState(() => resetToken ? 'reset' : 'login');
  const [authPromptMessage, setAuthPromptMessage] = useState('');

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
    const handlePasswordResetLink = () => {
      const token = getPasswordResetTokenFromHash();
      if (!token) return;
      setResetToken(token);
      setAuthModalTab('reset');
      setIsBiometricModalOpen(true);
    };

    window.addEventListener('hashchange', handlePasswordResetLink);
    return () => window.removeEventListener('hashchange', handlePasswordResetLink);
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
    setIsUpgradeModalOpen(true);
  };

  const handleOpenStreakShare = () => {
    if (!user) {
      requestAuthForFeature('Sign in to share your wake streak milestone.', 'register');
      return;
    }
    if (!hasActiveSubscription(user)) {
      openSubscription();
      return;
    }
    setIsShareModalOpen(true);
  };

  // Alarm Handlers (Guests store locally; signed-in users keep existing subscription/trial flow)
  const handleOpenAddAlarm = () => {
    audioEngine.unlockAudio();
    if (user && isPreview) {
      openSubscription();
      return;
    }
    setAlarmToEdit(null);
    setIsEditModalOpen(true);
  };

  const handleOpenEditAlarm = (alarm) => {
    audioEngine.unlockAudio();
    if (user && isPreview) {
      openSubscription();
      return;
    }
    setAlarmToEdit(alarm);
    setIsEditModalOpen(true);
  };

  const handleSetAlarmForCountry = (countryItem) => {
    audioEngine.unlockAudio();
    if (user && isPreview) {
      openSubscription();
      return;
    }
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
      if (alarmData.id) {
        setAlarms(updateGuestAlarm(alarmData.id, alarmData));
      } else {
        setAlarms(createGuestAlarm(alarmData));
        trackAlarmCreated();
      }
      return;
    }
    if (isPreview) {
      openSubscription();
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
    }
  };

  const handleToggleAlarm = async (id) => {
    audioEngine.unlockAudio();
    console.log('[App] 🔄 handleToggleAlarm called for alarm ID:', id);
    if (user && isPreview) {
      openSubscription();
      return;
    }
    if (notificationPermission === 'default') {
      try {
        await requestNotificationPermission();
      } catch (e) {}
    }
    if (!user) {
      setAlarms(toggleGuestAlarm(id));
      return;
    }
    try {
      await api.toggleAlarm(id);
      loadAlarms();
    } catch (err) {
      console.error('Toggle error:', err);
    }
  };

  const handleToggleAmPm = async (id) => {
    if (user && isPreview) {
      openSubscription();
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
    if (!user) {
      setAlarms(updateGuestAlarm(id, { ...target, time: newTime }));
      return;
    }
    try {
      await api.updateAlarm(id, { ...target, time: newTime });
      loadAlarms();
    } catch (err) {
      console.error('Toggle AM/PM error:', err);
    }
  };

  const handleDeleteAlarm = async (id) => {
    if (user && isPreview) {
      openSubscription();
      return;
    }
    if (!confirm('Are you sure you want to delete this alarm?')) return;
    if (!user) {
      setAlarms(deleteGuestAlarm(id));
      return;
    }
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

  return (
    <div className="min-h-screen bg-[#0a0d14] text-slate-100 flex flex-col font-sans selection:bg-indigo-500 selection:text-white">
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

      {/* Trial Expired Alert Banner */}
      {isTrialExpired ? (
        <div className="bg-rose-950/95 border-b border-rose-500/50 shadow-lg shadow-rose-950/40">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-xl bg-rose-500/20 text-rose-300 shrink-0 mt-0.5">
                <AlertCircle className="w-5 h-5 text-rose-400" />
              </div>
              <div>
                <p className="text-sm font-extrabold text-white flex items-center gap-2">
                  <span>🚨 7-Day Free Trial Ended — Alarms Paused</span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-500/30 text-rose-200 border border-rose-500/40">ACTION REQUIRED</span>
                </p>
                <p className="text-xs text-rose-200/90 mt-0.5">
                  Your saved alarms will <strong>NOT ring</strong> while your trial is expired. Upgrade to Aura Pro to reactivate all your alarms immediately.
                </p>
              </div>
            </div>
            <button
              onClick={openSubscription}
              className="shrink-0 px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 via-yellow-500 to-amber-600 hover:from-amber-400 hover:to-yellow-400 text-slate-950 text-xs font-black shadow-lg shadow-amber-500/20 transition-all hover:scale-105 active:scale-95"
            >
              Reactivate My Alarms (Upgrade)
            </button>
          </div>
        </div>
      ) : isTrialExpiringSoon ? (
        <div className="bg-amber-950/95 border-b border-amber-500/40 shadow-lg shadow-amber-950/30">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-xl bg-amber-500/20 text-amber-300 shrink-0 mt-0.5">
                <Clock className="w-5 h-5 text-amber-400 animate-pulse" />
              </div>
              <div>
                <p className="text-sm font-bold text-white flex items-center gap-2">
                  <span>⚠️ Free Trial Expires Within 24 Hours</span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/30 text-amber-200 border border-amber-500/40">TODAY</span>
                </p>
                <p className="text-xs text-amber-200/90 mt-0.5">
                  Upgrade to Aura Pro now so your scheduled morning alarms continue ringing without interruption.
                </p>
              </div>
            </div>
            <button
              onClick={openSubscription}
              className="shrink-0 px-4 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-500 text-slate-950 text-xs font-extrabold hover:from-amber-400 hover:to-yellow-400 shadow-md"
            >
              Keep Alarms Active
            </button>
          </div>
        </div>
      ) : user && isPreview ? (
        <div className="bg-indigo-950/90 border-b border-indigo-500/30">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div>
              <p className="text-sm font-bold text-white">
                {user?.subscriptionStatus === 'pending_verification' ? 'Payment under review' : 'You’re exploring AuraAlarm preview'}
              </p>
              <p className="text-xs text-indigo-200">
                {user?.subscriptionStatus === 'pending_verification'
                  ? 'Explore the app while we verify your payment. Your account data and paid features unlock after approval.'
                  : 'Explore the app before subscribing. Preview data is sample-only; subscribe to save alarms and use account features.'}
              </p>
            </div>
            <button
              onClick={openSubscription}
              className="shrink-0 px-4 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-500 text-slate-950 text-xs font-extrabold hover:from-amber-400 hover:to-yellow-400"
            >
              {user ? 'View Subscription Plans' : 'Create Account to Subscribe'}
            </button>
            {user?.subscriptionStatus === 'pending_verification' && (
              <button
                onClick={refreshUser}
                className="shrink-0 px-4 py-2 rounded-xl bg-slate-800 border border-slate-700 text-slate-200 text-xs font-bold hover:bg-slate-700"
              >
                Refresh Membership
              </button>
            )}
          </div>
        </div>
      ) : null}

      {notificationPermission !== 'granted' && (
        notificationPermission !== 'unsupported' ? (
          <div className="bg-emerald-950/80 border-b border-emerald-500/30">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div>
                <p className="text-sm font-bold text-white">
                  {notificationPermission === 'denied'
                    ? '🔕 Phone alarm notifications are blocked'
                    : '🔔 Enable Lock-Screen & Home-Screen Alerts'}
                </p>
                <p className="text-xs text-emerald-200/90">
                  {notificationPermission === 'denied'
                    ? 'Allow notifications for AuraAlarm in your phone settings so alarms can ring and show on your screen.'
                    : 'Allow alerts so your alarm rings loudly and shows on your phone screen even when your phone is locked or on the home screen.'}
                </p>
              </div>
              {notificationPermission === 'default' && (
                <button
                  onClick={requestNotificationPermission}
                  className="shrink-0 px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 text-slate-950 text-xs font-extrabold hover:from-emerald-400 hover:to-teal-400 shadow-md shadow-emerald-500/20"
                >
                  Allow Phone Alerts
                </button>
              )}
            </div>
          </div>
        ) : !isAppMode && notificationService.isIOSBrowser() && !notificationService.isStandalonePWA() ? (
          <div className="bg-indigo-950/80 border-b border-indigo-500/30">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div>
                <p className="text-sm font-bold text-white">
                  📱 Enable iPhone Alarm Alerts & Reminders
                </p>
                <p className="text-xs text-indigo-200/85">
                  On iPhone, tap Safari Share (↑) → <strong>Add to Home Screen</strong>, then open AuraAlarm from your Home Screen to allow phone notifications & alarm reminders.
                </p>
              </div>
              <button
                onClick={() => setIsInstallModalOpen(true)}
                className="shrink-0 px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-extrabold"
              >
                How to Install
              </button>
            </div>
          </div>
        ) : null
      )}

      {/* Nighttime Alarm Advice Banner */}
      {alarms.some(a => a && a.active) && (
        <div className="bg-slate-900/90 border-b border-indigo-500/20 py-2.5 px-4 text-center">
          <p className="text-xs text-indigo-300 font-medium">
            🌙 <strong>Tip for tonight:</strong> Keep AuraAlarm open and your phone plugged in tonight. Keep your phone's built-in alarm as a backup.
          </p>
        </div>
      )}

      {/* Habit Milestone / Notification Toast Bar */}
      {milestoneToast && (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-4 w-full animate-fadeIn">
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
            <p className="text-xs sm:text-sm text-slate-400 font-medium">
              Smart alarm clock with sleep soundscapes, a global world clock, and local alarms saved right on your device.
            </p>

            {/* Public Landing Section for Unauthenticated Web Visitors (hidden in app-mode) */}
            {!user && !isAppMode && (
              <div className="rounded-3xl glass-panel border border-indigo-500/30 p-6 sm:p-8 lg:p-9 bg-gradient-to-br from-indigo-950/60 via-slate-950 to-slate-900/90 shadow-2xl relative overflow-hidden">
                <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.22fr)_minmax(0,1fr)] gap-8 lg:gap-10 items-center">
                  {/* Left Column (~55% on desktop): Headline, Copy, 3 Feature Cards & CTAs */}
                  <div className="min-w-0">
                    <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-500/10 border border-indigo-500/30 text-indigo-300 text-xs font-semibold mb-3.5">
                      <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      <span>7-Day Free Trial • No Credit Card Required to Start</span>
                    </div>
                    <h1 className="text-3xl sm:text-4xl xl:text-[2.5rem] font-extrabold tracking-tight text-white mb-3.5 leading-[1.15]">
                      Wake Up Energized with Smart Loved-One Alarms &amp; Sleep Soundscapes
                    </h1>
                    <p className="text-base sm:text-[17px] text-slate-300 mb-6 leading-relaxed">
                      AuraAlarm transforms your wake-up routine with personalized voice greetings, soothing 528Hz Solfeggio frequencies, and automatic loved-one arrival peace-of-mind alerts.
                    </p>

                    {/* 3 Core Benefits */}
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 mb-6">
                      <div className="p-4 lg:p-3.5 xl:p-4 rounded-2xl bg-slate-900/80 border border-slate-800">
                        <div className="w-9 h-9 rounded-xl bg-pink-500/10 border border-pink-500/20 flex items-center justify-center text-pink-400 mb-2.5">
                          <Heart className="w-5 h-5 fill-pink-500/30 text-pink-400" />
                        </div>
                        <h3 className="text-sm font-bold text-white mb-1">Loved-One Wake Calls</h3>
                        <p className="text-xs text-slate-400 leading-relaxed">
                          Wake up to your special someone&apos;s photo and custom spoken morning greeting every day.
                        </p>
                      </div>

                      <div className="p-4 lg:p-3.5 xl:p-4 rounded-2xl bg-slate-900/80 border border-slate-800">
                        <div className="w-9 h-9 rounded-xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400 mb-2.5">
                          <Moon className="w-5 h-5 text-indigo-400" />
                        </div>
                        <h3 className="text-sm font-bold text-white mb-1">VIP Sleep Aid Sounds</h3>
                        <p className="text-xs text-slate-400 leading-relaxed">
                          Fall asleep naturally to rain on window, ocean tides, and 528Hz healing frequencies.
                        </p>
                      </div>

                      <div className="p-4 lg:p-3.5 xl:p-4 rounded-2xl bg-slate-900/80 border border-slate-800">
                        <div className="w-9 h-9 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400 mb-2.5">
                          <ShieldCheck className="w-5 h-5 text-emerald-400" />
                        </div>
                        <h3 className="text-sm font-bold text-white mb-1">Encrypted &amp; Reliable</h3>
                        <p className="text-xs text-slate-400 leading-relaxed">
                          Runs smoothly in your browser with screen wake-lock, loud chimes, and zero clutter.
                        </p>
                      </div>
                    </div>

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
                            Good morning, champion!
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
                            <div className="text-3xl font-extrabold tracking-tight text-white font-mono mt-0.5">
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
                  <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white mb-2">
                    Minimalist Smart Alarms
                  </h1>
                  <p className="text-sm text-slate-300">
                    Wake up greeting your special someone, accompanied by adaptive time greetings ("Good morning", "Good afternoon", or "Good evening"), custom personal media chimes, and instant loved-one peace-of-mind alerts.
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

            {/* Direct Monetization / VIP Member Callout */}
            {user?.subscriptionStatus === 'pending_verification' ? (
              <div className="rounded-2xl p-4 bg-gradient-to-r from-amber-500/20 via-slate-900 to-amber-500/15 border border-amber-500/40 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-amber-500/20 flex items-center justify-center text-amber-400 shrink-0">
                    <Clock className="w-5 h-5 animate-pulse" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-white">Payment proof received. We will confirm within 24 hours.</span>
                      <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30">
                        Pending
                      </span>
                    </div>
                    <p className="text-xs text-slate-300">
                      Reference ({user.pendingReference || 'Under Review'}) is awaiting manual verification against our bank records.
                    </p>
                  </div>
                </div>
                <button
                  onClick={openSubscription}
                  className="w-full sm:w-auto px-4 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 text-xs font-bold transition-all shrink-0"
                >
                  View Submitted Proof
                </button>
              </div>
            ) : user?.subscriptionStatus === 'rejected' ? (
              <div className="rounded-2xl p-4 bg-gradient-to-r from-rose-500/20 via-slate-900 to-rose-500/10 border border-rose-500/40 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-rose-500/20 flex items-center justify-center text-rose-400 shrink-0">
                    <Shield className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-white">Payment Not Confirmed</span>
                      <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/30">
                        Rejected
                      </span>
                    </div>
                    <p className="text-xs text-slate-300">
                      Reason: {user.rejectionReason || 'Transfer could not be verified.'} • Questions? Email{' '}
                      <a href="mailto:okeke12347@gmail.com" className="text-rose-300 underline hover:text-rose-200">
                        okeke12347@gmail.com
                      </a>.
                    </p>
                  </div>
                </div>
                <button
                  onClick={openSubscription}
                  className="w-full sm:w-auto px-4 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/40 text-xs font-bold transition-all shrink-0"
                >
                  Resubmit Proof
                </button>
              </div>
            ) : hasActiveSubscription(user) ? (
              <div className="rounded-2xl p-4 bg-gradient-to-r from-amber-500/15 via-slate-900 to-amber-500/10 border border-amber-500/30 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-amber-500/20 flex items-center justify-center text-amber-400">
                    <Crown className="w-5 h-5 fill-amber-400" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-white">
                        {user.isPro && user.subscriptionStatus === 'active'
                          ? (user.proExpiresAt
                              ? `Your VIP plan is active until ${new Date(user.proExpiresAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}. Thank you!`
                              : 'Your VIP plan is active (Lifetime). Thank you!')
                          : `Aura ${user.proPlanName || 'VIP Member'} Active`}
                      </span>
                      <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30">
                        {user.proBadge || 'VIP'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-300">
                      All VIP sleep frequencies, couple safe pings, and unlimited geofence alerts are unlocked.
                    </p>
                  </div>
                </div>
                <button
                  onClick={openSubscription}
                  className="text-xs font-semibold text-amber-400 hover:underline shrink-0"
                >
                  View Membership Pass
                </button>
              </div>
            ) : (
              <div className="rounded-2xl p-4 bg-gradient-to-r from-indigo-950/80 via-slate-900 to-purple-950/70 border border-indigo-500/30 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-amber-500 to-yellow-400 flex items-center justify-center text-slate-950 font-bold shadow-md shadow-amber-500/20">
                    <Crown className="w-5 h-5 fill-slate-950" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-white flex items-center gap-2">
                      <span>Unlock VIP & Duo Couples Pass</span>
                      <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-400 border border-amber-500/30">
                        From $3.99 / ₦3,000
                      </span>
                    </h4>
                    <p className="text-xs text-slate-300">
                      Sync wake screens with your partner, unlock 528Hz Solfeggio soundscapes, and get unlimited location arrival alarms.
                    </p>
                  </div>
                </div>
                <button
                  onClick={openSubscription}
                  className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-500 hover:from-amber-400 hover:to-yellow-400 text-slate-950 text-xs font-extrabold shadow-md shadow-amber-500/20 transition-all shrink-0 active:scale-95"
                >
                  Upgrade to VIP pro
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
            <div className="rounded-2xl bg-slate-900/60 border border-slate-800 p-4 flex items-center justify-between text-xs text-slate-300">
              <div className="flex items-center gap-2.5">
                <Volume2 className="w-4 h-4 text-indigo-400" />
                <span>Want to see how your customized alarm looks when ringing? Click the <strong>Play (▶)</strong> button on any alarm card.</span>
              </div>
              <button
                onClick={() => alarms[0] && testAlarm(alarms[0])}
                className="text-xs font-bold text-indigo-400 hover:text-indigo-300 underline"
              >
                Test Preview
              </button>
            </div>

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
            hasVipAccess={hasActiveSubscription(user)}
          />
        )}

        {/* TAB 3: FITNESS & NUTRITION */}
        {activeTab === 'fitness' && (
          <FitnessTracker onRequestAuth={(msg, tab) => requestAuthForFeature(msg, tab)} />
        )}

        {/* TAB 4: LOCATION REMINDERS */}
        {activeTab === 'location' && (
          <LocationReminders onRequestAuth={(msg, tab) => requestAuthForFeature(msg, tab)} />
        )}

        {/* TAB 5: DASHBOARD & STREAKS */}
        {activeTab === 'stats' && (
          <DashboardStats
            onOpenShare={handleOpenStreakShare}
            onRequestAuth={(msg, tab) => requestAuthForFeature(msg, tab)}
          />
        )}

        {/* TAB 6: LOVED ONE PEACE OF MIND */}
        {activeTab === 'peace' && (
          <LovedOnePeaceOfMind onRequestAuth={(msg, tab) => requestAuthForFeature(msg, tab)} />
        )}

        {activeTab === 'referrals' && (
          <ReferralRewards
            onLogin={() => openAuth('login')}
            onRegister={() => openAuth('register')}
          />
        )}

        {activeTab === 'stopwatch' && <Stopwatch />}
        {activeTab === 'settings' && <SettingsPage onOpenAuth={(tab) => openAuth(tab || 'register')} />}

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

      {/* Account Sheet from Avatar in app mode */}
      {isAppMode && (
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
          onOpenAdmin={user?.isAdmin ? () => setIsAdminModalOpen(true) : undefined}
          onOpenAccountModal={() => openAuth(user ? 'account' : 'login')}
          onOpenSettings={() => setActiveTab('settings')}
          onLogout={logout}
        />
      )}

      {/* Fullscreen Alarm Ringing Modal */}
      <AlarmRingingModal />

      {/* Alarm Add/Edit Modal */}
      <AlarmEditModal
        isOpen={isEditModalOpen}
        onClose={() => setIsEditModalOpen(false)}
        alarmToEdit={alarmToEdit}
        onSave={handleSaveAlarm}
      />

      {/* Biometric Security Modal */}
      <BiometricAuthModal
        isOpen={isBiometricModalOpen}
        onClose={() => { setIsBiometricModalOpen(false); setAuthPromptMessage(''); }}
        initialTab={authModalTab}
        resetToken={resetToken}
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
            <div className="flex items-center gap-3 text-xs">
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
