'use client';

import { useEffect, useRef } from 'react';
import { recordRouteVisit, registerAndroidBackHandler } from './back-button';
import { registerDeepLinkHandler } from './deep-links';
import { isAndroidApp, isNativeApp } from './platform';

/**
 * Single root bridge for Capacitor Android integration.
 * Renders nothing and returns immediately on desktop web browsers.
 */
export function MobileBridge({
  currentRoute,
  onNavigate,
  onBackFallback,
}: {
  currentRoute?: string;
  onNavigate?: (path: string) => void;
  onBackFallback?: () => void;
} = {}) {
  const onNavigateRef = useRef(onNavigate);
  onNavigateRef.current = onNavigate;
  const onBackFallbackRef = useRef(onBackFallback);
  onBackFallbackRef.current = onBackFallback;

  useEffect(() => {
    if (!isNativeApp()) return;

    const fallbackHandler = onBackFallbackRef.current
      ? () => onBackFallbackRef.current?.()
      : undefined;
    const cleanupBack = registerAndroidBackHandler(fallbackHandler);
    recordRouteVisit(currentRoute ?? (typeof window !== 'undefined' ? window.location.pathname : '/'));
    const cleanupLinks = registerDeepLinkHandler((path) => {
      if (onNavigateRef.current) onNavigateRef.current(path);
      else window.location.assign(path);
    });

    if (isAndroidApp()) {
      void import('@capacitor/status-bar')
        .then(async ({ StatusBar, Style }) => {
          await StatusBar.setStyle({ style: Style.Light });
          await StatusBar.setBackgroundColor({ color: '#f8fafc' });
        })
        .catch(() => undefined);
    }

    void import('@capacitor/splash-screen')
      .then(({ SplashScreen }) => SplashScreen.hide())
      .catch(() => undefined);

    return () => {
      cleanupBack();
      cleanupLinks();
    };
    // Native listeners mount once cleanly; route updates and callbacks are tracked via effect/refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!isNativeApp() || !currentRoute) return;
    recordRouteVisit(currentRoute);
  }, [currentRoute]);

  return null;
}
