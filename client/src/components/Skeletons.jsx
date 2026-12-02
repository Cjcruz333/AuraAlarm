import React from 'react';

export const AlarmListSkeleton = ({ count = 3 }) => (
  <div className="grid grid-cols-1 md:grid-cols-2 gap-4" aria-busy="true" aria-label="Loading alarms">
    {Array.from({ length: count }).map((_, idx) => (
      <div
        key={idx}
        className="rounded-2xl p-5 bg-slate-900/70 border border-slate-800 animate-pulse space-y-4"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-2.5 flex-1">
            <div className="h-9 w-36 rounded-xl bg-slate-800" />
            <div className="h-3.5 w-44 rounded-lg bg-slate-800/80" />
            <div className="h-4 w-32 rounded-lg bg-slate-800/60" />
          </div>
          <div className="h-8 w-14 rounded-full bg-slate-800 shrink-0" />
        </div>
        <div className="flex gap-1.5">
          {Array.from({ length: 7 }).map((__, dIdx) => (
            <div key={dIdx} className="h-5 w-8 rounded-md bg-slate-800/70" />
          ))}
        </div>
      </div>
    ))}
  </div>
);

export const AppBootSkeleton = () => (
  <div className="min-h-screen bg-[#0a0d14] text-slate-100 flex flex-col px-4 py-6 max-w-4xl mx-auto w-full space-y-5 animate-pulse">
    <div className="h-14 rounded-2xl bg-slate-900/90 border border-slate-800" />
    <div className="h-24 rounded-2xl bg-slate-900/70 border border-slate-800" />
    <AlarmListSkeleton count={3} />
  </div>
);

export const CardGridSkeleton = ({ cards = 4 }) => (
  <div className="space-y-6 animate-pulse" aria-busy="true">
    <div className="h-32 rounded-2xl bg-slate-900/70 border border-slate-800" />
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      {Array.from({ length: cards }).map((_, idx) => (
        <div key={idx} className="h-28 rounded-2xl bg-slate-900/70 border border-slate-800" />
      ))}
    </div>
  </div>
);
