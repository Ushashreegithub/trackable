package com.diracai.trackable;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class OfflineRecoveryPolicyTest {

    private static final String PROD_URL = "https://trackable.calderys-prod.internal";
    private static final String ERROR_URL = "https://localhost/error.html";

    @Test
    public void productionUrlValidationRejectsHttpLocalhostAndPlaceholders() {
        assertTrue(OfflineRecoveryPolicy.isValidServerUrl(PROD_URL, false));
        assertFalse(OfflineRecoveryPolicy.isValidServerUrl("http://trackable.calderys-prod.internal", false));
        assertFalse(OfflineRecoveryPolicy.isValidServerUrl("https://localhost:3000", false));
        assertFalse(OfflineRecoveryPolicy.isValidServerUrl("https://127.0.0.1:3000", false));
        assertFalse(OfflineRecoveryPolicy.isValidServerUrl("https://10.0.2.2:3000", false));
        assertFalse(OfflineRecoveryPolicy.isValidServerUrl("https://trackable.example.com", false));
        assertTrue(OfflineRecoveryPolicy.isValidServerUrl("http://10.0.2.2:3000", true));
    }

    @Test
    public void resolveTargetUrlNeverLeavesConfiguredOriginOrLoopsErrorPage() {
        assertEquals(
            PROD_URL + "/packages/123",
            OfflineRecoveryPolicy.resolveTargetUrl(PROD_URL + "/packages/123", PROD_URL, PROD_URL, ERROR_URL, false)
        );
        // Untrusted foreign URL or error page itself must fall back strictly to appUrl/serverUrl
        assertEquals(
            PROD_URL,
            OfflineRecoveryPolicy.resolveTargetUrl("https://evil.com/phish", PROD_URL, PROD_URL, ERROR_URL, false)
        );
        assertEquals(
            PROD_URL,
            OfflineRecoveryPolicy.resolveTargetUrl(ERROR_URL, PROD_URL, PROD_URL, ERROR_URL, false)
        );
        // Missing/invalid serverUrl never falls back to localhost
        assertNull(OfflineRecoveryPolicy.resolveTargetUrl(PROD_URL, null, null, ERROR_URL, false));
    }

    @Test
    public void errorPageDetectionMatchesIgnoringQueryOrHash() {
        assertTrue(OfflineRecoveryPolicy.isErrorPageUrl("https://localhost/error.html?x=1#top", ERROR_URL));
        assertFalse(OfflineRecoveryPolicy.isErrorPageUrl(PROD_URL + "/scan", ERROR_URL));
    }

    @Test
    public void httpErrorClassificationSeparatesAppResponsesFromGatewayOutages() {
        assertFalse(OfflineRecoveryPolicy.shouldShowOfflineScreenForHttpStatus(404));
        assertFalse(OfflineRecoveryPolicy.shouldShowOfflineScreenForHttpStatus(403));
        assertFalse(OfflineRecoveryPolicy.shouldShowOfflineScreenForHttpStatus(500));
        assertTrue(OfflineRecoveryPolicy.shouldShowOfflineScreenForHttpStatus(502));
        assertTrue(OfflineRecoveryPolicy.shouldShowOfflineScreenForHttpStatus(503));
        assertTrue(OfflineRecoveryPolicy.shouldShowOfflineScreenForHttpStatus(504));
    }

    @Test
    public void trustedAppPageRejectsUntrustedOriginsAndErrorPages() {
        assertTrue(OfflineRecoveryPolicy.isTrustedAppPage(PROD_URL + "/labels?ids=pkg-1", PROD_URL, ERROR_URL, false));
        assertFalse(OfflineRecoveryPolicy.isTrustedAppPage("https://evil.com/labels?ids=pkg-1", PROD_URL, ERROR_URL, false));
        assertFalse(OfflineRecoveryPolicy.isTrustedAppPage(ERROR_URL, PROD_URL, ERROR_URL, false));
        assertFalse(OfflineRecoveryPolicy.isTrustedAppPage(ERROR_URL + "?retry=1", PROD_URL, ERROR_URL, false));
        assertFalse(OfflineRecoveryPolicy.isTrustedAppPage(null, PROD_URL, ERROR_URL, false));
        assertFalse(OfflineRecoveryPolicy.isTrustedAppPage("http://10.0.2.2:3000/labels", "http://10.0.2.2:3000", ERROR_URL, false));
        assertTrue(OfflineRecoveryPolicy.isTrustedAppPage("http://10.0.2.2:3000/labels", "http://10.0.2.2:3000", ERROR_URL, true));
    }

    @Test
    public void printJobOutcomeClassificationHandlesCancelFailureUnknownAndSubmitted() {
        assertEquals("cancelled", OfflineRecoveryPolicy.classifyPrintJobOutcome(true, false, false));
        assertEquals("cancelled", OfflineRecoveryPolicy.classifyPrintJobOutcome(true, false, true));
        assertEquals("cancelled", OfflineRecoveryPolicy.classifyPrintJobOutcome(true, true, true));
        assertEquals("failed", OfflineRecoveryPolicy.classifyPrintJobOutcome(false, true, false));
        assertEquals("failed", OfflineRecoveryPolicy.classifyPrintJobOutcome(false, true, true));
        // Null/unavailable PrintJobInfo, STATE_CREATED, or unknown states must report unknown, not cancelled or submitted
        assertEquals("unknown", OfflineRecoveryPolicy.classifyPrintJobOutcome(false, false, false));
        assertEquals("submitted", OfflineRecoveryPolicy.classifyPrintJobOutcome(false, false, true));
    }

    @Test
    public void safeBffDownloadResolutionAllowsOnlySameOriginBffPaths() {
        assertEquals(
            PROD_URL + "/bff/receiving/documents/doc-1/download",
            OfflineRecoveryPolicy.resolveSafeBffUrl(PROD_URL, "/bff/receiving/documents/doc-1/download", false)
        );
        assertEquals(
            PROD_URL + "/bff/reports/inward-register?export=xlsx",
            OfflineRecoveryPolicy.resolveSafeBffUrl(PROD_URL, "/bff/reports/inward-register?export=xlsx", false)
        );
        assertNull(OfflineRecoveryPolicy.resolveSafeBffUrl(PROD_URL, "https://evil.com/bff/x", false));
        assertNull(OfflineRecoveryPolicy.resolveSafeBffUrl(PROD_URL, "//evil.com/bff/x", false));
        assertNull(OfflineRecoveryPolicy.resolveSafeBffUrl(PROD_URL, "/api/v1/auth/login", false));
        assertNull(OfflineRecoveryPolicy.resolveSafeBffUrl(PROD_URL, "/bff/../admin", false));
        assertNull(OfflineRecoveryPolicy.resolveSafeBffUrl(PROD_URL, "/bff/x\r\nHost: evil", false));
        assertNull(OfflineRecoveryPolicy.resolveSafeBffUrl("http://10.0.2.2:3000", "/bff/reports/x", false));
        assertEquals(
            "http://10.0.2.2:3000/bff/reports/x",
            OfflineRecoveryPolicy.resolveSafeBffUrl("http://10.0.2.2:3000", "/bff/reports/x", true)
        );
    }

    @Test
    public void downloadRequestIdFilenameAndMimeParsingAreSanitized() {
        assertTrue(OfflineRecoveryPolicy.isValidDownloadRequestId("dl_1700000000_1"));
        assertFalse(OfflineRecoveryPolicy.isValidDownloadRequestId("bad'id;alert(1)"));
        assertFalse(OfflineRecoveryPolicy.isValidDownloadRequestId(""));
        assertFalse(OfflineRecoveryPolicy.isValidDownloadRequestId(null));

        assertEquals(
            "coa_report.pdf",
            OfflineRecoveryPolicy.parseDownloadFilename("attachment; filename=\"../../coa_report.pdf\"", "application/pdf")
        );
        assertEquals(
            "lab test report.pdf",
            OfflineRecoveryPolicy.parseDownloadFilename(
                "attachment; filename*=UTF-8''lab%20test%20report.pdf",
                "application/pdf"
            )
        );
        assertEquals(
            "inward-register.xlsx",
            OfflineRecoveryPolicy.parseDownloadFilename(
                "attachment; filename=inward-register",
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            )
        );
        assertEquals(
            "text/csv",
            OfflineRecoveryPolicy.normalizeMimeType("application/octet-stream", "export.csv")
        );
        assertEquals(
            "application/pdf",
            OfflineRecoveryPolicy.normalizeMimeType("application/pdf; charset=utf-8", "coa.pdf")
        );
    }
}
