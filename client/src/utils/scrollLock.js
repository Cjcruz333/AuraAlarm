/**
 * Shared reference-counted background scroll lock for sheets and modals.
 * Ensures multiple or sequential sheets never overwrite each other's saved styles
 * and always leave a single clean document scroller when all overlays close.
 */
let lockCount = 0;
let savedState = null;

const clearLockStyles = (htmlEl, bodyEl, prev = null) => {
  if (!htmlEl || !bodyEl) return;
  if (prev) {
    htmlEl.style.overflow = prev.htmlOverflow;
    htmlEl.style.overscrollBehavior = prev.htmlOverscroll;
    bodyEl.style.overflow = prev.bodyOverflow;
    bodyEl.style.overscrollBehavior = prev.bodyOverscroll;
    bodyEl.style.position = prev.bodyPosition;
    bodyEl.style.paddingRight = prev.bodyPaddingRight;
  } else {
    htmlEl.style.removeProperty('overflow');
    htmlEl.style.removeProperty('overscroll-behavior');
    bodyEl.style.removeProperty('overflow');
    bodyEl.style.removeProperty('overscroll-behavior');
    bodyEl.style.removeProperty('position');
    bodyEl.style.removeProperty('padding-right');
  }
};

export const acquireScrollLock = () => {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return () => {};
  }

  const htmlEl = document.documentElement;
  const bodyEl = document.body;

  if (lockCount === 0) {
    const scrollY = window.scrollY || htmlEl.scrollTop || bodyEl.scrollTop || 0;
    savedState = {
      scrollY,
      htmlOverflow: htmlEl.style.overflow,
      htmlOverscroll: htmlEl.style.overscrollBehavior,
      bodyOverflow: bodyEl.style.overflow,
      bodyOverscroll: bodyEl.style.overscrollBehavior,
      bodyPosition: bodyEl.style.position,
      bodyPaddingRight: bodyEl.style.paddingRight
    };

    const scrollbarGap = Math.max(0, window.innerWidth - htmlEl.clientWidth);
    if (scrollbarGap > 0) {
      const currentPad = parseFloat(window.getComputedStyle(bodyEl).paddingRight) || 0;
      bodyEl.style.paddingRight = `${currentPad + scrollbarGap}px`;
    }

    htmlEl.style.overflow = 'hidden';
    htmlEl.style.overscrollBehavior = 'none';
    bodyEl.style.overflow = 'hidden';
    bodyEl.style.overscrollBehavior = 'none';
  }

  lockCount += 1;
  let released = false;

  return () => {
    if (released) return;
    released = true;
    lockCount = Math.max(0, lockCount - 1);
    if (lockCount === 0) {
      const prev = savedState;
      savedState = null;
      clearLockStyles(htmlEl, bodyEl, prev);
      if (prev && typeof window.scrollTo === 'function' && window.scrollY !== prev.scrollY) {
        window.scrollTo(0, prev.scrollY);
      }
    }
  };
};

export const forceReleaseScrollLock = ({ restoreScroll = false } = {}) => {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  const prev = savedState;
  lockCount = 0;
  savedState = null;
  clearLockStyles(document.documentElement, document.body, prev);
  if (restoreScroll && prev && typeof window.scrollTo === 'function') {
    window.scrollTo(0, prev.scrollY);
  }
};

export const reconcileScrollLock = () => {
  if (typeof document === 'undefined') return;
  const openDialogs = document.querySelectorAll('[role="dialog"], [data-scroll-lock-overlay="true"]');
  if (openDialogs.length === 0) {
    forceReleaseScrollLock({ restoreScroll: true });
  }
};

export const getScrollLockCount = () => lockCount;
