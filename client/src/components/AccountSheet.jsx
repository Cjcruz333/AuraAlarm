import React, { useState } from 'react';
import {
  Crown,
  Flame,
  Share2,
  Mail,
  ShieldCheck,
  Fingerprint,
  Settings,
  History,
  User,
  ChevronRight,
  LogOut,
  LogIn,
  Smartphone
} from 'lucide-react';
import { BottomSheet } from './BottomSheet.jsx';
import { api } from '../services/api.js';
import { alarmLogService } from '../services/alarmLogService.js';
import { triggerHaptic } from '../utils/appMode.js';
import { DEFAULT_LOVED_ONE_PHOTO } from '../utils/imageResize.js';

export const AccountSheet = ({
  isOpen,
  onClose,
  user,
  isTrialActive,
  isTrialExpired,
  trialDaysLeft,
  onOpenUpgrade,
  onOpenStreak,
  onOpenShare,
  onOpenFeedback,
  onOpenInstall,
  showInstallOption = false,
  onOpenAdmin,
  onOpenAccountModal,
  onOpenSettings,
  onLogout,
  isAppMode = true
}) => {
  const [showAlarmHistory, setShowAlarmHistory] = useState(false);
  const [alarmLogs, setAlarmLogs] = useState([]);

  const toggleHistory = () => {
    triggerHaptic(10);
    if (!showAlarmHistory) {
      setAlarmLogs(alarmLogService.getLogs());
    }
    setShowAlarmHistory(prev => !prev);
  };

  const hasProOrDuo = Boolean(user?.isPro || user?.duoProActive);
  const membershipLabel = hasProOrDuo
    ? (user?.isPro ? (user.proBadge || 'PRO VIP Active') : 'Aura Duo Member Active')
    : isTrialActive
      ? `Trial: ${trialDaysLeft} day${trialDaysLeft !== 1 ? 's' : ''} left`
      : isTrialExpired
        ? 'Trial Expired — Upgrade to restore'
        : !user
          ? 'Create account for 7-day free trial · No card needed'
          : 'View VIP Plans';

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title={user ? (user.name || user.username || 'Account') : 'Guest Mode'}
      subtitle={user ? (user.email || 'Manage profile, membership & support') : 'Sign in to sync alarms & unlock cloud features'}
      icon={User}
      isAppMode={isAppMode}
    >
      <div className="space-y-3">
        {/* Profile Card or Guest Sign-in Prompt */}
        {!user ? (
          <div className="p-4 rounded-2xl bg-gradient-to-br from-indigo-950/70 to-slate-900 border border-indigo-500/35 space-y-3">
            <div>
              <p className="text-[15px] font-bold text-white">You are using Guest Mode</p>
              <p className="text-[12px] text-slate-300 mt-0.5">
                Alarms created right now stay saved on this device. Creating an account starts your 7-day free trial (no card needed) and syncs your local alarms — nothing will be lost.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                triggerHaptic(10);
                onClose();
                onOpenAccountModal();
              }}
              className="w-full min-h-[48px] flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-bold shadow-md shadow-indigo-600/30"
            >
              <LogIn className="w-4 h-4" />
              <span>Sign in / Create account</span>
            </button>
          </div>
        ) : (
        <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-800 flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl overflow-hidden border border-slate-700 shrink-0 bg-slate-800 flex items-center justify-center text-base font-bold text-indigo-300">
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
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-bold text-white truncate">
              {user?.name || user?.username || 'AuraAlarm User'}
            </p>
            {user?.email && (
              <p className="text-[12px] text-slate-400 truncate selectable-text">
                {user.email}
              </p>
            )}
          </div>
        </div>
        )}

        {/* Trial / Membership Status */}
        <button
          type="button"
          onClick={() => {
            triggerHaptic(10);
            onClose();
            onOpenUpgrade();
          }}
          className={`m3-list-row w-full text-left border ${
            hasProOrDuo
              ? 'bg-amber-500/15 border-amber-400/40'
              : isTrialActive
                ? 'bg-emerald-500/15 border-emerald-400/40'
                : isTrialExpired
                  ? 'bg-rose-500/15 border-rose-500/50'
                  : 'bg-amber-500/10 border-amber-500/30'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0">
              <Crown className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <span className="block text-sm font-bold text-white truncate">Membership &amp; Trial</span>
              <span className="block text-xs text-slate-300 truncate">{membershipLabel}</span>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-300 shrink-0" />
        </button>

        {user?.subscriptionStatus === 'rejected' && (
          <button
            type="button"
            onClick={() => {
              triggerHaptic(10);
              onClose();
              onOpenUpgrade();
            }}
            className="w-full px-3.5 py-2.5 rounded-xl bg-rose-950/45 border border-rose-500/35 text-left text-xs font-bold text-rose-200 hover:bg-rose-950/65 transition-colors flex items-center justify-between"
          >
            <span>Resubmit payment proof</span>
            <ChevronRight className="w-4 h-4 text-rose-300 shrink-0" />
          </button>
        )}

        {/* Daily Wake Streak */}
        <button
          type="button"
          onClick={() => {
            triggerHaptic(10);
            onClose();
            onOpenStreak();
          }}
          className="m3-list-row w-full text-left bg-slate-900/80 border border-slate-800 hover:bg-slate-800/80"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center shrink-0">
              <Flame className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <span className="block text-sm font-bold text-white truncate">
                🔥 {Number.isFinite(Number(user?.streak)) ? Number(user.streak) : 0}-day streak
              </span>
              <span className="block text-xs text-slate-300 truncate">Open circadian dashboard</span>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
        </button>

        {/* Share Streak */}
        {(Number(user?.streak) || 0) >= 1 ? (
          <button
            type="button"
            onClick={() => {
              triggerHaptic(10);
              onClose();
              onOpenShare();
            }}
            className="m3-list-row w-full text-left bg-slate-900/80 border border-slate-800 hover:bg-slate-800/80"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-10 h-10 rounded-xl bg-indigo-500/15 text-indigo-400 flex items-center justify-center shrink-0">
                <Share2 className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <span className="block text-sm font-bold text-white truncate">Share Milestone</span>
                <span className="block text-xs text-slate-300 truncate">Download or post your wake streak</span>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
          </button>
        ) : (
          <div className="m3-list-row w-full text-left bg-slate-900/60 border border-slate-800/80 opacity-80">
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-10 h-10 rounded-xl bg-slate-800 text-slate-400 flex items-center justify-center shrink-0">
                <Share2 className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <span className="block text-xs font-semibold text-slate-300">
                  Complete your first wake-up to start your streak
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Direct Support / Mail */}
        <button
          type="button"
          onClick={() => {
            triggerHaptic(10);
            onClose();
            onOpenFeedback();
          }}
          className="m3-list-row w-full text-left bg-slate-900/80 border border-slate-800 hover:bg-slate-800/80"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-sky-500/15 text-sky-400 flex items-center justify-center shrink-0">
              <Mail className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <span className="block text-sm font-bold text-white truncate">Support &amp; Feedback</span>
              <span className="block text-xs text-slate-300 truncate selectable-text">okeke12347@gmail.com</span>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
        </button>

        {/* Install Mobile App (when running on web browser) */}
        {showInstallOption && onOpenInstall && (
          <button
            type="button"
            onClick={() => {
              triggerHaptic(10);
              onClose();
              onOpenInstall();
            }}
            className="m3-list-row w-full text-left bg-slate-900/80 border border-slate-800 hover:bg-slate-800/80"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-10 h-10 rounded-xl bg-indigo-500/15 text-indigo-300 flex items-center justify-center shrink-0">
                <Smartphone className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <span className="block text-sm font-bold text-white truncate">Install Mobile App</span>
                <span className="block text-xs text-slate-300 truncate">Add AuraAlarm to your home screen</span>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
          </button>
        )}

        {/* Security & Account Credentials (signed in only) */}
        {user && (
          <button
            type="button"
            onClick={() => {
              triggerHaptic(10);
              onClose();
              onOpenAccountModal();
            }}
            className="m3-list-row w-full text-left bg-slate-900/80 border border-slate-800 hover:bg-slate-800/80"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center shrink-0">
                <Fingerprint className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <span className="block text-[14px] font-bold text-white truncate">Account &amp; Biometric Lock</span>
                <span className="block text-[12px] text-slate-400 truncate">Sign-in security &amp; profile details</span>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
          </button>
        )}

        {/* Owner / Admin Portal (Admin only) */}
        {user?.isAdmin && onOpenAdmin && (
          <button
            type="button"
            onClick={() => {
              triggerHaptic(10);
              onClose();
              onOpenAdmin();
            }}
            className="m3-list-row w-full text-left bg-amber-500/10 border border-amber-500/30 hover:bg-amber-500/20"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <span className="block text-[14px] font-bold text-amber-200 truncate">Owner Portal</span>
                <span className="block text-[12px] text-amber-300/80 truncate">Review customer payment proofs</span>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-amber-400 shrink-0" />
          </button>
        )}

        {/* Alarm History Log */}
        <div className="rounded-2xl bg-slate-900/80 border border-slate-800 overflow-hidden">
          <button
            type="button"
            onClick={toggleHistory}
            className="m3-list-row w-full text-left hover:bg-slate-800/60"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-10 h-10 rounded-xl bg-indigo-500/15 text-indigo-400 flex items-center justify-center shrink-0">
                <History className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <span className="block text-[14px] font-bold text-white truncate">Alarm History Log</span>
                <span className="block text-[12px] text-slate-400 truncate">Recent fired alarms &amp; audio checks</span>
              </div>
            </div>
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-lg bg-indigo-500/15 text-indigo-300 shrink-0">
              {showAlarmHistory ? 'Hide' : 'View'}
            </span>
          </button>

          {showAlarmHistory && (
            <div className="px-4 pb-3 pt-1 border-t border-slate-800 space-y-2 text-xs">
              <div className="flex items-center justify-between text-slate-400">
                <span>Recent Alarms</span>
                <button
                  type="button"
                  onClick={() => {
                    alarmLogService.clearLogs();
                    setAlarmLogs([]);
                  }}
                  className="text-[11px] text-rose-400 hover:underline px-2 py-1"
                >
                  Clear
                </button>
              </div>
              {alarmLogs.length === 0 ? (
                <p className="text-slate-400 py-2 text-center italic">
                  No alarm triggers logged yet.
                </p>
              ) : (
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {alarmLogs.map((log) => (
                    <div key={log.id} className="p-2.5 rounded-xl bg-slate-950 border border-slate-800">
                      <div className="flex items-center justify-between font-mono font-bold text-white">
                        <span>Set: {log.scheduledTime}</span>
                        <span className="text-slate-400 font-normal">{log.firedDate}</span>
                      </div>
                      <div className="flex items-center justify-between mt-1 text-[11px] text-slate-300">
                        <span>Fired: {log.firedAt}</span>
                        <span className={log.soundStatus === 'playing' ? 'text-emerald-400' : 'text-amber-400'}>
                          {log.soundStatus === 'playing' ? 'Sound OK' : 'Sound Blocked'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Settings */}
        <button
          type="button"
          onClick={() => {
            triggerHaptic(10);
            onClose();
            onOpenSettings();
          }}
          className="m3-list-row w-full text-left bg-slate-900/80 border border-slate-800 hover:bg-slate-800/80"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-slate-800 text-slate-300 flex items-center justify-center shrink-0">
              <Settings className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <span className="block text-[14px] font-bold text-white truncate">Settings &amp; Legal</span>
              <span className="block text-[12px] text-slate-400 truncate">Sound, clock format, About, Privacy &amp; Terms</span>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
        </button>

        {/* Sign Out */}
        {user && onLogout && (
          <button
            type="button"
            onClick={() => {
              triggerHaptic(10);
              onClose();
              onLogout();
            }}
            className="m3-list-row w-full text-left bg-rose-500/10 border border-rose-500/25 hover:bg-rose-500/20"
          >
            <div className="flex items-center gap-3">
              <span className="w-10 h-10 rounded-xl bg-rose-500/15 text-rose-400 flex items-center justify-center shrink-0">
                <LogOut className="w-5 h-5" />
              </span>
              <span className="text-[14px] font-bold text-rose-200">Sign Out</span>
            </div>
          </button>
        )}
      </div>
    </BottomSheet>
  );
};
