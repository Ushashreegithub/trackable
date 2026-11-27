import { isNativeApp } from './platform';

const ALLOWED_PREFIXES = ['/scan/', '/packages/', '/receipts/', '/requests/', '/issues/', '/lab/', '/notifications'];

/**
 * Extracts a safe relative in-app route from an incoming HTTPS App Link or custom `trackable://` URI.
 * Rejects protocol-relative redirects and unsupported routes.
 */
export function parseInAppPath(rawUrl: string): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl);
    let candidate = '';
    if (parsed.protocol === 'trackable:') {
      const host = parsed.hostname ? `/${parsed.hostname}` : '';
      const path = parsed.pathname && parsed.pathname !== '/' ? parsed.pathname : '';
      candidate = `${host}${path}${parsed.search}`;
    } else if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      candidate = `${parsed.pathname}${parsed.search}`;
    } else {
      return null;
    }

    if (!candidate.startsWith('/') || candidate.startsWith('//') || candidate.startsWith('/\\')) {
      return null;
    }
    return ALLOWED_PREFIXES.some((prefix) => candidate.startsWith(prefix)) ? candidate : null;
  } catch {
    return null;
  }
}

export function registerDeepLinkHandler(navigate: (path: string) => void): () => void {
  if (!isNativeApp()) return () => undefined;

  let active = true;
  let remove: (() => Promise<void>) | null = null;

  const dispatchUrl = (url: string | undefined) => {
    if (!url) return;
    const path = parseInAppPath(url);
    if (path && typeof window !== 'undefined') {
      const current = window.location.pathname + window.location.search;
      if (path !== current) navigate(path);
    }
  };

  void import('@capacitor/app')
    .then(async ({ App }) => {
      const launch = await App.getLaunchUrl().catch(() => undefined);
      if (active) dispatchUrl(launch?.url);
      const handle = await App.addListener('appUrlOpen', ({ url }) => dispatchUrl(url));
      if (!active) void handle.remove();
      else remove = () => handle.remove();
    })
    .catch(() => undefined);

  return () => {
    active = false;
    void remove?.();
  };
}
