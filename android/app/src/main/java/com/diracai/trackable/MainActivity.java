package com.diracai.trackable;

import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.Environment;
import android.os.ParcelFileDescriptor;
import android.print.PageRange;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintJob;
import android.print.PrintJobInfo;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.provider.Settings;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.content.FileProvider;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONException;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {

    private TrackableWebViewClient trackableWebViewClient;
    private OnBackPressedCallback offlineBackCallback;
    private final AtomicBoolean reconnecting = new AtomicBoolean(false);
    private final AtomicBoolean openingSettings = new AtomicBoolean(false);
    private final AtomicBoolean printLaunchInFlight = new AtomicBoolean(false);
    private final AtomicBoolean downloading = new AtomicBoolean(false);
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
            this.bridge.getWebView().addJavascriptInterface(new TrackableDownloadBridge(this.bridge), "TrackableDownloadBridge");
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

    /**
     * Native-controlled streaming file download bridge for authenticated /bff/* endpoints.
     * Reuses the WebView CookieManager session without exposing tokens to JS or logs, streams
     * bytes directly to disk (no base64 round-trip), saves a Downloads copy on Android 10+,
     * and opens/shares securely via FileProvider.
     */
    private final class TrackableDownloadBridge {

        private final Bridge capBridge;

        TrackableDownloadBridge(Bridge capBridge) {
            this.capBridge = capBridge;
        }

        @JavascriptInterface
        public void downloadBffPath(String requestId, String relativeBffPath) {
            if (!OfflineRecoveryPolicy.isValidDownloadRequestId(requestId)) {
                return;
            }
            if (capBridge == null || capBridge.getWebView() == null) {
                return;
            }
            WebView webView = capBridge.getWebView();
            if (!downloading.compareAndSet(false, true)) {
                webView.post(() ->
                    notifyDownloadError(
                        capBridge,
                        webView,
                        requestId,
                        0,
                        "download_in_progress",
                        "Another download is already in progress. Please wait for it to finish.",
                        null
                    )
                );
                return;
            }
            webView.post(() -> {
                if (!canRunTrustedBridge(capBridge, webView)) {
                    downloading.set(false);
                    return;
                }
                String serverUrl = capBridge.getServerUrl();
                boolean allowDevHttp = capBridge.getConfig().isWebContentsDebuggingEnabled();
                String targetUrl = OfflineRecoveryPolicy.resolveSafeBffUrl(serverUrl, relativeBffPath, allowDevHttp);
                if (targetUrl == null) {
                    downloading.set(false);
                    notifyDownloadError(
                        capBridge,
                        webView,
                        requestId,
                        400,
                        "bad_request",
                        "Invalid download path.",
                        null
                    );
                    return;
                }
                String cookieHeader = CookieManager.getInstance().getCookie(targetUrl);
                Thread worker = new Thread(
                    () -> streamAndOpenDownload(capBridge, webView, requestId, targetUrl, serverUrl, cookieHeader),
                    "TrackableDownloadWorker"
                );
                worker.setDaemon(true);
                worker.start();
            });
        }
    }

    private void streamAndOpenDownload(
        Bridge capBridge,
        WebView webView,
        String requestId,
        String targetUrl,
        String serverUrl,
        String cookieHeader
    ) {
        HttpURLConnection conn = null;
        File tempFile = null;
        try {
            URL url = new URL(targetUrl);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(60000);
            conn.setUseCaches(false);
            conn.setRequestProperty("Accept", "*/*");
            if (cookieHeader != null && !cookieHeader.isEmpty()) {
                conn.setRequestProperty("Cookie", cookieHeader);
            }

            int status = conn.getResponseCode();
            syncCookiesFromResponse(conn, targetUrl, serverUrl);
            String serverRequestId = conn.getHeaderField("X-Request-Id");

            if (status < 200 || status >= 300) {
                String errorCode = "download_failed";
                String errorMessage = "Download failed (" + status + ").";
                InputStream errStream = conn.getErrorStream();
                if (errStream != null) {
                    String body = readBoundedUtf8(errStream, 8192);
                    try {
                        JSONObject json = new JSONObject(body);
                        if (json.has("error") && !json.isNull("error")) {
                            errorCode = json.optString("error", errorCode);
                        }
                        if (json.has("message") && !json.isNull("message")) {
                            String msg = json.optString("message", "").trim();
                            if (!msg.isEmpty()) {
                                errorMessage = msg;
                            }
                        }
                    } catch (JSONException ignored) {
                        // Keep HTTP status fallback message for non-JSON error payloads.
                    }
                }
                final int finalStatus = status;
                final String finalCode = errorCode;
                final String finalMsg = errorMessage;
                webView.post(() ->
                    notifyDownloadError(capBridge, webView, requestId, finalStatus, finalCode, finalMsg, serverRequestId)
                );
                return;
            }

            String disposition = conn.getHeaderField("Content-Disposition");
            String contentType = conn.getContentType();
            String filename = OfflineRecoveryPolicy.parseDownloadFilename(disposition, contentType);
            String mimeType = OfflineRecoveryPolicy.normalizeMimeType(contentType, filename);

            File downloadsDir = new File(getCacheDir(), "downloads");
            if (!downloadsDir.exists() && !downloadsDir.mkdirs()) {
                throw new IOException("Unable to prepare download cache directory.");
            }
            pruneOldCachedDownloads(downloadsDir);

            tempFile = File.createTempFile("dl_", ".tmp", downloadsDir);
            try (InputStream in = conn.getInputStream(); FileOutputStream out = new FileOutputStream(tempFile)) {
                byte[] buffer = new byte[8192];
                int read;
                while ((read = in.read(buffer)) != -1) {
                    if (isFinishing() || isDestroyed()) {
                        tempFile.delete();
                        webView.post(() ->
                            notifyDownloadStatus(capBridge, webView, requestId, "cancelled", filename, "Download cancelled.")
                        );
                        return;
                    }
                    out.write(buffer, 0, read);
                }
                out.flush();
            }

            File finalFile = allocateUniqueFile(downloadsDir, filename);
            if (!tempFile.renameTo(finalFile)) {
                copyFileBytes(tempFile, finalFile);
                tempFile.delete();
            }
            tempFile = null;

            saveCopyToPublicDownloadsIfSupported(finalFile, filename, mimeType);

            final File readyFile = finalFile;
            webView.post(() -> openDownloadedFile(capBridge, webView, requestId, readyFile, filename, mimeType));
        } catch (IOException ex) {
            if (tempFile != null) {
                tempFile.delete();
            }
            webView.post(() ->
                notifyDownloadError(
                    capBridge,
                    webView,
                    requestId,
                    0,
                    "network_error",
                    "Download interrupted — check your connection and try again.",
                    null
                )
            );
        } catch (RuntimeException ex) {
            if (tempFile != null) {
                tempFile.delete();
            }
            webView.post(() ->
                notifyDownloadError(capBridge, webView, requestId, 0, "download_failed", "Unable to download file.", null)
            );
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
            downloading.set(false);
        }
    }

    private void syncCookiesFromResponse(HttpURLConnection conn, String targetUrl, String serverUrl) {
        if (!OfflineRecoveryPolicy.isSameOrigin(targetUrl, serverUrl)) {
            return;
        }
        List<String> setCookies = conn.getHeaderFields().get("Set-Cookie");
        if (setCookies == null || setCookies.isEmpty()) {
            return;
        }
        CookieManager cookieManager = CookieManager.getInstance();
        for (String header : setCookies) {
            if (header != null && !header.trim().isEmpty()) {
                cookieManager.setCookie(targetUrl, header);
            }
        }
        cookieManager.flush();
    }

    private static String readBoundedUtf8(InputStream in, int maxBytes) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[1024];
        int remaining = maxBytes;
        int n;
        while (remaining > 0 && (n = in.read(buf, 0, Math.min(buf.length, remaining))) != -1) {
            out.write(buf, 0, n);
            remaining -= n;
        }
        return new String(out.toByteArray(), StandardCharsets.UTF_8);
    }

    private static void pruneOldCachedDownloads(File downloadsDir) {
        File[] files = downloadsDir.listFiles();
        if (files == null) {
            return;
        }
        long cutoff = System.currentTimeMillis() - 24L * 60L * 60L * 1000L;
        for (File file : files) {
            if (file.isFile() && file.lastModified() < cutoff) {
                file.delete();
            }
        }
    }

    private static File allocateUniqueFile(File dir, String filename) {
        File candidate = new File(dir, filename);
        if (!candidate.exists()) {
            return candidate;
        }
        String stem = filename;
        String ext = "";
        int dot = filename.lastIndexOf('.');
        if (dot > 0) {
            stem = filename.substring(0, dot);
            ext = filename.substring(dot);
        }
        for (int i = 1; i <= 99; i++) {
            File numbered = new File(dir, stem + " (" + i + ")" + ext);
            if (!numbered.exists()) {
                return numbered;
            }
        }
        return new File(dir, System.currentTimeMillis() + "_" + filename);
    }

    private static void copyFileBytes(File src, File dst) throws IOException {
        try (FileInputStream in = new FileInputStream(src); FileOutputStream out = new FileOutputStream(dst)) {
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) != -1) {
                out.write(buf, 0, n);
            }
            out.flush();
        }
    }

    private void saveCopyToPublicDownloadsIfSupported(File cachedFile, String filename, String mimeType) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            return;
        }
        ContentResolver resolver = getContentResolver();
        ContentValues values = new ContentValues();
        values.put(MediaStore.Downloads.DISPLAY_NAME, filename);
        values.put(MediaStore.Downloads.MIME_TYPE, mimeType);
        values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Trackable");
        values.put(MediaStore.Downloads.IS_PENDING, 1);

        Uri itemUri = null;
        try {
            itemUri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (itemUri == null) {
                return;
            }
            try (InputStream in = new FileInputStream(cachedFile); OutputStream out = resolver.openOutputStream(itemUri)) {
                if (out == null) {
                    throw new IOException("MediaStore output stream unavailable");
                }
                byte[] buf = new byte[8192];
                int n;
                while ((n = in.read(buf)) != -1) {
                    out.write(buf, 0, n);
                }
                out.flush();
            }
            ContentValues done = new ContentValues();
            done.put(MediaStore.Downloads.IS_PENDING, 0);
            resolver.update(itemUri, done, null, null);
        } catch (IOException | RuntimeException ex) {
            if (itemUri != null) {
                try {
                    resolver.delete(itemUri, null, null);
                } catch (RuntimeException ignored) {
                    // Best-effort cleanup of incomplete MediaStore row.
                }
            }
        }
    }

    private void openDownloadedFile(
        Bridge capBridge,
        WebView webView,
        String requestId,
        File file,
        String filename,
        String mimeType
    ) {
        if (!canRunTrustedBridge(capBridge, webView)) {
            return;
        }
        try {
            Uri contentUri = FileProvider.getUriForFile(this, getPackageName() + ".fileprovider", file);
            Intent viewIntent = new Intent(Intent.ACTION_VIEW);
            viewIntent.setDataAndType(contentUri, mimeType);
            viewIntent.setClipData(ClipData.newRawUri("", contentUri));
            viewIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

            try {
                // Launch ACTION_VIEW directly so Android 11+ (targetSdk 36) throws ActivityNotFoundException
                // when no viewer app exists, allowing clean fallback to the Share/Save sheet.
                startActivity(viewIntent);
                notifyDownloadStatus(capBridge, webView, requestId, "opened", filename, null);
            } catch (ActivityNotFoundException noViewer) {
                Intent shareIntent = new Intent(Intent.ACTION_SEND);
                shareIntent.setType(mimeType);
                shareIntent.putExtra(Intent.EXTRA_STREAM, contentUri);
                shareIntent.setClipData(ClipData.newRawUri("", contentUri));
                shareIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                Intent chooser = Intent.createChooser(shareIntent, "Share or save " + filename);
                chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                try {
                    startActivity(chooser);
                    notifyDownloadStatus(capBridge, webView, requestId, "opened", filename, null);
                } catch (ActivityNotFoundException noHandler) {
                    notifyDownloadError(
                        capBridge,
                        webView,
                        requestId,
                        0,
                        "no_viewer",
                        "No app on this device can open " + filename + ".",
                        null
                    );
                }
            }
        } catch (IllegalArgumentException | RuntimeException ex) {
            notifyDownloadError(capBridge, webView, requestId, 0, "open_failed", "Saved file could not be opened.", null);
        }
    }

    private void notifyDownloadStatus(
        Bridge capBridge,
        WebView webView,
        String requestId,
        String status,
        String filename,
        String message
    ) {
        if (!canRunTrustedBridge(capBridge, webView)) {
            return;
        }
        try {
            JSONObject detail = new JSONObject();
            detail.put("requestId", requestId);
            detail.put("status", status);
            if (filename != null) {
                detail.put("filename", filename);
            }
            if (message != null && !message.isEmpty()) {
                detail.put("errorMessage", message);
            }
            String js = "window.dispatchEvent(new CustomEvent('trackable:native-download-result', { detail: " + detail.toString() + " }));";
            webView.evaluateJavascript(js, null);
        } catch (JSONException ignored) {
            // Fixed status payload serialization cannot fail in practice.
        }
    }

    private void notifyDownloadError(
        Bridge capBridge,
        WebView webView,
        String requestId,
        int errorStatus,
        String errorCode,
        String errorMessage,
        String serverRequestId
    ) {
        if (!canRunTrustedBridge(capBridge, webView)) {
            return;
        }
        try {
            JSONObject detail = new JSONObject();
            detail.put("requestId", requestId);
            detail.put("status", "error");
            if (errorStatus > 0) {
                detail.put("errorStatus", errorStatus);
            }
            if (errorCode != null) {
                detail.put("errorCode", errorCode);
            }
            if (errorMessage != null) {
                detail.put("errorMessage", errorMessage);
            }
            if (serverRequestId != null) {
                detail.put("serverRequestId", serverRequestId);
            }
            String js = "window.dispatchEvent(new CustomEvent('trackable:native-download-result', { detail: " + detail.toString() + " }));";
            webView.evaluateJavascript(js, null);
        } catch (JSONException ignored) {
            // Fixed error payload serialization cannot fail in practice.
        }
    }
}
