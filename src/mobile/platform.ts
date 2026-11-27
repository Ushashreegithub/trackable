import { Capacitor } from '@capacitor/core';

/** Safe runtime platform helpers; strictly no-op on SSR and desktop browsers. */
export function isNativeApp(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function isAndroidApp(): boolean {
  if (!isNativeApp()) return false;
  try {
    return Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

export function getPlatformName(): 'web' | 'android' | 'ios' {
  if (typeof window === 'undefined') return 'web';
  try {
    const p = Capacitor.getPlatform();
    if (p === 'android' || p === 'ios') return p;
    return 'web';
  } catch {
    return 'web';
  }
}

/**
 * Avoid popping open the virtual keyboard automatically on phones / Capacitor WebViews while
 * keeping keyboard-wedge desktop autofocus and jsdom tests unchanged.
 */
export function shouldAutoFocusInput(): boolean {
  if (typeof window === 'undefined') return false;
  if (isNativeApp()) return false;
  try {
    if (typeof window.matchMedia === 'function') {
      if (window.matchMedia('(pointer: coarse)').matches) return false;
      if (window.matchMedia('(max-width: 1023px)').matches && window.innerWidth < 1024) return false;
    }
  } catch {
    return true;
  }
  return window.innerWidth >= 1024;
}

export function isCompactViewport(): boolean {
  if (typeof window === 'undefined') return false;
  return isNativeApp() || window.innerWidth < 1024;
}
