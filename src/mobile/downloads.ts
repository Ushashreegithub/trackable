import { isAndroidApp } from './platform';

export type DownloadStrategy = 'browser-blob' | 'native-filesystem-share';
export type NativePrintOutcome = 'submitted' | 'cancelled' | 'failed' | 'unavailable' | 'unknown';
export type NativePrintResultEvent = { outcome: NativePrintOutcome; message?: string };
export type NativeDownloadStatus = 'opened' | 'saved' | 'cancelled' | 'error';
export type NativeDownloadResultEvent = {
  requestId: string;
  status: NativeDownloadStatus;
  filename?: string;
  errorStatus?: number;
  errorCode?: string;
  errorMessage?: string;
  serverRequestId?: string;
};

export const NATIVE_PRINT_RESULT_EVENT = 'trackable:native-print-result';
export const NATIVE_DOWNLOAD_RESULT_EVENT = 'trackable:native-download-result';

type PrintBridge = { printCurrentPage?: () => void };
type DownloadBridge = { downloadBffPath?: (requestId: string, relativeBffPath: string) => void };

let downloadRequestSeq = 0;

function getPrintBridge(): PrintBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { TrackablePrintBridge?: PrintBridge }).TrackablePrintBridge;
}

function getDownloadBridge(): DownloadBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { TrackableDownloadBridge?: DownloadBridge }).TrackableDownloadBridge;
}

/**
 * Selects the document/export delivery path: desktop and mobile browsers keep
 * `browser-blob`, while the Android app routes `/bff/*` downloads through the
 * native streaming bridge (`TrackableDownloadBridge`) + `FileProvider`.
 */
export function getDownloadStrategy(): DownloadStrategy {
  return hasNativeDownloadBridge() ? 'native-filesystem-share' : 'browser-blob';
}

export function isThermalPrintSupportedNatively(): boolean {
  // Stage 1 prints labels via Android PrintManager / PDF share; Stage 2 can wire direct BT thermal drivers.
  return false;
}

export function hasNativeDownloadBridge(): boolean {
  return isAndroidApp() && typeof getDownloadBridge()?.downloadBffPath === 'function';
}

export function downloadViaNativeBridge(relativeBffPath: string): Promise<NativeDownloadResultEvent> {
  if (!isAndroidApp()) {
    return Promise.reject(new Error('Native Android download bridge is only available in the Android app.'));
  }
  const bridge = getDownloadBridge();
  if (typeof bridge?.downloadBffPath !== 'function') {
    return Promise.reject(new Error('File downloads require an updated Calderys Traceable Android app build.'));
  }
  if (!relativeBffPath.startsWith('/bff/')) {
    return Promise.reject(new Error('Invalid download path.'));
  }
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Downloads are only available in an interactive window.'));
  }

  const requestId = `dl_${Date.now()}_${++downloadRequestSeq}`;

  return new Promise<NativeDownloadResultEvent>((resolve, reject) => {
    const cleanup = () => {
      window.removeEventListener(NATIVE_DOWNLOAD_RESULT_EVENT, onResult);
    };

    const onResult = (ev: Event) => {
      const detail = (ev as CustomEvent<unknown>).detail as Partial<NativeDownloadResultEvent> | null | undefined;
      if (!detail || detail.requestId !== requestId) return;
      cleanup();
      if (detail.status === 'opened' || detail.status === 'saved') {
        resolve(detail as NativeDownloadResultEvent);
        return;
      }
      if (detail.status === 'cancelled') {
        reject(new Error(detail.errorMessage || 'Download cancelled.'));
        return;
      }
      const err = new Error(detail.errorMessage || 'Unable to download file.') as Error & {
        status?: number;
        code?: string;
        serverRequestId?: string | null;
      };
      if (typeof detail.errorStatus === 'number' && detail.errorStatus > 0) {
        err.status = detail.errorStatus;
      }
      if (typeof detail.errorCode === 'string') {
        err.code = detail.errorCode;
      }
      if (typeof detail.serverRequestId === 'string') {
        err.serverRequestId = detail.serverRequestId;
      }
      reject(err);
    };

    window.addEventListener(NATIVE_DOWNLOAD_RESULT_EVENT, onResult);
    try {
      bridge.downloadBffPath!(requestId, relativeBffPath);
    } catch {
      cleanup();
      reject(new Error('Unable to start Android file download.'));
    }
  });
}

export function hasNativePrintBridge(): boolean {
  return isAndroidApp() && typeof getPrintBridge()?.printCurrentPage === 'function';
}

export function triggerNativePrint(): boolean {
  if (!isAndroidApp()) return false;
  const bridge = getPrintBridge();
  if (typeof bridge?.printCurrentPage !== 'function') return false;
  try {
    bridge.printCurrentPage();
    return true;
  } catch {
    return false;
  }
}

export function subscribeNativePrintResult(listener: (event: NativePrintResultEvent) => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const handler = (ev: Event) => {
    const detail = (ev as CustomEvent<unknown>).detail as { outcome?: unknown; message?: unknown } | null | undefined;
    const outcome = detail?.outcome;
    if (
      outcome !== 'submitted' &&
      outcome !== 'cancelled' &&
      outcome !== 'failed' &&
      outcome !== 'unavailable' &&
      outcome !== 'unknown'
    ) {
      return;
    }
    listener({
      outcome,
      message: typeof detail?.message === 'string' ? detail.message : undefined,
    });
  };
  window.addEventListener(NATIVE_PRINT_RESULT_EVENT, handler);
  return () => window.removeEventListener(NATIVE_PRINT_RESULT_EVENT, handler);
}
