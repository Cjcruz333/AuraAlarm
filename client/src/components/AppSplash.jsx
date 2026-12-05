import React, { useEffect, useState } from 'react';

/**
 * Brief (<1s) native-feel in-app splash shown ONLY in installed app mode.
 */
export const AppSplash = ({ isAppMode }) => {
  const [phase, setPhase] = useState(() => (isAppMode ? 'visible' : 'hidden'));

  useEffect(() => {
    if (!isAppMode) {
      setPhase('hidden');
      return undefined;
    }
    const fadeTimer = setTimeout(() => setPhase('fading'), 550);
    const hideTimer = setTimeout(() => setPhase('hidden'), 800);
    return () => {
      clearTimeout(fadeTimer);
      clearTimeout(hideTimer);
    };
  }, [isAppMode]);

  if (!isAppMode || phase === 'hidden') return null;

  return (
    <div
      aria-hidden="true"
      className={`fixed inset-0 z-[100] bg-[#0a0d14] flex flex-col items-center justify-center transition-opacity duration-250 pointer-events-none ${
        phase === 'fading' ? 'opacity-0' : 'opacity-100'
      }`}
    >
      <img
        src="/icons/icon.svg"
        alt="AuraAlarm"
        className="w-20 h-20 rounded-3xl shadow-2xl shadow-indigo-500/25 mb-4"
      />
      <span className="text-xl font-extrabold tracking-normal text-white">AuraAlarm</span>
    </div>
  );
};
