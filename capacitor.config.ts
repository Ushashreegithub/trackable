import type { CapacitorConfig } from '@capacitor/cli';

const isDev = process.env.CAPACITOR_ENV === 'development';
const devServerUrl = (process.env.CAPACITOR_DEV_SERVER_URL || 'http://10.0.2.2:3000').trim().replace(/\/+$/, '');
const prodServerUrl = (process.env.CAPACITOR_PROD_SERVER_URL || process.env.CAPACITOR_SERVER_URL || '')
  .trim()
  .replace(/\/+$/, '');

function resolveServer(): CapacitorConfig['server'] {
  if (isDev) {
    const parsed = new URL(devServerUrl);
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      throw new Error(`Invalid CAPACITOR_DEV_SERVER_URL protocol: ${parsed.protocol}`);
    }
    return {
      url: devServerUrl,
      cleartext: parsed.protocol === 'http:',
      androidScheme: parsed.protocol === 'http:' ? 'http' : 'https',
      errorPath: 'error.html',
    };
  }

  if (prodServerUrl) {
    const parsed = new URL(prodServerUrl);
    if (parsed.protocol !== 'https:') {
      throw new Error(
        `CAPACITOR_PROD_SERVER_URL must use https:// in production builds (received "${prodServerUrl}").`,
      );
    }
    const host = parsed.hostname.toLowerCase();
    const localHosts = new Set(['localhost', '127.0.0.1', '0.0.0.0', '10.0.2.2', '::1']);
    if (localHosts.has(host)) {
      throw new Error(
        `CAPACITOR_PROD_SERVER_URL cannot point to a local address in production builds (received "${parsed.hostname}").`,
      );
    }
    const placeholderHosts = new Set(['example.com', 'example.org', 'example.net', 'your-domain.com']);
    if (
      placeholderHosts.has(host) ||
      host.endsWith('.example.com') ||
      host.endsWith('.example') ||
      host.includes('your-domain')
    ) {
      throw new Error(
        `CAPACITOR_PROD_SERVER_URL cannot use a placeholder domain in production builds (received "${parsed.hostname}").`,
      );
    }
    return {
      url: prodServerUrl,
      cleartext: false,
      androidScheme: 'https',
      errorPath: 'error.html',
    };
  }

  // No server URL supplied at sync time: load local mobile-web/index.html offline/setup notice cleanly
  // rather than hardcoding an environment-specific URL in version control.
  return {
    androidScheme: 'https',
    cleartext: false,
    errorPath: 'error.html',
  };
}

const config: CapacitorConfig = {
  appId: 'com.diracai.trackable',
  appName: 'Calderys Traceable',
  webDir: 'mobile-web',
  server: resolveServer(),
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: isDev,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1500,
      launchAutoHide: true,
      backgroundColor: '#ffffff',
      androidScaleType: 'CENTER_CROP',
      showSpinner: false,
    },
    StatusBar: {
      style: 'LIGHT',
      backgroundColor: '#f8fafc',
    },
    SystemBars: {
      style: 'LIGHT',
      insetsHandling: 'css',
    },
  },
};

export default config;
