package com.diracai.trackable;

import java.io.UnsupportedEncodingException;
import java.net.URI;
import java.net.URLDecoder;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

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
    private static final Pattern SAFE_REQUEST_ID_PATTERN = Pattern.compile("^[A-Za-z0-9_-]{1,64}$");
    private static final Pattern RFC5987_FILENAME_PATTERN = Pattern.compile(
        "(?i)(?:^|;)\\s*filename\\*\\s*=\\s*(?:UTF-8|utf-8)''([^;\\r\\n]+)"
    );
    private static final Pattern QUOTED_FILENAME_PATTERN = Pattern.compile(
        "(?i)(?:^|;)\\s*filename\\s*=\\s*\"([^\"]+)\""
    );
    private static final Pattern UNQUOTED_FILENAME_PATTERN = Pattern.compile(
        "(?i)(?:^|;)\\s*filename\\s*=\\s*([^;\\s\"\\r\\n]+)"
    );
    private static final Map<String, String> MIME_TO_EXTENSION = createMimeToExtensionMap();
    private static final Map<String, String> EXTENSION_TO_MIME = createExtensionToMimeMap();

    private static Map<String, String> createMimeToExtensionMap() {
        Map<String, String> map = new HashMap<>();
        map.put("application/pdf", ".pdf");
        map.put("text/csv", ".csv");
        map.put("text/comma-separated-values", ".csv");
        map.put("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ".xlsx");
        map.put("application/vnd.ms-excel", ".xls");
        map.put("application/vnd.openxmlformats-officedocument.wordprocessingml.document", ".docx");
        map.put("application/msword", ".doc");
        map.put("image/png", ".png");
        map.put("image/jpeg", ".jpg");
        map.put("image/webp", ".webp");
        map.put("text/plain", ".txt");
        map.put("application/json", ".json");
        return map;
    }

    private static Map<String, String> createExtensionToMimeMap() {
        Map<String, String> map = new HashMap<>();
        map.put(".pdf", "application/pdf");
        map.put(".csv", "text/csv");
        map.put(".xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        map.put(".xls", "application/vnd.ms-excel");
        map.put(".docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
        map.put(".doc", "application/msword");
        map.put(".png", "image/png");
        map.put(".jpg", "image/jpeg");
        map.put(".jpeg", "image/jpeg");
        map.put(".webp", "image/webp");
        map.put(".txt", "text/plain");
        map.put(".json", "application/json");
        return map;
    }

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

    static boolean isValidDownloadRequestId(String requestId) {
        return requestId != null && SAFE_REQUEST_ID_PATTERN.matcher(requestId).matches();
    }

    static String resolveSafeBffUrl(String serverUrl, String relativeBffPath, boolean allowDevHttp) {
        if (!isValidServerUrl(serverUrl, allowDevHttp) || relativeBffPath == null) {
            return null;
        }
        String trimmedPath = relativeBffPath.trim();
        if (!trimmedPath.startsWith("/bff/") || trimmedPath.startsWith("//")) {
            return null;
        }
        for (int i = 0; i < trimmedPath.length(); i++) {
            char ch = trimmedPath.charAt(i);
            if (ch <= 0x20 || ch == '\\' || ch == 0x7f) {
                return null;
            }
        }
        try {
            URI base = URI.create(serverUrl.trim());
            URI resolved = base.resolve(trimmedPath);
            String candidate = resolved.toString();
            String resolvedPath = resolved.getRawPath();
            if (
                resolvedPath == null ||
                !resolvedPath.startsWith("/bff/") ||
                resolvedPath.contains("/../") ||
                resolvedPath.endsWith("/..") ||
                !isSameOrigin(candidate, serverUrl) ||
                !isValidServerUrl(candidate, allowDevHttp)
            ) {
                return null;
            }
            return candidate;
        } catch (IllegalArgumentException ex) {
            return null;
        }
    }

    static String normalizeContentType(String rawContentType) {
        if (rawContentType == null) {
            return "";
        }
        String lower = rawContentType.trim().toLowerCase(Locale.ROOT);
        int semi = lower.indexOf(';');
        return (semi >= 0 ? lower.substring(0, semi) : lower).trim();
    }

    static String parseDownloadFilename(String contentDisposition, String rawContentType) {
        String candidate = null;
        if (contentDisposition != null && !contentDisposition.trim().isEmpty()) {
            Matcher extMatch = RFC5987_FILENAME_PATTERN.matcher(contentDisposition);
            if (extMatch.find()) {
                try {
                    candidate = URLDecoder.decode(extMatch.group(1).trim(), "UTF-8");
                } catch (IllegalArgumentException | UnsupportedEncodingException ignored) {
                    candidate = extMatch.group(1).trim();
                }
            } else {
                Matcher quotedMatch = QUOTED_FILENAME_PATTERN.matcher(contentDisposition);
                if (quotedMatch.find()) {
                    candidate = quotedMatch.group(1);
                } else {
                    Matcher unquotedMatch = UNQUOTED_FILENAME_PATTERN.matcher(contentDisposition);
                    if (unquotedMatch.find()) {
                        candidate = unquotedMatch.group(1);
                    }
                }
            }
        }
        String sanitized = sanitizeFilename(candidate);
        String mime = normalizeContentType(rawContentType);
        if (!hasFileExtension(sanitized)) {
            String ext = MIME_TO_EXTENSION.get(mime);
            if (ext != null) {
                sanitized = sanitized + ext;
            }
        }
        return sanitized;
    }

    static String normalizeMimeType(String rawContentType, String filename) {
        String mime = normalizeContentType(rawContentType);
        if (!mime.isEmpty() && !"application/octet-stream".equals(mime)) {
            return mime;
        }
        if (filename != null) {
            String lowerName = filename.toLowerCase(Locale.ROOT);
            int dot = lowerName.lastIndexOf('.');
            if (dot >= 0) {
                String mapped = EXTENSION_TO_MIME.get(lowerName.substring(dot));
                if (mapped != null) {
                    return mapped;
                }
            }
        }
        return mime.isEmpty() ? "application/octet-stream" : mime;
    }

    private static String sanitizeFilename(String rawName) {
        if (rawName == null) {
            return "download";
        }
        String base = rawName.trim().replace('\\', '/');
        int slash = base.lastIndexOf('/');
        if (slash >= 0) {
            base = base.substring(slash + 1);
        }
        StringBuilder clean = new StringBuilder();
        for (int i = 0; i < base.length(); i++) {
            char ch = base.charAt(i);
            if (ch < 0x20 || ch == 0x7f || ch == '"' || ch == '<' || ch == '>' || ch == '|' || ch == ':' || ch == '*' || ch == '?') {
                clean.append('_');
            } else {
                clean.append(ch);
            }
        }
        String result = clean.toString().trim();
        while (result.startsWith(".")) {
            result = result.substring(1);
        }
        if (result.isEmpty() || "..".equals(result)) {
            return "download";
        }
        if (result.length() > 120) {
            int dot = result.lastIndexOf('.');
            if (dot > 0 && result.length() - dot <= 12) {
                String ext = result.substring(dot);
                result = result.substring(0, 120 - ext.length()) + ext;
            } else {
                result = result.substring(0, 120);
            }
        }
        return result;
    }

    private static boolean hasFileExtension(String filename) {
        int dot = filename.lastIndexOf('.');
        return dot > 0 && dot < filename.length() - 1;
    }
}
