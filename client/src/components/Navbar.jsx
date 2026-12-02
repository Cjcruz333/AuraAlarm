import React, { useState } from 'react';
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
  Menu,
  X,
  Gift,
  Timer,
  Settings,
  History,
  CheckCircle,
  AlertTriangle,
  XCircle
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { useAlarm } from '../context/AlarmContext.jsx';
import { useSettings } from '../context/SettingsContext.jsx';
import { nativeAlarmService } from '../services/nativeAlarm.js';
import { alarmLogService } from '../services/alarmLogService.js';
import { trackDownloadAppClick } from '../services/analytics.js';
import { api } from '../services/api.js';
import { triggerHaptic } from '../utils/appMode.js';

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
  const { user } = useAuth();
  const { currentTime } = useAlarm();
  const { t, locale, formatTime } = useSettings();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [showAlarmHistory, setShowAlarmHistory] = useState(false);
  const [alarmLogs, setAlarmLogs] = useState([]);

  const handleOpenAlarmHistory = () => {
    setAlarmLogs(alarmLogService.getLogs());
    setShowAlarmHistory(prev => !prev);
  };

  const formattedTime = formatTime(currentTime);

  const formattedDate = currentTime.toLocaleDateString(locale, {
    weekday: 'short',
    month: 'short',
    day: 'numeric'
  });
  const greeting = currentTime.getHours() < 12
    ? t('Good morning')
    : currentTime.getHours() < 17
      ? t('Good afternoon')
      : t('Good evening');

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

  const navItems = [
    { id: 'alarms', label: t('Alarms'), icon: Bell },
    { id: 'world', label: t('World Clock'), icon: Globe },
    { id: 'sleep', label: t('Sleep Aid'), icon: Moon },
    { id: 'fitness', label: t('Fitness & Fuel'), icon: Activity },
    { id: 'location', label: t('Location Alerts'), icon: MapPin },
    { id: 'stats', label: t('Dashboard'), icon: BarChart3 },
    { id: 'peace', label: t('Loved One'), icon: Heart },
    { id: 'referrals', label: t('Refer & Earn'), icon: Gift },
    { id: 'stopwatch', label: t('Stopwatch'), icon: Timer },
    { id: 'settings', label: t('Settings'), icon: Settings }
  ];

  // Compute free-trial status from user record (trialEndsAt field set at registration)
  const isTrialActive = (() => {
    if (!user || user.isPro) return false;
    const ends = Date.parse(user.trialEndsAt || '');
    return Number.isFinite(ends) && ends > Date.now();
  })();
  const isTrialExpired = (() => {
    if (!user || user.isPro) return false;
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

  // Show App download/install buttons only on Desktop/Android browsers (hide completely in Android APK and on iPhone/iPad)
  const showAppButton = !isIOS && !isAndroidNative && !isAppMode;

  const appSubtitle = user
    ? `${greeting}, ${shortName} • ${formattedDate} • ${formattedTime}`
    : `${greeting} • ${formattedDate} • ${formattedTime}`;

  if (isAppMode) {
    return (
      <header className="sticky top-0 z-40 w-full border-b border-slate-800/80 app-top-bar app-chrome">
        <div className="max-w-3xl mx-auto px-4">
          <div className="flex items-center justify-between gap-2 min-h-[64px] py-2 w-full min-w-0">
            {/* Left: Current Screen Title + 2-Line Subtitle (Line 1: Greeting + Name, Line 2: Date • Live Time) */}
            <div className="flex items-center gap-2.5 min-w-0 flex-1 overflow-hidden">
              <img
                src="/icons/icon.svg"
                alt="AuraAlarm"
                className="w-8 h-8 rounded-xl shrink-0 shadow-sm shadow-indigo-500/20"
              />
              <div className="min-w-0 flex-1 overflow-hidden">
                <h1 className="app-title-text text-white truncate">
                  {screenTitle}
                </h1>
                <p
                  className="flex items-center gap-1 text-[12px] leading-[16px] text-slate-300 font-medium min-w-0 max-w-full whitespace-nowrap overflow-hidden"
                  title={appSubtitle}
                >
                  {user ? (
                    <>
                      <span className="shrink-0">{greeting},</span>
                      <span className="truncate min-w-0">{shortName}</span>
                    </>
                  ) : (
                    <span className="shrink-0">{greeting}</span>
                  )}
                </p>
                <p className="text-[11px] leading-[14px] text-slate-400 font-medium truncate whitespace-nowrap block max-w-full">
                  {formattedDate} • {formattedTime}
                </p>
              </div>
            </div>

            {/* Right: ONLY VIP/Crown button + Avatar button (44px+ tap targets) */}
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(10);
                  onOpenUpgrade();
                }}
                aria-label="Membership and VIP"
                className={`min-h-[44px] min-w-[44px] flex items-center justify-center gap-1.5 px-2.5 rounded-xl text-xs font-extrabold border transition-transform ${
                  user?.isPro
                    ? 'bg-amber-500/20 border-amber-400/60 text-amber-300'
                    : isTrialActive
                      ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-300'
                      : isTrialExpired
                        ? 'bg-rose-500/25 border-rose-500/70 text-rose-200'
                        : 'bg-amber-500 border-amber-400 text-slate-950'
                }`}
              >
                <Crown className={`w-4 h-4 shrink-0 ${user?.isPro ? 'text-amber-400 fill-amber-400' : isTrialActive ? 'text-emerald-400' : isTrialExpired ? 'text-rose-300' : 'fill-slate-950'}`} />
                <span className="font-bold">
                  {user?.isPro ? 'VIP' : isTrialActive ? `${trialDaysLeft}d` : isTrialExpired ? 'VIP' : 'VIP'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  triggerHaptic(10);
                  onOpenAccountSheet ? onOpenAccountSheet() : onOpenBiometrics();
                }}
                aria-label="Account menu"
                className="min-w-[44px] min-h-[44px] w-11 h-11 flex items-center justify-center rounded-xl focus:outline-none"
              >
                <div className="relative w-9 h-9 rounded-full overflow-hidden border-2 border-slate-700 bg-slate-800 flex items-center justify-center text-xs font-bold text-indigo-300">
                  {user?.lovedOne?.photoUrl ? (
                    <img
                      src={api.resolveAssetUrl(user.lovedOne.photoUrl)}
                      alt={user.lovedOne.name || 'Account'}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span>{(shortName?.[0] || user?.name?.[0] || user?.username?.[0] || 'A').toUpperCase()}</span>
                  )}
                  {user?.isPro && (
                    <span className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-amber-500 flex items-center justify-center">
                      <Crown className="w-2 h-2 text-slate-950 fill-slate-950" />
                    </span>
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
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between gap-2 h-16 lg:h-20 w-full min-w-0">
          
          {/* Logo, Title & Greeting (Left side - flexible with text truncation) */}
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1 mr-1 sm:mr-2">
            <img
              src="/icons/icon.svg"
              alt="AuraAlarm"
              className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl sm:rounded-2xl shadow-lg shadow-indigo-500/20 shrink-0"
            />
            <div className="min-w-0 flex-1 overflow-hidden">
              <div className="flex items-center gap-1.5 sm:gap-2">
                <span className="text-base sm:text-xl font-bold tracking-tight bg-gradient-to-r from-white via-slate-200 to-indigo-300 bg-clip-text text-transparent whitespace-nowrap">
                  AuraAlarm
                </span>
                <span className="hidden sm:inline-flex px-2 py-0.5 text-[10px] font-semibold tracking-wider uppercase bg-indigo-500/10 text-indigo-400 border border-indigo-500/20 rounded-full shrink-0">
                  HTTPS
                </span>
              </div>
              <p
                className="text-[11px] sm:text-xs text-slate-400 font-medium truncate block max-w-full"
                title={user ? `${greeting}, ${user.name || user.email || shortName}` : `${greeting} • ${formattedTime}`}
              >
                <span className="hidden sm:inline">{formattedDate} • </span>
                <span className="text-slate-200 font-semibold truncate">
                  {user ? `${greeting}, ${shortName}` : greeting}
                </span>
                <span className="hidden sm:inline"> • {formattedTime}</span>
              </p>
            </div>
          </div>

          {/* Right Action Icons & Streak (Desktop XL only) */}
          <div className="hidden xl:flex items-center gap-2 shrink-0">
            {showAppButton && (
              <a
                href="/auraalarm.apk"
                download="auraalarm.apk"
                onClick={() => trackDownloadAppClick('android_desktop_header')}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600/20 hover:bg-indigo-600/35 text-indigo-300 border border-indigo-500/40 text-xs font-bold transition-all shadow-sm"
                title="Download AuraAlarm Android APK"
              >
                <Smartphone className="w-4 h-4 text-indigo-400" />
                <span>Get Android App</span>
              </a>
            )}

            {/* VIP PRO / Upgrade Membership / Trial Button */}
            <button
              onClick={onOpenUpgrade}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-extrabold transition-all duration-200 shadow-md ${
                user?.isPro
                  ? 'bg-gradient-to-r from-amber-500/25 via-yellow-500/20 to-amber-500/25 border border-amber-400 text-amber-300 shadow-amber-500/10'
                  : isTrialActive
                    ? 'bg-gradient-to-r from-emerald-500/25 to-teal-500/20 border border-emerald-400/60 text-emerald-300 shadow-emerald-500/10'
                    : isTrialExpired
                      ? 'bg-gradient-to-r from-rose-500/30 to-amber-500/25 border border-rose-500/70 text-rose-300 shadow-rose-500/20 animate-pulse'
                      : 'bg-gradient-to-r from-amber-500 to-yellow-500 hover:from-amber-400 hover:to-yellow-400 text-slate-950 shadow-amber-500/20 hover:scale-105 active:scale-95'
              }`}
              title={
                user?.isPro
                  ? 'Aura Pro VIP Member Active'
                  : isTrialActive
                    ? `Free Trial Active — ${trialDaysLeft} day${trialDaysLeft !== 1 ? 's' : ''} left`
                    : isTrialExpired
                      ? 'Free Trial Ended — Alarms Paused! Click to upgrade'
                      : 'Upgrade to Aura Pro Membership'
              }
            >
              <Crown className={`w-3.5 h-3.5 ${user?.isPro ? 'text-amber-400 fill-amber-400' : isTrialActive ? 'text-emerald-400' : isTrialExpired ? 'text-rose-400' : 'fill-slate-950'}`} />
              <span>
                {user?.isPro
                  ? (user.proBadge || 'PRO VIP')
                  : isTrialActive
                    ? `Trial · ${trialDaysLeft}d left`
                    : isTrialExpired
                      ? 'Trial Expired'
                      : 'Upgrade PRO'}
              </span>
            </button>

            {/* Gamification Streak Pill */}
            <button
              onClick={() => setActiveTab('stats')}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-400 text-xs font-semibold hover:bg-amber-500/20 transition-colors"
              title="Current Daily Wake Streak"
            >
              <Flame className="w-4 h-4 text-amber-500 animate-bounce" />
              <span>{user?.streak || 7} Days</span>
            </button>

            {/* Social Share Button */}
            <button
              onClick={onOpenShare}
              className="p-2 rounded-xl bg-slate-800/60 text-slate-300 hover:text-white hover:bg-slate-700/60 border border-slate-700/50 transition-colors"
              title="Share Streak & Milestone"
            >
              <Share2 className="w-4 h-4" />
            </button>

            {/* Feedback / Support Inquiry */}
            <button
              onClick={onOpenFeedback}
              className="p-2 rounded-xl bg-indigo-500/10 text-indigo-300 hover:bg-indigo-500/20 border border-indigo-500/25 transition-colors relative"
              title="Direct Support / Feedback (okeke12347@gmail.com)"
            >
              <Mail className="w-4 h-4" />
            </button>

            {user?.isAdmin && (
              <button
                onClick={onOpenAdmin}
                className="p-2 rounded-xl bg-amber-500/10 text-amber-300 hover:bg-amber-500/20 border border-amber-500/30 transition-colors"
                title="Owner Portal: Review Customer Payment Proofs"
              >
                <ShieldCheck className="w-4 h-4 text-amber-400" />
              </button>
            )}

            {/* Account Sign-In / Profile */}
            <button
              onClick={onOpenBiometrics}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 border border-slate-700 text-slate-300 text-xs font-semibold hover:bg-slate-700 transition-colors"
              title="Account Sign-In"
            >
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span className="hidden sm:inline">{user ? 'Account' : 'Sign In'}</span>
            </button>

            {/* Install Mobile App Button */}
            {showAppButton && (
              <button
                onClick={onOpenInstall}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600/30 hover:bg-indigo-600 text-indigo-300 hover:text-white border border-indigo-500/40 text-xs font-bold transition-all shadow-sm"
                title="Install Mobile App on Phone"
              >
                <Smartphone className="w-4 h-4" />
                <span className="hidden lg:inline">Install App</span>
              </button>
            )}

            {/* User Avatar with Loved One Indicator */}
            <div 
              onClick={() => setActiveTab('peace')}
              className="cursor-pointer relative w-9 h-9 rounded-xl overflow-hidden border border-slate-700 hover:border-indigo-500 transition-colors"
              title="Loved One Settings"
            >
              {user?.lovedOne?.photoUrl ? (
                <img 
                  src={api.resolveAssetUrl(user.lovedOne.photoUrl)}
                  alt={user.lovedOne.name} 
                  className="w-full h-full object-cover" 
                />
              ) : (
                <div className="w-full h-full bg-slate-800 flex items-center justify-center text-xs font-bold text-indigo-400">
                  {user?.name?.[0] || 'A'}
                </div>
              )}
              {user?.isPro && (
                <div className="absolute top-0 right-0 bg-amber-500 rounded-bl-md p-0.5 shadow">
                  <Crown className="w-2.5 h-2.5 text-slate-950 fill-slate-950" />
                </div>
              )}
            </div>

          </div>

          {/* Right Action Icons & Mobile Menu (xl:hidden) */}
          <div className="relative flex xl:hidden items-center gap-2 shrink-0">
            {/* "App" button: hidden on small screens (< sm/480px) and moved into hamburger menu; visible only on wider screens */}
            {showAppButton && (
              <a
                href="/auraalarm.apk"
                download="auraalarm.apk"
                onClick={() => trackDownloadAppClick('android_mobile_header')}
                className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold bg-indigo-600/25 hover:bg-indigo-600/35 text-indigo-300 border border-indigo-500/40 transition-colors shadow-sm shrink-0"
                title="Download AuraAlarm Android App (.apk)"
              >
                <Smartphone className="w-3.5 h-3.5 text-indigo-400" />
                <span>App</span>
              </a>
            )}

            {/* Compact "4d Trial" / PRO badge on small screens */}
            <button
              onClick={onOpenUpgrade}
              className={`flex items-center gap-1 sm:gap-1.5 px-2.5 py-1.5 sm:px-3 sm:py-2 rounded-xl text-xs font-extrabold shadow-md shrink-0 transition-transform active:scale-95 ${
                user?.isPro
                  ? 'bg-gradient-to-r from-amber-500/25 via-yellow-500/20 to-amber-500/25 border border-amber-400 text-amber-300'
                  : isTrialActive
                    ? 'bg-gradient-to-r from-emerald-500/25 to-teal-500/20 border border-emerald-400/60 text-emerald-300'
                    : isTrialExpired
                      ? 'bg-gradient-to-r from-rose-500/30 to-amber-500/25 border border-rose-500/70 text-rose-300 animate-pulse'
                      : 'bg-gradient-to-r from-amber-500 to-yellow-500 text-slate-950 shadow-amber-500/20'
              }`}
              title={
                user?.isPro
                  ? 'Membership: PRO VIP Active'
                  : isTrialActive
                    ? `Free Trial Active — ${trialDaysLeft} day${trialDaysLeft !== 1 ? 's' : ''} left`
                    : isTrialExpired
                      ? 'Free Trial Ended — Click to upgrade'
                      : 'View subscription plans'
              }
            >
              <Crown className={`w-3.5 h-3.5 shrink-0 ${user?.isPro ? 'text-amber-400 fill-amber-400' : isTrialActive ? 'text-emerald-400' : isTrialExpired ? 'text-rose-400' : 'fill-slate-950'}`} />
              <span className="sm:hidden font-bold">
                {user?.isPro ? 'PRO' : isTrialActive ? `${trialDaysLeft}d` : isTrialExpired ? 'Expired' : 'PRO'}
              </span>
              <span className="hidden sm:inline font-bold">
                {user?.isPro ? (user.proBadge || 'PRO') : isTrialActive ? `${trialDaysLeft}d Trial` : isTrialExpired ? 'Expired' : 'Upgrade'}
              </span>
            </button>

            {/* Clear gap before hamburger button */}
            <button
              onClick={() => setIsMobileMenuOpen(open => !open)}
              className="p-2 rounded-xl bg-slate-800/80 border border-slate-700 text-slate-200 hover:bg-slate-700/80 transition-colors shrink-0"
              aria-label={isMobileMenuOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={isMobileMenuOpen}
            >
              {isMobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>

            {isMobileMenuOpen && (
              <div className="absolute right-0 top-full mt-2 w-72 max-h-[85vh] overflow-y-auto rounded-2xl border border-slate-700 bg-slate-950 p-2.5 shadow-2xl z-50">
                {!user && (
                  <button
                    onClick={() => {
                      setIsMobileMenuOpen(false);
                      onOpenBiometrics();
                    }}
                    className="w-full flex items-center justify-center gap-2 px-3 py-2.5 mb-1.5 rounded-xl text-sm font-bold text-white bg-indigo-600 hover:bg-indigo-500 transition-colors shadow-sm"
                  >
                    <ShieldCheck className="w-4 h-4 shrink-0" />
                    <span>Sign in / Create account</span>
                  </button>
                )}

                {/* Download Android APK prominent in hamburger menu */}
                {showAppButton && (
                  <a
                    href="/auraalarm.apk"
                    download="auraalarm.apk"
                    onClick={() => {
                      trackDownloadAppClick('android_hamburger_menu');
                      setIsMobileMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-3 px-3 py-2.5 mb-1.5 rounded-xl text-left text-sm font-semibold text-indigo-300 bg-indigo-950/40 hover:bg-indigo-900/50 border border-indigo-500/30 transition-colors shadow-sm"
                  >
                    <Smartphone className="w-4 h-4 text-indigo-400 shrink-0" />
                    <span>Download Android App (.apk)</span>
                  </a>
                )}

                {/* Alarm History / Overnight Test Log Toggle */}
                <button
                  onClick={handleOpenAlarmHistory}
                  className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-left text-sm font-semibold text-indigo-300 bg-indigo-950/40 hover:bg-indigo-900/50 border border-indigo-500/30 transition-colors"
                >
                  <span className="flex items-center gap-2.5">
                    <History className="w-4 h-4 text-indigo-400" />
                    <span>Alarm History Log</span>
                  </span>
                  <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-indigo-500/20 text-indigo-300 font-mono">
                    {showAlarmHistory ? 'Hide' : 'View (10)'}
                  </span>
                </button>

                {/* Expandable Alarm History Records */}
                {showAlarmHistory && (
                  <div className="my-2 p-2 rounded-xl bg-slate-900/90 border border-slate-800 space-y-2 text-xs">
                    <div className="flex items-center justify-between pb-1 border-b border-slate-800 text-[11px] font-semibold text-slate-400">
                      <span>Recent Alarms</span>
                      <button
                        onClick={() => { alarmLogService.clearLogs(); setAlarmLogs([]); }}
                        className="text-[10px] text-slate-500 hover:text-rose-400"
                      >
                        Clear
                      </button>
                    </div>

                    {alarmLogs.length === 0 ? (
                      <p className="text-[11px] text-slate-400 text-center py-2 italic">
                        No alarm triggers logged yet. Alarms will record here when fired.
                      </p>
                    ) : (
                      <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                        {alarmLogs.map(log => (
                          <div key={log.id} className="p-2 rounded-lg bg-slate-950/80 border border-slate-800/80">
                            <div className="flex items-center justify-between font-mono font-bold text-white text-[11px]">
                              <span>⏰ Set: {log.scheduledTime}</span>
                              <span className="text-slate-400 text-[10px] font-normal">{log.firedDate}</span>
                            </div>
                            <div className="flex items-center justify-between mt-1 text-[10px] text-slate-300">
                              <span>Fired: <strong className="text-indigo-300">{log.firedAt}</strong></span>
                              <span className={`px-1.5 py-0.2 rounded font-semibold ${
                                log.soundStatus === 'playing' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'
                              }`}>
                                {log.soundStatus === 'playing' ? 'Sound: OK' : 'Sound: Blocked'}
                              </span>
                            </div>
                            <div className="mt-1 flex items-center justify-between text-[10px] text-slate-400">
                              <span>Action: <strong className={log.action === 'dismissed' ? 'text-emerald-400' : log.action === 'snoozed' ? 'text-amber-400' : 'text-slate-300'}>
                                {log.action.toUpperCase()}
                              </strong></span>
                              {log.actionTime && <span>at {log.actionTime}</span>}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
                <button
                  onClick={() => { setActiveTab('stats'); setIsMobileMenuOpen(false); }}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left text-sm text-amber-300 hover:bg-slate-800"
                >
                  <Flame className="w-4 h-4" /> {user?.streak || 7} day streak
                </button>
                <button
                  onClick={() => { onOpenShare(); setIsMobileMenuOpen(false); }}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left text-sm text-slate-200 hover:bg-slate-800"
                >
                  <Share2 className="w-4 h-4" /> Share streak
                </button>
                <button
                  onClick={() => { onOpenFeedback(); setIsMobileMenuOpen(false); }}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left text-sm text-slate-200 hover:bg-slate-800"
                >
                  <Mail className="w-4 h-4" /> Support
                </button>
                {user?.isAdmin && (
                  <button
                    onClick={() => { onOpenAdmin(); setIsMobileMenuOpen(false); }}
                    className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left text-sm text-slate-200 hover:bg-slate-800"
                  >
                    <ShieldCheck className="w-4 h-4" /> Owner portal
                  </button>
                )}
                <button
                  onClick={() => { onOpenBiometrics(); setIsMobileMenuOpen(false); }}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left text-sm text-slate-200 hover:bg-slate-800"
                >
                  <Fingerprint className="w-4 h-4" /> Security
                </button>
                {showAppButton && (
                  <button
                    onClick={() => { onOpenInstall(); setIsMobileMenuOpen(false); }}
                    className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left text-sm text-slate-200 hover:bg-slate-800"
                  >
                    <Smartphone className="w-4 h-4" /> Install app
                  </button>
                )}
                <button
                  onClick={() => { setActiveTab('stopwatch'); setIsMobileMenuOpen(false); }}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left text-sm text-slate-200 hover:bg-slate-800"
                >
                  <Timer className="w-4 h-4" /> {t('Stopwatch')}
                </button>
                <button
                  onClick={() => { setActiveTab('settings'); setIsMobileMenuOpen(false); }}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left text-sm text-slate-200 hover:bg-slate-800"
                >
                  <Settings className="w-4 h-4" /> {t('Settings')}
                </button>
                <button
                  onClick={() => { setActiveTab('peace'); setIsMobileMenuOpen(false); }}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left text-sm text-slate-200 hover:bg-slate-800"
                >
                  <Heart className="w-4 h-4" /> Loved one settings
                </button>
              </div>
            )}
          </div>

        </div>

        {/* Navigation stays on its own row to avoid crowding the header controls. */}
        <nav className="flex overflow-x-auto py-2 gap-2 border-t border-slate-800/60 no-scrollbar xl:justify-center">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                  isActive
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-400 hover:text-white bg-slate-800/50'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

      </div>
    </header>
  );
};
