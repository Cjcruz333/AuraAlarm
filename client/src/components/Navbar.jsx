import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Moon,
  Activity,
  MapPin,
  BarChart3,
  Heart,
  Fingerprint,
  Share2,
  Mail,
  Flame,
  ShieldCheck,
  Smartphone,
  Crown,
  Globe,
  Gift,
  Timer,
  Settings,
  History,
  LayoutGrid,
  ChevronDown,
  ChevronRight,
  LogOut
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { useAlarm } from '../context/AlarmContext.jsx';
import { useSettings } from '../context/SettingsContext.jsx';
import { nativeAlarmService } from '../services/nativeAlarm.js';
import { alarmLogService } from '../services/alarmLogService.js';
import { trackDownloadAppClick } from '../services/analytics.js';
import { api } from '../services/api.js';
import { triggerHaptic } from '../utils/appMode.js';
import { getLocalGreeting } from '../utils/greeting.js';
import { BottomSheet } from './BottomSheet.jsx';
import { DEFAULT_LOVED_ONE_PHOTO } from '../utils/imageResize.js';

export const Navbar = ({
  activeTab,
  setActiveTab,
  onOpenBiometrics,
  onOpenFeedback,
  onOpenShare,
  onOpenInstall,
  onOpenUpgrade,
  onOpenAdmin,
  isAppMode = false,
  screenTitle = 'Alarms',
  onOpenAccountSheet
}) => {
  const { user, logout } = useAuth();
  const { currentTime } = useAlarm();
  const { t, locale } = useSettings();
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const [isAccountDropdownOpen, setIsAccountDropdownOpen] = useState(false);
  const [showAlarmHistory, setShowAlarmHistory] = useState(false);
  const [alarmLogs, setAlarmLogs] = useState([]);
  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );

  const moreContainerRef = useRef(null);
  const accountContainerRef = useRef(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mql = window.matchMedia('(max-width: 767px)');
    const update = () => setIsMobileViewport(mql.matches);
    update();
    if (mql.addEventListener) {
      mql.addEventListener('change', update);
      return () => mql.removeEventListener('change', update);
    }
    mql.addListener(update);
    return () => mql.removeListener(update);
  }, []);

  useEffect(() => {
    const handleOutsideOrEsc = (e) => {
      if (e.type === 'keydown') {
        if (e.key === 'Escape') {
          setIsMoreOpen(false);
          setIsAccountDropdownOpen(false);
        }
        return;
      }
      if (typeof window !== 'undefined' && window.innerWidth >= 768) {
        if (moreContainerRef.current && !moreContainerRef.current.contains(e.target)) {
          setIsMoreOpen(false);
        }
        if (accountContainerRef.current && !accountContainerRef.current.contains(e.target)) {
          setIsAccountDropdownOpen(false);
        }
      }
    };
    document.addEventListener('mousedown', handleOutsideOrEsc);
    document.addEventListener('keydown', handleOutsideOrEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutsideOrEsc);
      document.removeEventListener('keydown', handleOutsideOrEsc);
    };
  }, []);

  const handleOpenAlarmHistory = () => {
    setAlarmLogs(alarmLogService.getLogs());
    setShowAlarmHistory(prev => !prev);
  };

  const formattedTime = new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h12'
  }).format(currentTime);

  const formattedDate = currentTime.toLocaleDateString(locale, {
    weekday: 'short',
    month: 'short',
    day: 'numeric'
  });
  const greeting = t(getLocalGreeting(currentTime));

  // Compute a clean short user name, stripping email domain and limiting length
  const shortName = (() => {
    if (!user) return '';
    const candidate = (user.name && user.name.trim()) || user.username || user.email || '';
    const firstToken = candidate.trim().split(/\s+/)[0] || '';
    if (firstToken.includes('@')) {
      return firstToken.split('@')[0] || 'Friend';
    }
    return firstToken || 'Friend';
  })();

  const primaryTabs = [
    { id: 'alarms', label: t('Alarms'), shortLabel: t('Alarms'), icon: Bell },
    { id: 'world', label: t('World Clock'), shortLabel: t('World'), icon: Globe },
    { id: 'sleep', label: t('Sleep Aid'), shortLabel: t('Sleep'), icon: Moon },
    { id: 'peace', label: t('Loved One'), shortLabel: t('Loved'), icon: Heart }
  ];

  const moreItems = [
    { id: 'fitness', label: t('Fitness & Fuel'), desc: 'Guided workouts & nutrition tracking', icon: Activity, color: 'text-amber-400 bg-amber-500/15' },
    { id: 'location', label: t('Location Alerts'), desc: 'Saved places & manual proximity check', icon: MapPin, color: 'text-emerald-400 bg-emerald-500/15' },
    { id: 'stats', label: t('Dashboard'), desc: 'Wake streaks & circadian trends', icon: BarChart3, color: 'text-indigo-400 bg-indigo-500/15' },
    { id: 'referrals', label: t('Refer & Earn'), desc: 'Invite friends & unlock rewards', icon: Gift, color: 'text-violet-400 bg-violet-500/15' },
    { id: 'stopwatch', label: t('Stopwatch'), desc: 'Precision timer & lap splits', icon: Timer, color: 'text-cyan-400 bg-cyan-500/15' },
    { id: 'settings', label: t('Settings'), desc: 'Language, sound, clock & legal', icon: Settings, color: 'text-sky-400 bg-sky-500/15' }
  ];

  const isMoreActive = moreItems.some(item => item.id === activeTab);

  // Compute free-trial status from user record (trialEndsAt field set at registration)
  const hasProOrDuo = Boolean(user?.isPro || user?.duoProActive);
  const isTrialActive = (() => {
    if (!user || hasProOrDuo) return false;
    const ends = Date.parse(user.trialEndsAt || '');
    return Number.isFinite(ends) && ends > Date.now();
  })();
  const isTrialExpired = (() => {
    if (!user || hasProOrDuo) return false;
    const ends = Date.parse(user.trialEndsAt || '');
    return Number.isFinite(ends) && ends <= Date.now();
  })();
  const trialDaysLeft = isTrialActive
    ? Math.max(0, Math.ceil((Date.parse(user.trialEndsAt) - Date.now()) / 86_400_000))
    : 0;

  // Detect if running on iOS (iPhone / iPad / iPod) where Android APK download should be hidden
  const isIOS = (() => {
    if (typeof window === 'undefined') return false;
    const ua = navigator.userAgent || '';
    const platform = navigator.platform || '';
    return /iPad|iPhone|iPod/.test(ua) ||
      (platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  })();

  // Detect if already installed/running as native Android APK
  const isAndroidNative = (() => {
    if (typeof window === 'undefined') return false;
    return nativeAlarmService.isAndroidNative() ||
      window.location.protocol === 'capacitor:' ||
      (window.location.hostname === 'localhost' && window.location.port === '') ||
      Boolean(window.Capacitor?.isNativePlatform?.()) ||
      (window.matchMedia?.('(display-mode: standalone)')?.matches && /android/i.test(navigator.userAgent));
  })();

  // Show Android download/install buttons only on Desktop/Android browsers (hide in Android APK, iOS, and app mode)
  const showAppButton = !isIOS && !isAndroidNative && !isAppMode;

  const appSubtitle = user
    ? `${greeting}, ${shortName} • ${formattedDate} • ${formattedTime}`
    : `${greeting} • ${formattedDate} • ${formattedTime}`;

  const trialFullLabel = `Trial: ${trialDaysLeft} day${trialDaysLeft !== 1 ? 's' : ''} left`;
  const trialShortLabel = `Trial: ${trialDaysLeft}d`;

  if (isAppMode) {
    return (
      <header className="sticky top-0 z-40 w-full border-b border-slate-800/80 app-top-bar app-chrome">
        <div className="max-w-3xl mx-auto px-4">
          <div className="flex items-center justify-between gap-2 min-h-[64px] py-2 w-full min-w-0">
            {/* Left: Current Screen Title + Full Greeting & Date/Time */}
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <img
                src="/icons/icon.svg"
                alt="AuraAlarm"
                className="w-8 h-8 rounded-xl shrink-0 shadow-sm shadow-indigo-500/20"
              />
              <div className="min-w-0 flex-1">
                <h1 className="app-title-text text-white">
                  {screenTitle}
                </h1>
                <p
                  className="flex flex-wrap items-baseline gap-x-1 text-xs leading-tight text-slate-200 font-medium"
                  title={appSubtitle}
                >
                  {user ? (
                    <>
                      <span>{greeting},</span>
                      <span className="break-words">{shortName}</span>
                    </>
                  ) : (
                    <span>{greeting}</span>
                  )}
                </p>
                <p className="flex flex-wrap items-center gap-x-1 text-[11px] sm:text-xs leading-tight text-slate-300 font-medium mt-0.5">
                  <span>{formattedDate}</span>
                  <span aria-hidden="true">•</span>
                  <span className="text-slate-200 font-semibold tabular-nums whitespace-nowrap">{formattedTime}</span>
                </p>
              </div>
            </div>

            {/* Right: Compact VIP/Trial button + Avatar button */}
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(10);
                  onOpenUpgrade();
                }}
                aria-label="Membership and VIP"
                className={`min-h-[40px] sm:min-h-[44px] flex items-center justify-center gap-1 px-2 sm:px-2.5 rounded-xl text-[11px] sm:text-xs font-extrabold border transition-transform ${
                  hasProOrDuo
                    ? 'bg-amber-500/20 border-amber-400/60 text-amber-300'
                    : isTrialActive
                      ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-300'
                      : isTrialExpired
                        ? 'bg-amber-500/20 border-amber-500/60 text-amber-200'
                        : 'bg-amber-500 border-amber-400 text-slate-950'
                }`}
              >
                <Crown className={`w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 ${hasProOrDuo ? 'text-amber-400 fill-amber-400' : isTrialActive ? 'text-emerald-400' : isTrialExpired ? 'text-amber-300' : 'fill-slate-950'}`} />
                <span className="font-bold whitespace-nowrap">
                  {hasProOrDuo ? 'VIP' : isTrialActive ? trialShortLabel : isTrialExpired ? 'Expired' : 'PRO'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  triggerHaptic(10);
                  onOpenAccountSheet ? onOpenAccountSheet() : onOpenBiometrics();
                }}
                aria-label="Account menu"
                className="min-w-[40px] min-h-[40px] sm:min-w-[44px] sm:min-h-[44px] w-10 h-10 sm:w-11 sm:h-11 flex items-center justify-center rounded-xl focus:outline-none"
              >
                <div className="relative w-8 h-8 sm:w-9 sm:h-9 rounded-full overflow-hidden border-2 border-slate-700 bg-slate-800 flex items-center justify-center text-xs font-bold text-indigo-300">
                  {user?.lovedOne?.photoUrl ? (
                    <img
                      src={api.resolveAssetUrl(user.lovedOne.photoUrl)}
                      alt={user.lovedOne.name || 'Profile'}
                      onError={(e) => {
                        if (e.currentTarget.src !== DEFAULT_LOVED_ONE_PHOTO) {
                          e.currentTarget.src = DEFAULT_LOVED_ONE_PHOTO;
                        }
                      }}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    (user?.name?.[0] || user?.username?.[0] || 'A').toUpperCase()
                  )}
                </div>
              </button>
            </div>
          </div>
        </div>
      </header>
    );
  }

  return (
    <header className="sticky top-0 z-40 w-full glass-panel border-b border-slate-800/80 pwa-safe-area-top">
      <div className="max-w-[1200px] mx-auto px-2.5 sm:px-6 lg:px-8">
        {/* Top Row: Brand/Greeting on left + at most 3 actions on right */}
        <div className="flex items-center justify-between gap-1.5 sm:gap-2 min-h-[64px] py-2 w-full min-w-0">
          {/* Logo, Title & Greeting */}
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
            <img
              src="/icons/icon.svg"
              alt="AuraAlarm"
              className="w-7 h-7 sm:w-10 sm:h-10 rounded-xl shadow-lg shadow-indigo-500/20 shrink-0"
            />
            <div className="min-w-0 flex-1">
              <span className="block text-[15px] leading-5 sm:text-xl font-bold tracking-normal bg-gradient-to-r from-white via-slate-200 to-indigo-300 bg-clip-text text-transparent whitespace-nowrap">
                AuraAlarm
              </span>
              {/* Phone (< 640px): Full Greeting + name, Full Date • Live Clock */}
              <p
                className="flex sm:hidden flex-wrap items-baseline gap-x-1 text-[11px] leading-tight text-slate-100 font-semibold"
                title={appSubtitle}
              >
                {user ? (
                  <>
                    <span>{greeting},</span>
                    <span className="break-words">{shortName}</span>
                  </>
                ) : (
                  <span>{greeting}</span>
                )}
              </p>
              <p className="flex sm:hidden flex-wrap items-center gap-x-1 text-[11px] leading-tight text-slate-300 font-medium mt-0.5">
                <span>{formattedDate}</span>
                <span aria-hidden="true">•</span>
                <span className="text-slate-200 font-semibold tabular-nums whitespace-nowrap">{formattedTime}</span>
              </p>

              {/* Tablet/Desktop (>= 640px): Single-line Date • Greeting, Name • Live Clock */}
              <p
                className="hidden sm:flex items-center gap-1.5 text-xs text-slate-300 font-medium min-w-0 max-w-full whitespace-nowrap overflow-hidden"
                title={appSubtitle}
              >
                <span className="shrink-0">{formattedDate}</span>
                <span className="shrink-0" aria-hidden="true">•</span>
                {user ? (
                  <span className="flex items-center gap-1 min-w-0">
                    <span className="shrink-0 text-slate-100 font-semibold whitespace-nowrap">{greeting},</span>
                    <span className="truncate min-w-0 text-slate-100 font-semibold">{shortName}</span>
                  </span>
                ) : (
                  <span className="shrink-0 text-slate-100 font-semibold whitespace-nowrap">{greeting}</span>
                )}
                <span className="shrink-0" aria-hidden="true">•</span>
                <span className="shrink-0 text-slate-200 font-semibold tabular-nums">{formattedTime}</span>
              </p>
            </div>
          </div>

          {/* Right Actions: Compact on mobile so greeting/date never squeeze */}
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            {showAppButton && (
              <a
                href="/auraalarm.apk"
                download="auraalarm.apk"
                onClick={() => trackDownloadAppClick('android_header')}
                aria-label="Get Android App"
                className="min-h-[40px] min-w-[40px] sm:min-h-[44px] sm:min-w-[44px] inline-flex items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1.5 sm:py-2 rounded-xl bg-indigo-600/20 hover:bg-indigo-600/35 text-indigo-200 border border-indigo-500/40 text-xs font-bold transition-all whitespace-nowrap shrink-0"
                title="Download AuraAlarm Android APK"
              >
                <Smartphone className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-indigo-300 shrink-0" />
                <span className="hidden sm:inline">Get Android App</span>
              </a>
            )}

            {/* Upgrade PRO / Trial Badge */}
            <button
              type="button"
              onClick={onOpenUpgrade}
              className={`min-h-[40px] sm:min-h-[44px] inline-flex items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-3.5 py-1.5 sm:py-2 rounded-xl text-[11px] sm:text-xs font-extrabold transition-all duration-200 shadow-md whitespace-nowrap shrink-0 ${
                user?.isPro
                  ? 'bg-gradient-to-r from-amber-500/25 via-yellow-500/20 to-amber-500/25 border border-amber-400 text-amber-200'
                  : isTrialActive
                    ? 'bg-gradient-to-r from-emerald-500/20 to-teal-500/20 border border-emerald-400/60 text-emerald-200'
                    : isTrialExpired
                      ? 'bg-amber-500/20 border border-amber-400/60 text-amber-200'
                      : 'bg-gradient-to-r from-amber-500 to-yellow-500 hover:from-amber-400 hover:to-yellow-400 text-slate-950 shadow-amber-500/20'
              }`}
              title={
                hasProOrDuo
                  ? (user?.isPro ? 'Aura Pro VIP Member Active' : 'Aura Duo Member Active')
                  : isTrialActive
                    ? `Free Trial Active — ${trialDaysLeft} day${trialDaysLeft !== 1 ? 's' : ''} left`
                    : isTrialExpired
                      ? 'Free Trial Ended — Click to upgrade'
                      : 'Upgrade to Aura Pro Membership'
              }
            >
              <Crown className={`w-3.5 h-3.5 shrink-0 ${hasProOrDuo ? 'text-amber-300 fill-amber-300' : isTrialActive ? 'text-emerald-300' : isTrialExpired ? 'text-amber-300' : 'fill-slate-950'}`} />
              <span className="sm:hidden font-bold">
                {hasProOrDuo ? 'PRO' : isTrialActive ? trialShortLabel : isTrialExpired ? 'Expired' : 'PRO'}
              </span>
              <span className="hidden sm:inline font-bold">
                {hasProOrDuo ? (user?.isPro ? (user.proBadge || 'PRO VIP') : 'DUO VIP') : isTrialActive ? trialFullLabel : isTrialExpired ? 'Trial Expired' : 'Upgrade PRO'}
              </span>
            </button>

            {/* Sign In (guest) OR Avatar Menu (signed in) */}
            {!user ? (
              <button
                type="button"
                onClick={onOpenBiometrics}
                className="min-h-[40px] sm:min-h-[44px] inline-flex items-center justify-center gap-1.5 px-2 sm:px-3 py-1.5 sm:py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 text-[11px] sm:text-xs font-bold transition-colors whitespace-nowrap shrink-0"
                title="Sign In or Create Account"
              >
                <ShieldCheck className="hidden sm:inline w-4 h-4 text-emerald-400 shrink-0" />
                <span>Sign In</span>
              </button>
            ) : (
              <div className="relative" ref={accountContainerRef}>
                <button
                  type="button"
                  onClick={() => {
                    if (typeof window !== 'undefined' && window.innerWidth < 768 && onOpenAccountSheet) {
                      onOpenAccountSheet();
                    } else {
                      setIsMoreOpen(false);
                      setIsAccountDropdownOpen(open => !open);
                    }
                  }}
                  aria-label="Account menu"
                  aria-expanded={isAccountDropdownOpen}
                  aria-haspopup="menu"
                  className="min-w-[40px] min-h-[40px] sm:min-w-[44px] sm:min-h-[44px] flex items-center justify-center rounded-xl hover:bg-slate-800/70 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                >
                  <div className="relative w-8 h-8 sm:w-9 sm:h-9 rounded-full overflow-hidden border-2 border-slate-700 bg-slate-800 flex items-center justify-center text-xs font-bold text-indigo-200">
                    {user?.lovedOne?.photoUrl ? (
                      <img
                        src={api.resolveAssetUrl(user.lovedOne.photoUrl)}
                        alt={user.lovedOne.name || 'Profile'}
                        onError={(e) => {
                          if (e.currentTarget.src !== DEFAULT_LOVED_ONE_PHOTO) {
                            e.currentTarget.src = DEFAULT_LOVED_ONE_PHOTO;
                          }
                        }}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      (user?.name?.[0] || user?.username?.[0] || 'A').toUpperCase()
                    )}
                    {user?.isPro && (
                      <span className="absolute -top-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-amber-500 flex items-center justify-center">
                        <Crown className="w-2 h-2 text-slate-950 fill-slate-950" />
                      </span>
                    )}
                  </div>
                </button>

                {/* Desktop Account Dropdown */}
                {isAccountDropdownOpen && (
                  <div
                    role="menu"
                    aria-label="Account menu"
                    className="hidden md:block absolute right-0 top-full mt-2 w-72 max-h-[80vh] overflow-y-auto rounded-2xl border border-slate-700 bg-slate-950 p-2.5 shadow-2xl z-50 space-y-1"
                  >
                    <div className="px-3 py-2.5 rounded-xl bg-slate-900/90 border border-slate-800 mb-1.5">
                      <p className="text-sm font-bold text-white truncate">
                        {user.name || user.username}
                      </p>
                      {user.email && (
                        <p className="text-xs text-slate-300 truncate">{user.email}</p>
                      )}
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/30 text-xs font-semibold text-amber-200">
                          🔥 {Number.isFinite(Number(user?.streak)) ? Number(user.streak) : 0}-day streak
                        </span>
                        {isTrialActive && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-xs font-semibold text-emerald-200">
                            {trialFullLabel}
                          </span>
                        )}
                      </div>
                    </div>

                    {user?.subscriptionStatus === 'rejected' && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => { onOpenUpgrade(); setIsAccountDropdownOpen(false); }}
                        className="w-full min-h-[44px] flex items-center justify-between px-3 py-2 rounded-xl text-left text-xs font-bold text-rose-200 bg-rose-950/45 border border-rose-500/35 hover:bg-rose-950/65 transition-colors mb-1"
                      >
                        <span>Resubmit payment proof</span>
                        <ChevronRight className="w-4 h-4 text-rose-300 shrink-0" />
                      </button>
                    )}

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => { setActiveTab('stats'); setIsAccountDropdownOpen(false); }}
                      className="w-full min-h-[44px] flex items-center gap-3 px-3 py-2 rounded-xl text-left text-sm font-medium text-amber-200 hover:bg-slate-800 transition-colors"
                    >
                      <Flame className="w-4 h-4 text-amber-400 shrink-0" />
                      <span>🔥 {Number.isFinite(Number(user?.streak)) ? Number(user.streak) : 0}-day streak</span>
                    </button>

                    {(Number(user?.streak) || 0) >= 1 ? (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => { onOpenShare(); setIsAccountDropdownOpen(false); }}
                        className="w-full min-h-[44px] flex items-center gap-3 px-3 py-2 rounded-xl text-left text-sm font-medium text-slate-200 hover:bg-slate-800 transition-colors"
                      >
                        <Share2 className="w-4 h-4 text-indigo-300 shrink-0" />
                        <span>Share Milestone</span>
                      </button>
                    ) : (
                      <div className="px-3 py-2 rounded-xl text-xs text-slate-400">
                        Complete your first wake-up to start your streak
                      </div>
                    )}

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => { onOpenFeedback(); setIsAccountDropdownOpen(false); }}
                      className="w-full min-h-[44px] flex items-center gap-3 px-3 py-2 rounded-xl text-left text-sm font-medium text-slate-200 hover:bg-slate-800 transition-colors"
                    >
                      <Mail className="w-4 h-4 text-sky-300 shrink-0" />
                      <span>Support &amp; Feedback</span>
                    </button>

                    {showAppButton && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => { onOpenInstall(); setIsAccountDropdownOpen(false); }}
                        className="w-full min-h-[44px] flex items-center gap-3 px-3 py-2 rounded-xl text-left text-sm font-medium text-slate-200 hover:bg-slate-800 transition-colors"
                      >
                        <Smartphone className="w-4 h-4 text-indigo-300 shrink-0" />
                        <span>Install App</span>
                      </button>
                    )}

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => { onOpenBiometrics(); setIsAccountDropdownOpen(false); }}
                      className="w-full min-h-[44px] flex items-center gap-3 px-3 py-2 rounded-xl text-left text-sm font-medium text-slate-200 hover:bg-slate-800 transition-colors"
                    >
                      <Fingerprint className="w-4 h-4 text-emerald-400 shrink-0" />
                      <span>Account &amp; Security</span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleOpenAlarmHistory}
                      className="w-full min-h-[44px] flex items-center justify-between px-3 py-2 rounded-xl text-left text-sm font-medium text-slate-200 hover:bg-slate-800 transition-colors"
                    >
                      <span className="flex items-center gap-3">
                        <History className="w-4 h-4 text-indigo-300 shrink-0" />
                        <span>Alarm History Log</span>
                      </span>
                      <span className="text-xs text-indigo-300">{showAlarmHistory ? 'Hide' : 'View'}</span>
                    </button>

                    {showAlarmHistory && (
                      <div className="my-1 p-2 rounded-xl bg-slate-900 border border-slate-800 space-y-1.5 text-xs">
                        {alarmLogs.length === 0 ? (
                          <p className="text-slate-300 text-center py-2">No alarm triggers logged yet.</p>
                        ) : (
                          <div className="space-y-1.5 max-h-44 overflow-y-auto">
                            {alarmLogs.map(log => (
                              <div key={log.id} className="p-2 rounded-lg bg-slate-950 border border-slate-800">
                                <div className="flex items-center justify-between font-mono font-bold text-white">
                                  <span>{log.scheduledTime}</span>
                                  <span className="text-slate-300 font-normal">{log.firedDate}</span>
                                </div>
                                <div className="flex items-center justify-between mt-1 text-slate-300">
                                  <span>Fired: {log.firedAt}</span>
                                  <span className={log.soundStatus === 'playing' ? 'text-emerald-300' : 'text-amber-300'}>
                                    {log.soundStatus === 'playing' ? 'Sound OK' : 'Blocked'}
                                  </span>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {user?.isAdmin && onOpenAdmin && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => { onOpenAdmin(); setIsAccountDropdownOpen(false); }}
                        className="w-full min-h-[44px] flex items-center gap-3 px-3 py-2 rounded-xl text-left text-sm font-medium text-amber-200 hover:bg-amber-500/15 transition-colors"
                      >
                        <ShieldCheck className="w-4 h-4 text-amber-400 shrink-0" />
                        <span>Owner Portal</span>
                      </button>
                    )}

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => { setActiveTab('settings'); setIsAccountDropdownOpen(false); }}
                      className="w-full min-h-[44px] flex items-center gap-3 px-3 py-2 rounded-xl text-left text-sm font-medium text-slate-200 hover:bg-slate-800 transition-colors"
                    >
                      <Settings className="w-4 h-4 text-slate-300 shrink-0" />
                      <span>{t('Settings')}</span>
                    </button>

                    <div className="pt-1 border-t border-slate-800">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => { setIsAccountDropdownOpen(false); logout(); }}
                        className="w-full min-h-[44px] flex items-center gap-3 px-3 py-2 rounded-xl text-left text-sm font-semibold text-rose-300 hover:bg-rose-500/15 transition-colors"
                      >
                        <LogOut className="w-4 h-4 shrink-0" />
                        <span>Sign Out</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Navigation Row: 5 Items (Alarms, World Clock, Sleep Aid, Loved One, More) */}
        <nav
          aria-label="Primary navigation"
          className="grid grid-cols-5 sm:flex items-center sm:justify-center gap-1 sm:gap-2 py-2 border-t border-slate-800/60"
        >
          {primaryTabs.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setIsMoreOpen(false);
                  setActiveTab(item.id);
                }}
                aria-current={isActive ? 'page' : undefined}
                className={`min-h-[48px] sm:min-h-[44px] min-w-0 inline-flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 px-1 sm:px-3.5 py-1.5 sm:py-2 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${
                  isActive
                    ? 'bg-indigo-600 text-white shadow-sm shadow-indigo-600/30'
                    : 'text-slate-200 hover:text-white bg-slate-800/50 hover:bg-slate-800'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="sm:hidden truncate max-w-full">{item.shortLabel}</span>
                <span className="hidden sm:inline">{item.label}</span>
              </button>
            );
          })}

          {/* More Item: Dropdown on Desktop, Bottom Sheet on Phones */}
          <div className="relative min-w-0" ref={moreContainerRef}>
            <button
              type="button"
              onClick={() => {
                setIsAccountDropdownOpen(false);
                setIsMoreOpen(open => !open);
              }}
              aria-expanded={isMoreOpen}
              aria-haspopup={isMobileViewport ? 'dialog' : 'menu'}
              aria-label={t('More')}
              className={`w-full sm:w-auto min-h-[48px] sm:min-h-[44px] min-w-0 inline-flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 px-1 sm:px-3.5 py-1.5 sm:py-2 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${
                isMoreActive || isMoreOpen
                  ? 'bg-indigo-600 text-white shadow-sm shadow-indigo-600/30'
                  : 'text-slate-200 hover:text-white bg-slate-800/50 hover:bg-slate-800'
              }`}
            >
              <LayoutGrid className="w-4 h-4 shrink-0" />
              <span>{t('More')}</span>
              <ChevronDown className={`w-3.5 h-3.5 hidden sm:inline transition-transform ${isMoreOpen ? 'rotate-180' : ''}`} />
            </button>

            {/* Desktop Dropdown (>= 768px) */}
            {isMoreOpen && (
              <div
                role="menu"
                aria-label="More sections"
                className="hidden md:block absolute right-0 top-full mt-2 w-72 rounded-2xl border border-slate-700 bg-slate-950 p-2 shadow-2xl z-50 space-y-1"
              >
                {moreItems.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="menuitem"
                      aria-current={active ? 'page' : undefined}
                      onClick={() => {
                        setActiveTab(item.id);
                        setIsMoreOpen(false);
                      }}
                      className={`w-full min-h-[44px] flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${
                        active
                          ? 'bg-indigo-600/25 border border-indigo-500/50 text-white'
                          : 'text-slate-200 hover:bg-slate-800/80 border border-transparent'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${item.color}`}>
                          <Icon className="w-4 h-4" />
                        </span>
                        <div className="min-w-0">
                          <span className="block text-sm font-bold text-white truncate">{item.label}</span>
                          <span className="block text-xs text-slate-300 truncate">{item.desc}</span>
                        </div>
                      </div>
                      <ChevronRight className={`w-4 h-4 shrink-0 ${active ? 'text-indigo-300' : 'text-slate-400'}`} />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </nav>

        {/* Mobile Bottom Sheet for "More" (< 768px on web) */}
        <div className="md:hidden">
          <BottomSheet
            isOpen={isMoreOpen && isMobileViewport}
            onClose={() => setIsMoreOpen(false)}
            title={t('More Tools')}
            subtitle="Additional AuraAlarm sections"
            icon={LayoutGrid}
            isAppMode={false}
            variant="sheet"
            backdropClassName="md:hidden"
            trapHistoryBack
          >
            <div className="space-y-2">
              {moreItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      triggerHaptic(10);
                      setIsMoreOpen(false);
                      setActiveTab(item.id);
                    }}
                    className={`m3-list-row w-full min-h-[56px] text-left border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${
                      active
                        ? 'bg-indigo-500/15 border-indigo-500/40'
                        : 'bg-slate-900/75 border-slate-800/90 hover:bg-slate-800/80'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${item.color}`}>
                        <Icon className="w-5 h-5" />
                      </span>
                      <div className="min-w-0">
                        <span className="block text-sm font-bold text-white truncate">{item.label}</span>
                        <span className="block text-sm text-slate-300 truncate">{item.desc}</span>
                      </div>
                    </div>
                    <ChevronRight className={`w-4 h-4 shrink-0 ${active ? 'text-indigo-300' : 'text-slate-400'}`} />
                  </button>
                );
              })}
            </div>
          </BottomSheet>
        </div>
      </div>
    </header>
  );
};
