import { isAndroidApp } from './platform';

export type BackPressResult =
  | 'closed-dropdown'
  | 'closed-dialog'
  | 'closed-drawer'
  | 'navigated-back'
  | 'navigated-fallback'
  | 'exit-app';
export const CLOSE_SELECT_EVENT = 'trackable:close-select';

export function isColdDetailRoute(pathname: string): boolean {
  if (pathname === '/tasks' || pathname === '/notifications' || pathname === '/search') return true;
  return /^\/(scan|packages|receipts|requests|issues|lab\/samples|reports|admin\/master)\/[^/]+/.test(pathname);
}

/**
 * Pure DOM/history handler for Android hardware back presses:
 * 1) Dismiss any open SearchableSelect dropdown before closing modals or navigating away.
 * 2) Dismiss innermost open modal dialog (`[role="dialog"]`) via Escape (matches `Dialog.tsx`).
 * 3) Dismiss open AppShell mobile navigation drawer backdrop if visible.
 * 4) Step back in WebView history when possible.
 * 5) If launched directly onto a detail/deep-link route with empty history, fall back to home.
 * 6) Otherwise delegate to `exitApp()`.
 */
export function handleAndroidBackPress(
  canGoBack: boolean,
  exitApp: () => void,
  onFallbackNavigate?: () => void,
): BackPressResult {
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
  if (typeof window !== 'undefined' && onFallbackNavigate && isColdDetailRoute(window.location.pathname)) {
    onFallbackNavigate();
    return 'navigated-fallback';
  }
  exitApp();
  return 'exit-app';
}

export function registerAndroidBackHandler(onFallbackNavigate?: () => void): () => void {
  if (!isAndroidApp()) return () => undefined;

  let active = true;
  let remove: (() => Promise<void>) | null = null;

  void import('@capacitor/app')
    .then(({ App }) =>
      App.addListener('backButton', ({ canGoBack }) => {
        handleAndroidBackPress(
          canGoBack,
          () => {
            void App.exitApp();
          },
          onFallbackNavigate,
        );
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
