import React, { useId, useRef, useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { triggerHaptic } from '../utils/appMode.js';

/**
 * Native-style Material 3 Bottom Sheet when running in app mode or with variant="sheet",
 * or standard centered modal dialog when running on desktop/mobile web as a modal.
 */
export const BottomSheet = ({
  isOpen,
  onClose,
  title,
  subtitle,
  icon: Icon,
  isAppMode = true,
  variant = null,
  canClose = true,
  maxWidthClass = 'max-w-xl',
  headerRight = null,
  hideHeader = false,
  noBodyPadding = false,
  panelClassName = '',
  backdropClassName = '',
  trapHistoryBack = false,
  children
}) => {
  const isMobileWebSheet = variant === 'sheet';
  const isSheet = variant ? variant === 'sheet' : isAppMode;
  const titleId = useId();
  const [dragOffset, setDragOffset] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const startYRef = useRef(null);
  const dragOffsetRef = useRef(0);
  const panelRef = useRef(null);
  const closeBtnRef = useRef(null);
  const bodyRef = useRef(null);
  const onCloseRef = useRef(onClose);
  const pushedHistoryRef = useRef(false);
  const closedByPopRef = useRef(false);

  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) {
      dragOffsetRef.current = 0;
      setDragOffset(0);
      setIsDragging(false);
    }
  }, [isOpen]);

  // Lock background scroll while a bottom sheet is open so the page behind cannot move
  useEffect(() => {
    if (!isOpen || !isMobileWebSheet || typeof document === 'undefined') return undefined;
    const htmlEl = document.documentElement;
    const bodyEl = document.body;
    const prevHtmlOverflow = htmlEl.style.overflow;
    const prevBodyOverflow = bodyEl.style.overflow;
    const prevHtmlOverscroll = htmlEl.style.overscrollBehavior;

    htmlEl.style.overflow = 'hidden';
    bodyEl.style.overflow = 'hidden';
    htmlEl.style.overscrollBehavior = 'none';

    return () => {
      htmlEl.style.overflow = prevHtmlOverflow;
      bodyEl.style.overflow = prevBodyOverflow;
      htmlEl.style.overscrollBehavior = prevHtmlOverscroll;
    };
  }, [isOpen, isMobileWebSheet]);

  // Keyboard accessibility: Escape closes sheet, move focus in on open and restore on close
  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return undefined;
    const prevFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusTarget = closeBtnRef.current || panelRef.current;
    focusTarget?.focus?.({ preventScroll: true });

    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && canClose) {
        e.stopPropagation();
        onCloseRef.current?.();
        return;
      }

      if (isMobileWebSheet && e.key === 'Tab') {
        const focusable = panelRef.current?.querySelectorAll(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        if (!focusable?.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];

        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      prevFocused?.focus?.({ preventScroll: true });
    };
  }, [isOpen, canClose, isMobileWebSheet]);

  // Support Android/browser Back button closing the sheet on mobile web without navigating away
  useEffect(() => {
    if (!isOpen || !canClose || !trapHistoryBack || !isMobileWebSheet || isAppMode || typeof window === 'undefined') {
      return undefined;
    }

    closedByPopRef.current = false;
    window.history.pushState({ auraSheet: true }, '');
    pushedHistoryRef.current = true;

    const handlePopState = () => {
      if (!pushedHistoryRef.current) return;
      pushedHistoryRef.current = false;
      closedByPopRef.current = true;
      onCloseRef.current?.();
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      if (pushedHistoryRef.current && !closedByPopRef.current) {
        pushedHistoryRef.current = false;
        window.history.back();
      }
    };
  }, [isOpen, canClose, trapHistoryBack, isMobileWebSheet, isAppMode]);

  if (!isOpen) return null;

  const handleTouchStart = (e) => {
    if (!canClose || !isSheet) return;
    startYRef.current = e.touches?.[0]?.clientY ?? null;
    dragOffsetRef.current = 0;
    setIsDragging(true);
  };

  const handleTouchMove = (e) => {
    if (!canClose || !isSheet || startYRef.current === null) return;
    const currentY = e.touches?.[0]?.clientY ?? startYRef.current;
    const delta = Math.max(0, currentY - startYRef.current);
    dragOffsetRef.current = delta;
    setDragOffset(delta);
  };

  const handleTouchEnd = () => {
    if (!canClose || !isSheet) return;
    setIsDragging(false);
    const currentOffset = dragOffsetRef.current;
    dragOffsetRef.current = 0;
    if (currentOffset > (isMobileWebSheet ? 75 : 85)) {
      triggerHaptic(10);
      setDragOffset(0);
      onClose?.();
    } else {
      setDragOffset(0);
    }
    startYRef.current = null;
  };

  const handleBodyTouchStart = (e) => {
    if (!canClose || !isMobileWebSheet) return;
    if ((bodyRef.current?.scrollTop ?? 0) <= 0) {
      startYRef.current = e.touches?.[0]?.clientY ?? null;
      dragOffsetRef.current = 0;
    } else {
      startYRef.current = null;
    }
  };

  const handleBodyTouchMove = (e) => {
    if (!canClose || !isMobileWebSheet || startYRef.current === null) return;
    if ((bodyRef.current?.scrollTop ?? 0) > 0) {
      startYRef.current = null;
      dragOffsetRef.current = 0;
      setIsDragging(false);
      setDragOffset(0);
      return;
    }
    const currentY = e.touches?.[0]?.clientY ?? startYRef.current;
    const delta = currentY - startYRef.current;
    if (delta > 12) {
      const nextOffset = delta - 12;
      dragOffsetRef.current = nextOffset;
      setIsDragging(true);
      setDragOffset(nextOffset);
    }
  };

  const handleBackdropClick = (e) => {
    if (!canClose) return;
    if (e.target === e.currentTarget) {
      triggerHaptic(8);
      onClose?.();
    }
  };

  const sheetTree = (
    <div
      onClick={handleBackdropClick}
      className={`fixed inset-0 z-50 flex ${
        isSheet
          ? 'items-end justify-center bg-black/75 backdrop-blur-sm app-sheet-backdrop'
          : 'items-center justify-center p-2 sm:p-4 bg-black/85 backdrop-blur-md overflow-y-auto animate-fadeIn'
      } ${backdropClassName}`}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        tabIndex={-1}
        style={
          isSheet && dragOffset > 0
            ? {
                transform: `translateY(${dragOffset}px)`,
                transition: isDragging ? 'none' : 'transform 180ms ease-out'
              }
            : undefined
        }
        className={`relative w-full overflow-x-hidden flex flex-col bg-[#111623] border border-slate-700/80 shadow-2xl focus:outline-none ${
          isSheet
            ? `max-w-lg ${isMobileWebSheet ? 'max-h-[85dvh]' : 'max-h-[88dvh]'} rounded-t-[24px] rounded-b-none border-b-0 app-sheet-panel`
            : `${maxWidthClass} max-h-[92vh] rounded-3xl`
        } ${panelClassName}`}
      >
        {/* Drag Handle / Sheet Header */}
        {hideHeader ? (
          isSheet && canClose && (
            <div
              onTouchStart={handleTouchStart}
              onTouchMove={handleTouchMove}
              onTouchEnd={handleTouchEnd}
              className="shrink-0 flex justify-center pt-2.5 pb-1.5 bg-[#141a29]/95 rounded-t-[24px] touch-none"
            >
              <div className="w-10 h-1.5 rounded-full bg-slate-500/80" aria-hidden="true" />
            </div>
          )
        ) : (
          <div
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            className="shrink-0 border-b border-slate-800/80 bg-[#141a29]/95 px-4 pt-2.5 pb-3.5 rounded-t-[24px] touch-none"
          >
            {isSheet && canClose && (
              <div className="flex justify-center pb-2.5">
                <div className="w-10 h-1.5 rounded-full bg-slate-500/80" aria-hidden="true" />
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
                    <h2 id={titleId} className="text-base font-bold text-white truncate">{title}</h2>
                  )}
                  {subtitle && (
                    <p className="text-xs text-slate-300 truncate">{subtitle}</p>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {headerRight}
                {canClose && (
                  <button
                    ref={closeBtnRef}
                    type="button"
                    onClick={() => {
                      triggerHaptic(8);
                      onClose?.();
                    }}
                    aria-label="Close"
                    className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-300 hover:text-white hover:bg-slate-800 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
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
          ref={bodyRef}
          onTouchStart={isMobileWebSheet ? handleBodyTouchStart : undefined}
          onTouchMove={isMobileWebSheet ? handleBodyTouchMove : undefined}
          onTouchEnd={isMobileWebSheet ? handleTouchEnd : undefined}
          className={`flex-1 min-h-0 flex flex-col ${
            noBodyPadding
              ? 'overflow-hidden'
              : `overflow-y-auto overflow-x-hidden overscroll-contain ${isMobileWebSheet ? 'touch-pan-y' : ''} px-4 py-4`
          }`}
          style={
            !noBodyPadding && isMobileWebSheet
              ? { paddingBottom: 'calc(20px + env(safe-area-inset-bottom, 0px))' }
              : undefined
          }
        >
          {children}
        </div>
      </div>
    </div>
  );

  return isMobileWebSheet && typeof document !== 'undefined'
    ? createPortal(sheetTree, document.body)
    : sheetTree;
};
