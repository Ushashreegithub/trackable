import { hapticScanSuccess } from './haptics';
import { isNativeApp } from './platform';

export type ScanMode = 'web-camera' | 'native-mlkit' | 'keyboard-wedge';
export type CameraErrorKind = 'permission' | 'busy' | 'unavailable' | 'other';
export type CameraErrorInfo = { kind: CameraErrorKind; message: string; showSettingsAction: boolean };

type PermissionBridge = { openAppSettings?: () => void };

function getPermissionBridge(): PermissionBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { TrackablePermissionBridge?: PermissionBridge }).TrackablePermissionBridge;
}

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

export function hasNativeAppSettings(): boolean {
  return typeof getPermissionBridge()?.openAppSettings === 'function';
}

export function openNativeAppSettings(): boolean {
  const bridge = getPermissionBridge();
  if (typeof bridge?.openAppSettings !== 'function') return false;
  try {
    bridge.openAppSettings();
    return true;
  } catch {
    return false;
  }
}

/**
 * Distinguishes camera permission denials from camera hardware/busy errors so
 * Android permission recovery UI only renders when appropriate.
 */
export function classifyCameraError(error: unknown, nativeSettingsAvailable = hasNativeAppSettings()): CameraErrorInfo {
  const err = error as { name?: unknown; message?: unknown } | null | undefined;
  const name = typeof err?.name === 'string' ? err.name : '';
  const msg = typeof err?.message === 'string' ? err.message.trim() : '';
  const lowerMsg = msg.toLowerCase();

  if (
    name === 'NotAllowedError' ||
    name === 'PermissionDeniedError' ||
    name === 'SecurityError' ||
    /\b(permission|not allowed|denied)\b/.test(lowerMsg)
  ) {
    return {
      kind: 'permission',
      showSettingsAction: nativeSettingsAvailable,
      message: nativeSettingsAvailable
        ? 'Camera permission is denied. Enable Camera access for Calderys Traceable in Android App Settings, then return to scan — or enter the code manually.'
        : 'Camera permission is denied. Allow camera access in your browser or device settings, or enter the code manually.',
    };
  }

  if (
    name === 'NotReadableError' ||
    name === 'TrackStartError' ||
    name === 'AbortError' ||
    /\b(in use|busy|could not start video source|hardware error)\b/.test(lowerMsg)
  ) {
    return {
      kind: 'busy',
      showSettingsAction: false,
      message: 'The camera is busy or could not start (it may be in use by another app). Close other camera apps and tap Retry camera, or enter the code manually.',
    };
  }

  if (
    name === 'NotFoundError' ||
    name === 'DevicesNotFoundError' ||
    name === 'OverconstrainedError' ||
    /\b(requested device not found|no camera|device not found)\b/.test(lowerMsg)
  ) {
    return {
      kind: 'unavailable',
      showSettingsAction: false,
      message: 'No compatible camera was found on this device. Enter the code manually or use a USB/Bluetooth scanner.',
    };
  }

  return {
    kind: 'other',
    showSettingsAction: false,
    message: msg
      ? `Could not start the camera: ${msg}. Tap Retry camera or enter the code manually.`
      : 'Could not start the camera. Tap Retry camera or enter the code manually.',
  };
}
