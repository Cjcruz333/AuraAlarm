import React, { useRef, useState, useEffect } from 'react';
import { X } from 'lucide-react';
import { triggerHaptic } from '../utils/appMode.js';

/**
 * Native-style Material 3 Bottom Sheet when running in app mode,
 * or standard centered modal dialog when running on normal desktop/mobile web.
 */
export const BottomSheet = ({
  isOpen,
  onClose,
  title,
  subtitle,
  icon: Icon,
  isAppMode = true,
  canClose = true,
  maxWidthClass = 'max-w-xl',
  headerRight = null,
  hideHeader = false,
  noBodyPadding = false,
  panelClassName = '',
  children
}) => {
  const [dragOffset, setDragOffset] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const startYRef = useRef(null);

  useEffect(() => {
    if (!isOpen) {
      setDragOffset(0);
      setIsDragging(false);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleTouchStart = (e) => {
    if (!canClose || !isAppMode) return;
    startYRef.current = e.touches?.[0]?.clientY ?? null;
    setIsDragging(true);
  };

  const handleTouchMove = (e) => {
    if (!canClose || !isAppMode || startYRef.current === null) return;
    const currentY = e.touches?.[0]?.clientY ?? startYRef.current;
    const delta = Math.max(0, currentY - startYRef.current);
    setDragOffset(delta);
  };

  const handleTouchEnd = () => {
    if (!canClose || !isAppMode) return;
    setIsDragging(false);
    if (dragOffset > 85) {
      triggerHaptic(10);
      setDragOffset(0);
      onClose?.();
    } else {
      setDragOffset(0);
    }
    startYRef.current = null;
  };

  const handleBackdropClick = (e) => {
    if (!canClose) return;
    if (e.target === e.currentTarget) {
      triggerHaptic(8);
      onClose?.();
    }
  };

  return (
    <div
      onClick={handleBackdropClick}
      className={`fixed inset-0 z-50 flex ${
        isAppMode
          ? 'items-end justify-center bg-black/75 backdrop-blur-sm app-sheet-backdrop'
          : 'items-center justify-center p-2 sm:p-4 bg-black/85 backdrop-blur-md overflow-y-auto animate-fadeIn'
      }`}
    >
      <div
        role="dialog"
        aria-modal="true"
        style={
          isAppMode && dragOffset > 0
            ? {
                transform: `translateY(${dragOffset}px)`,
                transition: isDragging ? 'none' : 'transform 180ms ease-out'
              }
            : undefined
        }
        className={`relative w-full overflow-x-hidden flex flex-col bg-[#111623] border border-slate-700/80 shadow-2xl ${
          isAppMode
            ? `max-w-lg max-h-[88dvh] rounded-t-[24px] border-b-0 app-sheet-panel`
            : `${maxWidthClass} max-h-[92vh] rounded-3xl`
        } ${panelClassName}`}
      >
        {/* Drag Handle / Sheet Header */}
        {hideHeader ? (
          isAppMode && canClose && (
            <div
              onTouchStart={handleTouchStart}
              onTouchMove={handleTouchMove}
              onTouchEnd={handleTouchEnd}
              className="shrink-0 flex justify-center pt-2.5 pb-1.5 bg-[#141a29]/95 rounded-t-[24px] touch-none"
            >
              <div className="w-10 h-1.5 rounded-full bg-slate-600/80" aria-hidden="true" />
            </div>
          )
        ) : (
          <div
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            className="shrink-0 border-b border-slate-800/80 bg-[#141a29]/95 px-4 pt-2.5 pb-3.5 rounded-t-[24px] touch-none"
          >
            {isAppMode && canClose && (
              <div className="flex justify-center pb-2.5">
                <div className="w-10 h-1.5 rounded-full bg-slate-600/80" aria-hidden="true" />
              </div>
            )}

            <div className="flex items-center justify-between gap-3 min-w-0">
              <div className="flex items-center gap-2.5 min-w-0">
                {Icon && (
                  <div className="w-9 h-9 rounded-xl bg-indigo-500/15 border border-indigo-500/25 flex items-center justify-center text-indigo-400 shrink-0">
                    <Icon className="w-4 h-4" />
                  </div>
                )}
                <div className="min-w-0">
                  {title && (
                    <h2 className="text-base font-bold text-white truncate">{title}</h2>
                  )}
                  {subtitle && (
                    <p className="text-xs text-slate-400 truncate">{subtitle}</p>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {headerRight}
                {canClose && (
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic(8);
                      onClose?.();
                    }}
                    aria-label="Close"
                    className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
                  >
                    <X className="w-5 h-5" />
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Scrollable Sheet Body */}
        <div
          className={`flex-1 min-h-0 flex flex-col ${
            noBodyPadding
              ? 'overflow-hidden'
              : 'overflow-y-auto overflow-x-hidden overscroll-contain px-4 py-4'
          }`}
          style={
            !noBodyPadding && isAppMode
              ? { paddingBottom: 'calc(20px + env(safe-area-inset-bottom, 0px))' }
              : undefined
          }
        >
          {children}
        </div>
      </div>
    </div>
  );
};
