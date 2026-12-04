import { isAndroidApp, isNativeApp } from './platform';

export type DownloadStrategy = 'browser-blob' | 'native-filesystem-share';
export type NativePrintOutcome = 'submitted' | 'cancelled' | 'failed' | 'unavailable' | 'unknown';
export type NativePrintResultEvent = { outcome: NativePrintOutcome; message?: string };

export const NATIVE_PRINT_RESULT_EVENT = 'trackable:native-print-result';

type PrintBridge = { printCurrentPage?: () => void };

function getPrintBridge(): PrintBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { TrackablePrintBridge?: PrintBridge }).TrackablePrintBridge;
}

/**
 * Extension hook for Stage 2 mobile document downloads (PDF attachments, CSV/XLSX reports)
 * and label printing adapters. Android WebView often blocks `blob:` `<a download>` links, so
 * Stage 2 can plug `@capacitor/filesystem` + `@capacitor/share` here without changing pages.
 */
export function getDownloadStrategy(): DownloadStrategy {
  return isNativeApp() ? 'browser-blob' : 'browser-blob';
}

export function isThermalPrintSupportedNatively(): boolean {
  // Stage 1 prints labels via Android PrintManager / PDF share; Stage 2 can wire direct BT thermal drivers.
  return false;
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
