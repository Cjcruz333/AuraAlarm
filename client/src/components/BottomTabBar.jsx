import React from 'react';
import {
  Bell,
  Globe,
  Moon,
  Activity,
  LayoutGrid,
  MapPin,
  BarChart3,
  Heart,
  Gift,
  Timer,
  Settings,
  ChevronRight
} from 'lucide-react';
import { BottomSheet } from './BottomSheet.jsx';
import { triggerHaptic } from '../utils/appMode.js';

const PRIMARY_TABS = [
  { id: 'alarms', labelKey: 'Alarms', icon: Bell },
  { id: 'world', labelKey: 'World Clock', shortLabel: 'World', icon: Globe },
  { id: 'sleep', labelKey: 'Sleep', icon: Moon },
  { id: 'fitness', labelKey: 'Fitness', icon: Activity }
];

const MORE_SECTIONS = [
  { id: 'location', labelKey: 'Location Alerts', desc: 'Arrival & departure geofence pings', icon: MapPin, color: 'text-emerald-400 bg-emerald-500/15' },
  { id: 'stats', labelKey: 'Dashboard', desc: 'Wake streaks & circadian trends', icon: BarChart3, color: 'text-amber-400 bg-amber-500/15' },
  { id: 'peace', labelKey: 'Loved One', desc: 'Photo wake cards & check-in alerts', icon: Heart, color: 'text-pink-400 bg-pink-500/15' },
  { id: 'referrals', labelKey: 'Refer & Earn', desc: 'Invite friends & unlock rewards', icon: Gift, color: 'text-violet-400 bg-violet-500/15' },
  { id: 'stopwatch', labelKey: 'Stopwatch', desc: 'Precision timer & lap splits', icon: Timer, color: 'text-cyan-400 bg-cyan-500/15' },
  { id: 'settings', labelKey: 'Settings', desc: 'Language, sound, clock & legal', icon: Settings, color: 'text-indigo-400 bg-indigo-500/15' }
];

export const BottomTabBar = ({
  activeTab,
  onSelectTab,
  isMoreOpen,
  onOpenMore,
  onCloseMore,
  t = (s) => s
}) => {
  const isMoreActive = MORE_SECTIONS.some(item => item.id === activeTab);

  return (
    <>
      <nav
        aria-label="Primary app navigation"
        className="fixed bottom-0 left-0 right-0 z-40 border-t border-slate-800/90 bg-[#0d121d]/92 backdrop-blur-xl app-chrome"
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
      >
        <div className="grid grid-cols-5 items-center h-16 max-w-xl mx-auto px-1">
          {PRIMARY_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            const displayLabel = tab.shortLabel ? t(tab.shortLabel) : t(tab.labelKey);
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  triggerHaptic(10);
                  onSelectTab(tab.id);
                }}
                aria-current={active ? 'page' : undefined}
                className="min-w-[48px] min-h-[48px] h-full flex flex-col items-center justify-center gap-0.5 px-1 rounded-xl focus:outline-none"
              >
                <span
                  className={`flex items-center justify-center w-12 h-7 rounded-full transition-colors duration-200 ${
                    active ? 'bg-indigo-500/25 text-indigo-300' : 'text-slate-400'
                  }`}
                >
                  <Icon className={`w-[18px] h-[18px] ${active ? 'stroke-[2.4]' : 'stroke-[1.9]'}`} />
                </span>
                <span
                  className={`text-[11px] leading-[14px] font-semibold truncate max-w-full ${
                    active ? 'text-indigo-300 font-bold' : 'text-slate-400'
                  }`}
                >
                  {displayLabel}
                </span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => {
              triggerHaptic(10);
              onOpenMore();
            }}
            aria-expanded={isMoreOpen}
            aria-label={t('More')}
            className="min-w-[48px] min-h-[48px] h-full flex flex-col items-center justify-center gap-0.5 px-1 rounded-xl focus:outline-none"
          >
            <span
              className={`flex items-center justify-center w-12 h-7 rounded-full transition-colors duration-200 ${
                isMoreActive || isMoreOpen ? 'bg-indigo-500/25 text-indigo-300' : 'text-slate-400'
              }`}
            >
              <LayoutGrid className={`w-[18px] h-[18px] ${isMoreActive || isMoreOpen ? 'stroke-[2.4]' : 'stroke-[1.9]'}`} />
            </span>
            <span
              className={`text-[11px] leading-[14px] font-semibold truncate max-w-full ${
                isMoreActive || isMoreOpen ? 'text-indigo-300 font-bold' : 'text-slate-400'
              }`}
            >
              {t('More')}
            </span>
          </button>
        </div>
      </nav>

      <BottomSheet
        isOpen={isMoreOpen}
        onClose={onCloseMore}
        title={t('More Tools')}
        subtitle="Additional AuraAlarm sections"
        icon={LayoutGrid}
        isAppMode
      >
        <div className="space-y-2">
          {MORE_SECTIONS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  triggerHaptic(10);
                  onCloseMore();
                  onSelectTab(item.id);
                }}
                className={`m3-list-row w-full text-left border transition-colors ${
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
                    <span className="block text-[14px] font-bold text-white truncate">{t(item.labelKey)}</span>
                    <span className="block text-[12px] text-slate-400 truncate">{item.desc}</span>
                  </div>
                </div>
                <ChevronRight className={`w-4 h-4 shrink-0 ${active ? 'text-indigo-300' : 'text-slate-500'}`} />
              </button>
            );
          })}
        </div>
      </BottomSheet>
    </>
  );
};
