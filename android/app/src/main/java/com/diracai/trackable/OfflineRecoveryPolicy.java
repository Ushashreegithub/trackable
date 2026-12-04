package com.diracai.trackable;

import java.net.URI;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/**
 * Pure URL and HTTP-error policy helpers for offline recovery.
 * Enforces that offline reconnect targets only the validated native Capacitor server origin.
 */
final class OfflineRecoveryPolicy {

    private static final Set<String> LOCAL_HOSTS = new HashSet<>(
        Arrays.asList("localhost", "127.0.0.1", "0.0.0.0", "10.0.2.2", "::1", "[::1]")
    );
    private static final Set<String> PLACEHOLDER_HOSTS = new HashSet<>(
        Arrays.asList("example.com", "example.org", "example.net", "your-domain.com")
    );

    private OfflineRecoveryPolicy() {}

    static boolean isValidServerUrl(String rawUrl, boolean allowDevHttp) {
        if (rawUrl == null || rawUrl.trim().isEmpty()) {
            return false;
        }
        try {
            URI uri = URI.create(rawUrl.trim());
            String scheme = uri.getScheme();
            String host = uri.getHost();
            if (scheme == null || host == null || host.isEmpty() || uri.getUserInfo() != null) {
                return false;
            }
            String s = scheme.toLowerCase(Locale.ROOT);
            String h = host.toLowerCase(Locale.ROOT);
            if (!allowDevHttp) {
                if (!"https".equals(s)) {
                    return false;
                }
                if (LOCAL_HOSTS.contains(h) || isPlaceholderHost(h)) {
                    return false;
                }
            } else if (!"https".equals(s) && !"http".equals(s)) {
                return false;
            }
            return true;
        } catch (IllegalArgumentException ex) {
            return false;
        }
    }

    private static boolean isPlaceholderHost(String lowerHost) {
        return (
            PLACEHOLDER_HOSTS.contains(lowerHost) ||
            lowerHost.endsWith(".example.com") ||
            lowerHost.endsWith(".example") ||
            lowerHost.contains("your-domain")
        );
    }

    static boolean isSameOrigin(String candidateUrl, String referenceUrl) {
        if (candidateUrl == null || referenceUrl == null) {
            return false;
        }
        try {
            URI a = URI.create(candidateUrl.trim());
            URI b = URI.create(referenceUrl.trim());
            if (a.getScheme() == null || b.getScheme() == null || a.getHost() == null || b.getHost() == null) {
                return false;
            }
            if (a.getUserInfo() != null || b.getUserInfo() != null) {
                return false;
            }
            String schemeA = a.getScheme().toLowerCase(Locale.ROOT);
            String schemeB = b.getScheme().toLowerCase(Locale.ROOT);
            String hostA = a.getHost().toLowerCase(Locale.ROOT);
            String hostB = b.getHost().toLowerCase(Locale.ROOT);
            return schemeA.equals(schemeB) && hostA.equals(hostB) && effectivePort(a, schemeA) == effectivePort(b, schemeB);
        } catch (IllegalArgumentException ex) {
            return false;
        }
    }

    private static int effectivePort(URI uri, String lowerScheme) {
        int port = uri.getPort();
        if (port > 0) {
            return port;
        }
        return "https".equals(lowerScheme) ? 443 : "http".equals(lowerScheme) ? 80 : -1;
    }

    static String stripQueryAndFragment(String rawUrl) {
        if (rawUrl == null) {
            return "";
        }
        String trimmed = rawUrl.trim();
        int q = trimmed.indexOf('?');
        int h = trimmed.indexOf('#');
        int cut = -1;
        if (q >= 0 && h >= 0) {
            cut = Math.min(q, h);
        } else if (q >= 0) {
            cut = q;
        } else if (h >= 0) {
            cut = h;
        }
        String base = cut >= 0 ? trimmed.substring(0, cut) : trimmed;
        return base.endsWith("/") ? base.substring(0, base.length() - 1) : base;
    }

    static boolean isErrorPageUrl(String currentUrl, String errorUrl) {
        if (currentUrl == null || errorUrl == null || errorUrl.trim().isEmpty()) {
            return false;
        }
        return stripQueryAndFragment(currentUrl).equalsIgnoreCase(stripQueryAndFragment(errorUrl));
    }

    static boolean isTrustedAppPage(String currentUrl, String serverUrl, String errorUrl, boolean allowDevHttp) {
        return (
            isValidServerUrl(serverUrl, allowDevHttp) &&
            !isErrorPageUrl(currentUrl, errorUrl) &&
            isSameOrigin(currentUrl, serverUrl)
        );
    }

    static String classifyPrintJobOutcome(boolean cancelled, boolean failed, boolean submitted) {
        if (cancelled) {
            return "cancelled";
        }
        if (failed) {
            return "failed";
        }
        if (!submitted) {
            return "unknown";
        }
        return "submitted";
    }

    /**
     * Redirect only upstream gateway failures (502/503/504) to the offline screen, allowing
     * Next.js / backend HTTP 404/403/500 responses to render normally.
     */
    static boolean shouldShowOfflineScreenForHttpStatus(int statusCode) {
        return statusCode == 502 || statusCode == 503 || statusCode == 504;
    }

    static String resolveTargetUrl(
        String lastFailedUrl,
        String appUrl,
        String serverUrl,
        String errorUrl,
        boolean allowDevHttp
    ) {
        if (!isValidServerUrl(serverUrl, allowDevHttp)) {
            return null;
        }
        if (
            lastFailedUrl != null &&
            !isErrorPageUrl(lastFailedUrl, errorUrl) &&
            isSameOrigin(lastFailedUrl, serverUrl) &&
            isValidServerUrl(lastFailedUrl, allowDevHttp)
        ) {
            return lastFailedUrl.trim();
        }
        if (appUrl != null && isSameOrigin(appUrl, serverUrl) && isValidServerUrl(appUrl, allowDevHttp)) {
            return appUrl.trim();
        }
        return serverUrl.trim();
    }
}
