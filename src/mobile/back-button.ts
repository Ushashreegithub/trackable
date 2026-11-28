import { isAndroidApp } from './platform';

export type BackPressResult = 'closed-dropdown' | 'closed-dialog' | 'closed-drawer' | 'navigated-back' | 'exit-app';
export const CLOSE_SELECT_EVENT = 'trackable:close-select';

/**
 * Pure DOM/history handler for Android hardware back presses:
 * 1) Dismiss any open SearchableSelect dropdown before closing modals or navigating away.
 * 2) Dismiss innermost open modal dialog (`[role="dialog"]`) via Escape (matches `Dialog.tsx`).
 * 3) Dismiss open AppShell mobile navigation drawer backdrop if visible.
 * 4) Step back in WebView history when possible.
 * 5) Otherwise delegate to `exitApp()`.
 */
export function handleAndroidBackPress(canGoBack: boolean, exitApp: () => void): BackPressResult {
  if (typeof document !== 'undefined') {
    const dismissEvent = new CustomEvent(CLOSE_SELECT_EVENT, { cancelable: true });
    document.dispatchEvent(dismissEvent);
    if (dismissEvent.defaultPrevented) {
      return 'closed-dropdown';
    }
    if (document.querySelector('[role="dialog"]')) {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      return 'closed-dialog';
    }
    const drawerBackdrop = document.querySelector<HTMLElement>('div.fixed.inset-0.z-30');
    if (drawerBackdrop) {
      drawerBackdrop.click();
      return 'closed-drawer';
    }
  }
  if (typeof window !== 'undefined' && canGoBack && window.history.length > 1) {
    window.history.back();
    return 'navigated-back';
  }
  exitApp();
  return 'exit-app';
}

export function registerAndroidBackHandler(): () => void {
  if (!isAndroidApp()) return () => undefined;

  let active = true;
  let remove: (() => Promise<void>) | null = null;

  void import('@capacitor/app')
    .then(({ App }) =>
      App.addListener('backButton', ({ canGoBack }) => {
        handleAndroidBackPress(canGoBack, () => {
          void App.exitApp();
        });
      }),
    )
    .then((handle) => {
      if (!active) void handle.remove();
      else remove = () => handle.remove();
    })
    .catch(() => undefined);

  return () => {
    active = false;
    void remove?.();
  };
}
