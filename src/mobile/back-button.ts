import { isAndroidApp } from './platform';

export type BackPressResult =
  | 'closed-dropdown'
  | 'closed-dialog'
  | 'closed-drawer'
  | 'navigated-back'
  | 'navigated-fallback'
  | 'exit-app';
export const CLOSE_SELECT_EVENT = 'trackable:close-select';

const MAX_IN_APP_HISTORY = 50;
const IGNORED_HISTORY_ROUTES = new Set(['/', '/login']);

let historyTrackingActive = false;
let inAppHistory: string[] = [];

function normalizeRoute(route: string): string {
  if (!route) return '/';
  const pathOnly = route.split('?')[0].split('#')[0] || '/';
  if (pathOnly.length > 1 && pathOnly.endsWith('/')) {
    return pathOnly.slice(0, -1);
  }
  return pathOnly;
}

export function resetInAppHistory(): void {
  historyTrackingActive = false;
  inAppHistory = [];
}

export function getInAppHistory(): readonly string[] {
  return inAppHistory;
}

export function recordRouteVisit(rawRoute: string): void {
  historyTrackingActive = true;
  const route = normalizeRoute(rawRoute);
  if (route === '/login') {
    inAppHistory = [];
    return;
  }
  if (IGNORED_HISTORY_ROUTES.has(route)) {
    return;
  }
  if (inAppHistory[inAppHistory.length - 1] === route) {
    return;
  }
  inAppHistory.push(route);
  if (inAppHistory.length > MAX_IN_APP_HISTORY) {
    inAppHistory.shift();
  }
}

export function syncHistoryOnPopState(rawRoute: string): void {
  if (!historyTrackingActive) return;
  const route = normalizeRoute(rawRoute);
  if (IGNORED_HISTORY_ROUTES.has(route)) return;
  if (inAppHistory.length > 1 && inAppHistory[inAppHistory.length - 2] === route) {
    inAppHistory.pop();
  } else if (inAppHistory[inAppHistory.length - 1] !== route) {
    recordRouteVisit(route);
  }
}

export function isColdDetailRoute(pathname: string): boolean {
  if (pathname === '/tasks' || pathname === '/notifications' || pathname === '/search') return true;
  return /^\/(scan|packages|receipts|requests|issues|lab\/samples|reports|admin\/master)\/[^/]+/.test(pathname);
}

/**
 * Pure DOM/history handler for Android hardware back presses:
 * 1) Dismiss any open SearchableSelect dropdown before closing modals or navigating away.
 * 2) Dismiss innermost open modal dialog (`[role="dialog"]`) via Escape (matches `Dialog.tsx`).
 * 3) Dismiss open AppShell mobile navigation drawer backdrop if visible.
 * 4) Step back only when there is meaningful prior in-app history (preventing `/` or `/login` WebView traps).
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

  if (historyTrackingActive) {
    if (inAppHistory.length > 1) {
      inAppHistory.pop();
      if (typeof window !== 'undefined' && canGoBack && window.history.length > 1) {
        window.history.back();
        return 'navigated-back';
      }
      if (onFallbackNavigate) {
        inAppHistory = [];
        onFallbackNavigate();
        return 'navigated-fallback';
      }
    }
    if (typeof window !== 'undefined' && onFallbackNavigate && isColdDetailRoute(window.location.pathname)) {
      inAppHistory = [];
      onFallbackNavigate();
      return 'navigated-fallback';
    }
    exitApp();
    return 'exit-app';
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

  const onPopState = () => {
    if (typeof window !== 'undefined') {
      syncHistoryOnPopState(window.location.pathname);
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('popstate', onPopState);
  }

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
    if (typeof window !== 'undefined') {
      window.removeEventListener('popstate', onPopState);
    }
    resetInAppHistory();
    void remove?.();
  };
}
