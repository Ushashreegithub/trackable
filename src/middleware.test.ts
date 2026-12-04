// @vitest-environment node
import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { config, middleware } from './middleware';

function matcherApplies(pathname: string): boolean {
  return config.matcher.some((pattern) => new RegExp(`^${pattern}$`).test(pathname));
}

describe('auth middleware', () => {
  it('excludes /privacy-policy and /privacy-policy/ from matcher and middleware redirect', () => {
    expect(matcherApplies('/privacy-policy')).toBe(false);
    expect(matcherApplies('/privacy-policy/')).toBe(false);

    for (const pathname of ['/privacy-policy', '/privacy-policy/']) {
      const res = middleware(new NextRequest(`http://localhost:3000${pathname}`));
      expect(res.status).toBe(200);
      expect(res.headers.get('location')).toBeNull();
    }
  });

  it('still protects non-public paths including similar prefixes', () => {
    for (const pathname of ['/', '/packages', '/receiving', '/privacy-policy-extra', '/privacy-policy/sub']) {
      expect(matcherApplies(pathname)).toBe(true);
      const res = middleware(new NextRequest(`http://localhost:3000${pathname}`));
      expect(res.status).toBe(307);
      expect(res.headers.get('location')).toBe(
        `http://localhost:3000/login?next=${encodeURIComponent(pathname)}`,
      );
    }
  });

  it('preserves existing public/system exclusions and authenticated requests', () => {
    for (const pathname of ['/login', '/auth/login', '/bff/auth/me', '/_next/static/chunk.js', '/favicon.ico', '/icon.svg', '/robots.txt']) {
      expect(matcherApplies(pathname)).toBe(false);
    }

    const authed = new NextRequest('http://localhost:3000/packages', {
      headers: { cookie: 'tk_refresh=valid-session-cookie' },
    });
    const res = middleware(authed);
    expect(res.status).toBe(200);
    expect(res.headers.get('location')).toBeNull();
  });
});
