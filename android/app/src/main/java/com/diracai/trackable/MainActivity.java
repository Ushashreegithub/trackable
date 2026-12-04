package com.diracai.trackable;

import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import android.print.PageRange;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintJob;
import android.print.PrintJobInfo;
import android.print.PrintManager;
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
import org.json.JSONException;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {

    private TrackableWebViewClient trackableWebViewClient;
    private OnBackPressedCallback offlineBackCallback;
    private final AtomicBoolean reconnecting = new AtomicBoolean(false);
    private final AtomicBoolean openingSettings = new AtomicBoolean(false);
    private final AtomicBoolean printLaunchInFlight = new AtomicBoolean(false);
    private PrintJob activePrintJob;
    private boolean printDialogPaused = false;
    private boolean printAdapterFinished = false;

    @Override
    protected void load() {
        super.load();
        if (this.bridge != null) {
            this.trackableWebViewClient = new TrackableWebViewClient(this.bridge);
            this.bridge.setWebViewClient(this.trackableWebViewClient);
            this.bridge.getWebView().addJavascriptInterface(new OfflineRecoveryBridge(this.bridge), "TrackableOfflineBridge");
            this.bridge.getWebView().addJavascriptInterface(new AppSettingsBridge(this.bridge), "TrackablePermissionBridge");
            this.bridge.getWebView().addJavascriptInterface(new TrackablePrintBridge(this.bridge), "TrackablePrintBridge");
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
        if (this.activePrintJob != null && this.printDialogPaused) {
            resolvePendingPrintJob();
        }
    }

    @Override
    public void onPause() {
        if (this.activePrintJob != null) {
            this.printDialogPaused = true;
        }
        CookieManager.getInstance().flush();
        super.onPause();
    }

    @Override
    public void onStop() {
        CookieManager.getInstance().flush();
        super.onStop();
    }

    @Override
    public void onDestroy() {
        clearPendingPrintSession();
        this.printLaunchInFlight.set(false);
        super.onDestroy();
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
                    if (!canRunTrustedBridge(capBridge, webView)) {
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

    /**
     * Native-controlled WebView printing bridge.
     * Accepts zero parameters from JavaScript, validates the active page origin against the
     * trusted Capacitor server URL, and delegates the current DOM to Android PrintManager.
     */
    private final class TrackablePrintBridge {

        private final Bridge capBridge;

        TrackablePrintBridge(Bridge capBridge) {
            this.capBridge = capBridge;
        }

        @JavascriptInterface
        public void printCurrentPage() {
            if (!printLaunchInFlight.compareAndSet(false, true)) {
                return;
            }
            if (capBridge == null || capBridge.getWebView() == null) {
                printLaunchInFlight.set(false);
                return;
            }
            WebView webView = capBridge.getWebView();
            webView.post(() -> {
                try {
                    if (!canRunTrustedBridge(capBridge, webView)) {
                        return;
                    }
                    if (isPrintDialogCurrentlyBlocking()) {
                        return;
                    }
                    clearPendingPrintSession();
                    PrintManager printManager = (PrintManager) getSystemService(Context.PRINT_SERVICE);
                    if (printManager == null) {
                        notifyPrintResult(capBridge, webView, "unavailable", "Android Print service is unavailable on this device.");
                        return;
                    }
                    String jobName = "Trackable Labels";
                    PrintDocumentAdapter delegate = webView.createPrintDocumentAdapter(jobName);
                    PrintDocumentAdapter trackedAdapter = new PrintDocumentAdapter() {
                        @Override
                        public void onStart() {
                            delegate.onStart();
                        }

                        @Override
                        public void onLayout(
                            PrintAttributes oldAttributes,
                            PrintAttributes newAttributes,
                            CancellationSignal cancellationSignal,
                            LayoutResultCallback callback,
                            Bundle extras
                        ) {
                            delegate.onLayout(oldAttributes, newAttributes, cancellationSignal, callback, extras);
                        }

                        @Override
                        public void onWrite(
                            PageRange[] pages,
                            ParcelFileDescriptor destination,
                            CancellationSignal cancellationSignal,
                            WriteResultCallback callback
                        ) {
                            delegate.onWrite(pages, destination, cancellationSignal, callback);
                        }

                        @Override
                        public void onFinish() {
                            try {
                                delegate.onFinish();
                            } finally {
                                onTrackedPrintAdapterFinished(webView);
                            }
                        }
                    };
                    PrintJob job = printManager.print(jobName, trackedAdapter, null);
                    if (job == null) {
                        notifyPrintResult(capBridge, webView, "failed", "Unable to start Android Print Manager.");
                        return;
                    }
                    activePrintJob = job;
                    printDialogPaused = false;
                    printAdapterFinished = false;
                } catch (RuntimeException ex) {
                    clearPendingPrintSession();
                    notifyPrintResult(capBridge, webView, "failed", "Unable to start Android Print Manager.");
                } finally {
                    printLaunchInFlight.set(false);
                }
            });
        }
    }

    private boolean canRunTrustedBridge(Bridge capBridge, WebView webView) {
        if (isFinishing() || isDestroyed() || capBridge == null || webView == null) {
            return false;
        }
        return OfflineRecoveryPolicy.isTrustedAppPage(
            webView.getUrl(),
            capBridge.getServerUrl(),
            capBridge.getErrorUrl(),
            capBridge.getConfig().isWebContentsDebuggingEnabled()
        );
    }

    private void clearPendingPrintSession() {
        this.activePrintJob = null;
        this.printDialogPaused = false;
        this.printAdapterFinished = false;
    }

    private boolean isPrintDialogCurrentlyBlocking() {
        if (this.activePrintJob == null || this.printAdapterFinished) {
            return false;
        }
        if (!isInMultiWindowMode() && hasWindowFocus() && !this.printDialogPaused) {
            // Single-window WebView has focus without ever pausing: no PrintSpooler modal is active.
            return false;
        }
        PrintJobInfo info = this.activePrintJob.getInfo();
        boolean cancelled = this.activePrintJob.isCancelled() || (info != null && info.getState() == PrintJobInfo.STATE_CANCELED);
        boolean failed = this.activePrintJob.isFailed() || (info != null && info.getState() == PrintJobInfo.STATE_FAILED);
        int state = info != null ? info.getState() : -1;
        return !cancelled && !failed && state == PrintJobInfo.STATE_CREATED;
    }

    private void onTrackedPrintAdapterFinished(WebView webView) {
        this.printAdapterFinished = true;
        if (webView == null) {
            return;
        }
        webView.post(() -> {
            if (!this.printDialogPaused && this.activePrintJob != null) {
                resolvePendingPrintJob();
            }
        });
    }

    private void resolvePendingPrintJob() {
        PrintJob job = this.activePrintJob;
        if (job == null) {
            return;
        }
        clearPendingPrintSession();

        WebView webView = this.bridge != null ? this.bridge.getWebView() : null;
        PrintJobInfo info = job.getInfo();
        int state = info != null ? info.getState() : -1;
        boolean cancelled = job.isCancelled() || state == PrintJobInfo.STATE_CANCELED;
        boolean failed = job.isFailed() || state == PrintJobInfo.STATE_FAILED;
        boolean submitted =
            info != null &&
            (state == PrintJobInfo.STATE_QUEUED ||
                state == PrintJobInfo.STATE_STARTED ||
                state == PrintJobInfo.STATE_BLOCKED ||
                state == PrintJobInfo.STATE_COMPLETED);
        String outcome = OfflineRecoveryPolicy.classifyPrintJobOutcome(cancelled, failed, submitted);
        String message = null;
        if ("cancelled".equals(outcome)) {
            message = "Printing was cancelled. No print was recorded.";
        } else if ("failed".equals(outcome)) {
            message = "Android Print Manager failed to spool this print job.";
        } else if ("unknown".equals(outcome)) {
            message =
                "Print status could not be confirmed by Android Print Manager. No print was recorded — use 'Already printed? Record it' if the labels printed.";
        }
        notifyPrintResult(this.bridge, webView, outcome, message);
    }

    private void notifyPrintResult(Bridge capBridge, WebView webView, String outcome, String message) {
        if (!canRunTrustedBridge(capBridge, webView)) {
            return;
        }
        try {
            JSONObject detail = new JSONObject();
            detail.put("outcome", outcome);
            if (message != null && !message.isEmpty()) {
                detail.put("message", message);
            }
            String js = "window.dispatchEvent(new CustomEvent('trackable:native-print-result', { detail: " + detail.toString() + " }));";
            webView.evaluateJavascript(js, null);
        } catch (JSONException ignored) {
            // Fixed string outcome serialization cannot fail in practice.
        }
    }
}
