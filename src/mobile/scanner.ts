import { hapticScanSuccess } from './haptics';
import { isNativeApp } from './platform';

export type ScanMode = 'web-camera' | 'native-mlkit' | 'keyboard-wedge';

/**
 * Extension point for Stage 2 native barcode scanning (`@capacitor-mlkit/barcode-scanning`).
 * Stage 1 uses the WebView camera (`BarcodeDetector` / `@zxing/browser`) + USB/Bluetooth keyboard-wedge
 * inputs inside `ScanBox`, enhanced with native Android haptics on detection.
 */
export function getPreferredScanMode(): ScanMode {
  return 'web-camera';
}

export function supportsNativeHapticScanFeedback(): boolean {
  return isNativeApp();
}

export async function notifyScanDetected(): Promise<void> {
  await hapticScanSuccess();
}
