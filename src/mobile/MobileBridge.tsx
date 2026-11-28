'use client';

import { useEffect } from 'react';
import { registerAndroidBackHandler } from './back-button';
import { registerDeepLinkHandler } from './deep-links';
import { isAndroidApp, isNativeApp } from './platform';

/**
 * Single root bridge for Capacitor Android integration.
 * Renders nothing and returns immediately on desktop web browsers.
 */
export function MobileBridge({ onNavigate }: { onNavigate?: (path: string) => void } = {}) {
  useEffect(() => {
    if (!isNativeApp()) return;

    const cleanupBack = registerAndroidBackHandler();
    const cleanupLinks = registerDeepLinkHandler(
      onNavigate ?? ((path) => window.location.assign(path)),
    );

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
  }, [onNavigate]);

  return null;
}
