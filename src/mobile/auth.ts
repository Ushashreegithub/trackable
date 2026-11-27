import { isAndroidApp } from './platform';

export type SessionStrategy = 'bff-httponly-cookies' | 'direct-drf-bearer';

/**
 * Stage 1 uses the hosted Next.js server directly (`server.url`), keeping all authentication
 * in same-origin `httpOnly` BFF cookies (`tk_access`, `tk_refresh`) with server-side JWT rotation
 * and `CookieManager.flush()` persistence in Android `MainActivity`.
 * Stage 2 offline-first queueing (if required) can swap in Keystore-backed bearer tokens here.
 */
export function getSessionStrategy(): SessionStrategy {
  return 'bff-httponly-cookies';
}

export function usesSameOriginBffCookies(): boolean {
  return isAndroidApp() || typeof window !== 'undefined';
}
