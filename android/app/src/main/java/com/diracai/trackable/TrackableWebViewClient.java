package com.diracai.trackable;

import android.net.Uri;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;

/**
 * Tracks the last trusted Trackable URL that failed due to connectivity / upstream outage
 * and keeps normal server HTTP 4xx/500 error pages distinguishable from offline state.
 */
final class TrackableWebViewClient extends BridgeWebViewClient {

    private final Bridge bridge;
    private volatile String lastFailedUrl;

    TrackableWebViewClient(Bridge bridge) {
        super(bridge);
        this.bridge = bridge;
    }

    private boolean isDevMode() {
        return bridge.getConfig().isWebContentsDebuggingEnabled();
    }

    private void rememberFailedUrl(WebResourceRequest request) {
        if (request == null || !request.isForMainFrame()) {
            return;
        }
        Uri uri = request.getUrl();
        if (uri == null) {
            return;
        }
        String candidate = uri.toString();
        String serverUrl = bridge.getServerUrl();
        String errorUrl = bridge.getErrorUrl();
        if (
            !OfflineRecoveryPolicy.isErrorPageUrl(candidate, errorUrl) &&
            OfflineRecoveryPolicy.isValidServerUrl(serverUrl, isDevMode()) &&
            OfflineRecoveryPolicy.isSameOrigin(candidate, serverUrl) &&
            OfflineRecoveryPolicy.isValidServerUrl(candidate, isDevMode())
        ) {
            this.lastFailedUrl = candidate;
        }
    }

    String resolveRecoveryUrl() {
        return OfflineRecoveryPolicy.resolveTargetUrl(
            this.lastFailedUrl,
            bridge.getAppUrl(),
            bridge.getServerUrl(),
            bridge.getErrorUrl(),
            isDevMode()
        );
    }

    void clearLastFailedUrl() {
        this.lastFailedUrl = null;
    }

    @Override
    public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
        rememberFailedUrl(request);
        super.onReceivedError(view, request, error);
    }

    @Override
    public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse errorResponse) {
        if (request != null && request.isForMainFrame()) {
            int statusCode = errorResponse != null ? errorResponse.getStatusCode() : 0;
            if (OfflineRecoveryPolicy.shouldShowOfflineScreenForHttpStatus(statusCode)) {
                rememberFailedUrl(request);
                super.onReceivedHttpError(view, request, errorResponse);
            }
        }
    }
}
