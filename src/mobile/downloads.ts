import { isNativeApp } from './platform';

export type DownloadStrategy = 'browser-blob' | 'native-filesystem-share';

/**
 * Extension hook for Stage 2 mobile document downloads (PDF attachments, CSV/XLSX reports)
 * and label printing adapters. Android WebView often blocks `blob:` `<a download>` links, so
 * Stage 2 can plug `@capacitor/filesystem` + `@capacitor/share` here without changing pages.
 */
export function getDownloadStrategy(): DownloadStrategy {
  return isNativeApp() ? 'browser-blob' : 'browser-blob';
}

export function isThermalPrintSupportedNatively(): boolean {
  // Stage 1 prints labels via WebView system print / PDF share; Stage 2 can wire Android PrintManager / BT.
  return false;
}
