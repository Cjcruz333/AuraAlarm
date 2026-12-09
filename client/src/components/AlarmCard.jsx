import React from 'react';
import { Volume2, Heart, Play, Edit3, Trash2, Lock, Globe, Clock, Sun, Moon } from 'lucide-react';
import { useSettings } from '../context/SettingsContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { notificationService } from '../services/notificationService.js';
import { triggerHaptic, useAppMode } from '../utils/appMode.js';

const FULL_DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const AlarmCard = ({ alarm, onToggle, onEdit, onDelete, onTest, onToggleAmPm, isGuest: isGuestProp }) => {
  const { t, formatTime } = useSettings();
  const auth = useAuth();
  const isGuest = isGuestProp !== undefined ? isGuestProp : !auth?.user;
  const isAppMode = useAppMode();
  const allDays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  const hourNumber = parseInt(String(alarm.time || '00:00').split(':')[0], 10) || 0;
  const isPM = hourNumber >= 12;

  // Compute friendly countdown to next trigger
  const countdownText = (() => {
    if (!alarm.active) return t('Alarm is disabled');
    const nextDate = notificationService.getNextTriggerDate(alarm);
    if (!nextDate) return t('No scheduled days');
    const now = new Date();
    const diffMs = nextDate.getTime() - now.getTime();
    if (diffMs <= 0) return t('Rings in less than a minute');
    const totalMinutes = Math.round(diffMs / (60 * 1000));
    const hours = Math.floor(totalMinutes / 60);
    const mins = totalMinutes % 60;

    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const startOfTarget = new Date(nextDate.getFullYear(), nextDate.getMonth(), nextDate.getDate()).getTime();
    const dayDiff = Math.round((startOfTarget - startOfToday) / (24 * 60 * 60 * 1000));

    let dayLabel = 'today';
    if (dayDiff === 1 && diffMs <= 36 * 60 * 60 * 1000) {
      dayLabel = 'tomorrow';
    } else if (dayDiff > 1 || diffMs > 24 * 60 * 60 * 1000) {
      dayLabel = FULL_DAY_NAMES[nextDate.getDay()];
    }

    const timeSpan = hours === 0
      ? `${mins}m`
      : (mins === 0 ? `${hours}h` : `${hours}h ${mins}m`);

    return `⏰ Rings ${dayLabel} in ${timeSpan}`;
  })();

  return (
    <div className={`app-card relative overflow-hidden rounded-2xl p-4 sm:p-6 transition-all duration-300 border ${
      alarm.active 
        ? 'glass-card border-indigo-500/30 shadow-lg shadow-indigo-500/5' 
        : 'bg-slate-900/40 border-slate-800/60 opacity-60'
    }`}>
      <div className="flex items-start justify-between gap-4">
        
        {/* Left: Time & Information */}
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <span className="text-3xl sm:text-4xl font-extrabold tracking-normal text-white font-mono">
              {formatTime(alarm.time)}
            </span>

            {/* Quick 1-Click AM / PM Switcher Button (locked for guests) */}
            {onToggleAmPm && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  triggerHaptic(10);
                  onToggleAmPm(alarm.id);
                }}
                aria-disabled={isGuest ? 'true' : undefined}
                aria-label={t(isGuest ? 'Sign in with a free account to edit alarms.' : 'Switch AM/PM')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-extrabold rounded-lg transition-all border shadow-sm ${
                  isGuest
                    ? 'bg-slate-800/60 text-slate-400 border-slate-700/60 hover:text-amber-300'
                    : isPM
                      ? 'bg-indigo-600/30 hover:bg-indigo-600/50 text-indigo-300 border-indigo-500/40'
                      : 'bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border-amber-500/40'
                }`}
                title={isGuest
                  ? t('Sign in with a free account to edit alarms.')
                  : `Currently ${isPM ? 'PM (Afternoon/Night)' : 'AM (Early Morning)'}. Click to switch to ${isPM ? 'AM' : 'PM'}`}
              >
                {isGuest ? <Lock className="w-3 h-3 text-slate-400" /> : (isPM ? <Moon className="w-3 h-3 text-indigo-400" /> : <Sun className="w-3 h-3 text-amber-400" />)}
                <span>{isPM ? 'PM' : 'AM'}</span>
                {!isGuest && <span className="text-xs font-normal ml-0.5 text-slate-200">⇄ Switch</span>}
              </button>
            )}
          </div>

          {/* Next Ring Countdown Badge */}
          <p className="text-xs font-semibold text-amber-300 mb-2 flex items-center gap-1.5">
            <span>{countdownText}</span>
          </p>

          <h3 className="text-base font-semibold text-slate-100 truncate mb-2">
            {alarm.label || t('Alarm')}
          </h3>

          {/* Days tags */}
          <div className="flex flex-wrap gap-1 mb-3.5">
            {allDays.map(day => {
              const isSelected = (alarm.days || []).includes(day);
              return (
                <span
                  key={day}
                  className={`text-xs font-semibold px-2 py-0.5 rounded-md ${
                    isSelected
                      ? 'bg-indigo-600/30 text-indigo-200 border border-indigo-500/40'
                      : 'bg-slate-800/60 text-slate-300'
                  }`}
                >
                  {day}
                </span>
              );
            })}
          </div>

          {/* Meta badges: Sound & Loved One */}
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800/80 border border-slate-700/60">
              <Volume2 className="w-3.5 h-3.5 text-indigo-400" />
              <span className="truncate max-w-[140px]">{alarm.soundName || t('Gentle Dawn Chimes')}</span>
            </span>

            {alarm.timezone && alarm.timezone !== 'Local' && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-500/10 border border-indigo-500/30 text-indigo-300">
                <Globe className="w-3.5 h-3.5 text-indigo-400" />
                <span className="truncate max-w-[140px]">{alarm.timezone}</span>
              </span>
            )}

            {alarm.photoUrl && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-pink-500/10 border border-pink-500/20 text-pink-300">
                <Heart className="w-3.5 h-3.5 fill-pink-400 text-pink-400" />
                <span>{alarm.lovedOneName || t('Custom Photo')}</span>
              </span>
            )}
          </div>
        </div>

        {/* Right: Toggle Switch & Actions */}
        <div className="flex flex-col items-end gap-3 shrink-0">
          
          {/* Active Toggle Switch (Material 3 in app-mode, standard on web) */}
          <button
            type="button"
            role="switch"
            aria-checked={Boolean(alarm.active)}
            onClick={() => {
              triggerHaptic(10);
              onToggle(alarm.id);
            }}
            className={
              isAppMode
                ? `m3-switch ${alarm.active ? 'm3-switch--on' : 'm3-switch--off'}`
                : `w-13 h-7 flex items-center rounded-full p-1 transition-colors duration-200 ${
                    alarm.active ? 'bg-indigo-600' : 'bg-slate-800'
                  }`
            }
            title={t(alarm.active ? 'Disable alarm' : 'Enable alarm')}
          >
            <div
              className={
                isAppMode
                  ? 'm3-switch-thumb shadow-md'
                  : `bg-white w-5 h-5 rounded-full shadow-md transform transition-transform duration-200 ${
                      alarm.active ? 'translate-x-6' : 'translate-x-0'
                    }`
              }
            />
          </button>

          {/* Action buttons */}
          <div className="flex items-center gap-1 mt-1">
            {/* Test Alarm Preview Button */}
            <button
              type="button"
              onClick={() => {
                triggerHaptic(10);
                onTest(alarm);
              }}
              className={`${isAppMode ? 'min-w-[40px] min-h-[40px] flex items-center justify-center' : 'p-2'} rounded-xl bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-300 border border-indigo-500/20 transition-colors`}
              title={t('Test Alarm Screen Preview')}
            >
              <Play className="w-3.5 h-3.5" />
            </button>

            {/* Edit (locked for guests) */}
            <button
              type="button"
              onClick={() => {
                triggerHaptic(10);
                onEdit(alarm);
              }}
              aria-disabled={isGuest ? 'true' : undefined}
              aria-label={t(isGuest ? 'Sign in with a free account to edit alarms.' : 'Edit Alarm')}
              className={`${isAppMode ? 'min-w-[40px] min-h-[40px] flex items-center justify-center' : 'p-2'} rounded-xl transition-colors ${
                isGuest
                  ? 'bg-slate-800/60 text-slate-500 hover:text-amber-300 border border-slate-700/60'
                  : 'bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white'
              }`}
              title={t(isGuest ? 'Sign in with a free account to edit alarms.' : 'Edit Alarm')}
            >
              {isGuest ? <Lock className="w-3.5 h-3.5" /> : <Edit3 className="w-3.5 h-3.5" />}
            </button>

            {/* Delete (locked for guests) */}
            <button
              type="button"
              onClick={() => {
                triggerHaptic(10);
                onDelete(alarm.id);
              }}
              aria-disabled={isGuest ? 'true' : undefined}
              aria-label={t(isGuest ? 'Sign in with a free account to delete alarms.' : 'Delete Alarm')}
              className={`${isAppMode ? 'min-w-[40px] min-h-[40px] flex items-center justify-center' : 'p-2'} rounded-xl transition-colors ${
                isGuest
                  ? 'bg-slate-800/60 text-slate-500 hover:text-amber-300 border border-slate-700/60'
                  : 'bg-slate-800 hover:bg-rose-950/60 text-slate-400 hover:text-rose-400'
              }`}
              title={t(isGuest ? 'Sign in with a free account to delete alarms.' : 'Delete Alarm')}
            >
              {isGuest ? <Lock className="w-3.5 h-3.5" /> : <Trash2 className="w-3.5 h-3.5" />}
            </button>
          </div>

        </div>

      </div>
    </div>
  );
};
