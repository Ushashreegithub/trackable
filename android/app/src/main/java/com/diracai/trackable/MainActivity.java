package com.diracai.trackable;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.provider.Settings;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import java.io.IOException;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.atomic.AtomicBoolean;

public class MainActivity extends BridgeActivity {

    private TrackableWebViewClient trackableWebViewClient;
    private OnBackPressedCallback offlineBackCallback;
    private final AtomicBoolean reconnecting = new AtomicBoolean(false);
    private final AtomicBoolean openingSettings = new AtomicBoolean(false);

    @Override
    protected void load() {
        super.load();
        if (this.bridge != null) {
            this.trackableWebViewClient = new TrackableWebViewClient(this.bridge);
            this.bridge.setWebViewClient(this.trackableWebViewClient);
            this.bridge.getWebView().addJavascriptInterface(new OfflineRecoveryBridge(this.bridge), "TrackableOfflineBridge");
            this.bridge.getWebView().addJavascriptInterface(new AppSettingsBridge(this.bridge), "TrackablePermissionBridge");
        }
        if (this.offlineBackCallback == null) {
            this.offlineBackCallback = new OnBackPressedCallback(true) {
                @Override
                public void handleOnBackPressed() {
                    WebView webView = bridge != null ? bridge.getWebView() : null;
                    String currentUrl = webView != null ? webView.getUrl() : null;
                    String errorUrl = bridge != null ? bridge.getErrorUrl() : null;
                    if (OfflineRecoveryPolicy.isErrorPageUrl(currentUrl, errorUrl)) {
                        finish();
                        return;
                    }
                    setEnabled(false);
                    try {
                        getOnBackPressedDispatcher().onBackPressed();
                    } finally {
                        setEnabled(true);
                    }
                }
            };
            getOnBackPressedDispatcher().addCallback(this, this.offlineBackCallback);
        }
    }

    @Override
    public void onResume() {
        openingSettings.set(false);
        super.onResume();
    }

    @Override
    public void onPause() {
        CookieManager.getInstance().flush();
        super.onPause();
    }

    @Override
    public void onStop() {
        CookieManager.getInstance().flush();
        super.onStop();
    }

    /**
     * Native-controlled reconnect bridge invoked from assets/public/error.html.
     * Accepts zero URL parameters from JavaScript and only loads the verified native Capacitor URL.
     */
    private final class OfflineRecoveryBridge {

        private final Bridge capBridge;

        OfflineRecoveryBridge(Bridge capBridge) {
            this.capBridge = capBridge;
        }

        @JavascriptInterface
        public void reconnect() {
            if (!reconnecting.compareAndSet(false, true)) {
                return;
            }
            WebView webView = capBridge.getWebView();
            webView.post(() -> {
                String currentUrl = webView.getUrl();
                String errorUrl = capBridge.getErrorUrl();
                if (!OfflineRecoveryPolicy.isErrorPageUrl(currentUrl, errorUrl)) {
                    reconnecting.set(false);
                    return;
                }

                String targetUrl = trackableWebViewClient != null
                    ? trackableWebViewClient.resolveRecoveryUrl()
                    : OfflineRecoveryPolicy.resolveTargetUrl(
                        null,
                        capBridge.getAppUrl(),
                        capBridge.getServerUrl(),
                        errorUrl,
                        capBridge.getConfig().isWebContentsDebuggingEnabled()
                    );

                if (targetUrl == null) {
                    reconnecting.set(false);
                    notifyRetryFailed(webView, "No valid server URL is configured in this build.");
                    return;
                }

                Thread probeThread = new Thread(
                    () -> {
                        boolean reachable = probeServer(targetUrl);
                        webView.post(() -> {
                            reconnecting.set(false);
                            if (reachable) {
                                if (trackableWebViewClient != null) {
                                    trackableWebViewClient.clearLastFailedUrl();
                                }
                                webView.loadUrl(targetUrl);
                            } else {
                                notifyRetryFailed(
                                    webView,
                                    "Server is still unreachable. Check Wi-Fi or mobile data and try again."
                                );
                            }
                        });
                    },
                    "TrackableOfflineProbe"
                );
                probeThread.setDaemon(true);
                probeThread.start();
            });
        }
    }

    private static boolean probeServer(String targetUrl) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(targetUrl);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("HEAD");
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(5000);
            conn.setReadTimeout(5000);
            conn.setUseCaches(false);
            int status = conn.getResponseCode();
            return status > 0 && !OfflineRecoveryPolicy.shouldShowOfflineScreenForHttpStatus(status);
        } catch (IOException ex) {
            return false;
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }

    private static void notifyRetryFailed(WebView webView, String reason) {
        String safe = reason.replace("\\", "\\\\").replace("'", "\\'").replace("\n", " ");
        webView.evaluateJavascript(
            "window.__trackableRetryResult && window.__trackableRetryResult(false, '" + safe + "');",
            null
        );
    }

    /**
     * Native-controlled permission recovery bridge.
     * Accepts zero parameters from JavaScript, validates the bridge context and trusted app origin,
     * and opens only Android's App Info settings screen for this application package.
     */
    private final class AppSettingsBridge {

        private final Bridge capBridge;

        AppSettingsBridge(Bridge capBridge) {
            this.capBridge = capBridge;
        }

        @JavascriptInterface
        public void openAppSettings() {
            if (!openingSettings.compareAndSet(false, true)) {
                return;
            }
            if (capBridge == null || capBridge.getWebView() == null) {
                openingSettings.set(false);
                return;
            }
            WebView webView = capBridge.getWebView();
            webView.post(() -> {
                try {
                    if (isFinishing() || isDestroyed()) {
                        return;
                    }
                    String currentUrl = webView.getUrl();
                    String serverUrl = capBridge.getServerUrl();
                    String errorUrl = capBridge.getErrorUrl();
                    boolean allowDevHttp = capBridge.getConfig().isWebContentsDebuggingEnabled();
                    if (
                        !OfflineRecoveryPolicy.isValidServerUrl(serverUrl, allowDevHttp) ||
                        OfflineRecoveryPolicy.isErrorPageUrl(currentUrl, errorUrl) ||
                        !OfflineRecoveryPolicy.isSameOrigin(currentUrl, serverUrl)
                    ) {
                        return;
                    }
                    Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                    intent.setData(Uri.fromParts("package", getPackageName(), null));
                    intent.addCategory(Intent.CATEGORY_DEFAULT);
                    startActivity(intent);
                } catch (ActivityNotFoundException ignored) {
                    // Device has no Settings activity capable of handling App Info.
                } finally {
                    webView.postDelayed(() -> openingSettings.set(false), 750);
                }
            });
        }
    }
}
