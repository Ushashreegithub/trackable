'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Modal } from './Dialog';
import { Button, Loading, cx } from './ui';
import { inputCls } from './forms';
import { shouldAutoFocusInput } from '@/mobile';
import {
  classifyCameraError,
  notifyScanDetected,
  openNativeAppSettings,
  type CameraErrorInfo,
} from '@/mobile/scanner';

/**
 * Scanner-first input. USB keyboard-wedge scanners type the code and press Enter, so a focused
 * text box covers them; the camera button opens a QR / barcode reader for phones and tablets.
 */
export function ScanBox({ onScan, label = 'Scan or type a code', placeholder = 'Package ID, QR or barcode', busy, autoFocus = true }: {
  onScan: (code: string) => unknown;
  label?: string;
  placeholder?: string;
  busy?: boolean;
  autoFocus?: boolean;
}) {
  const [value, setValue] = useState('');
  const [camera, setCamera] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (autoFocus && shouldAutoFocusInput()) input.current?.focus();
  }, [autoFocus]);

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (busy) return;
    const code = value.trim();
    if (!code) return;
    setValue('');
    onScan(code);
    if (shouldAutoFocusInput()) input.current?.focus();
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 sm:flex-row sm:items-end">
      <div className="flex-1">
        <label htmlFor="scan-input" className="block text-sm font-medium text-slate-700">{label}</label>
        <input
          id="scan-input"
          ref={input}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          inputMode="text"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={placeholder}
          className={cx(inputCls, 'mt-1 py-3 text-base font-mono')}
        />
      </div>
      <div className="grid grid-cols-2 gap-2 sm:flex">
        <Button type="submit" size="lg" loading={busy} className="w-full sm:w-auto">Open</Button>
        <Button variant="secondary" size="lg" onClick={() => setCamera(true)} aria-label="Scan with camera" className="w-full sm:w-auto">📷 Camera</Button>
      </div>
      <CameraScanner
        open={camera}
        onClose={() => setCamera(false)}
        onDetected={(code) => { setCamera(false); onScan(code); }}
      />
    </form>
  );
}

type Detector = { detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]> };

export function CameraScanner({ open, onClose, onDetected }: {
  open: boolean; onClose: () => void; onDetected: (code: string) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<CameraErrorInfo | null>(null);
  const [starting, setStarting] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [paused, setPaused] = useState(false);
  // Parents pass inline callbacks; keep the camera running across their re-renders.
  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;

  useEffect(() => {
    if (!open) {
      setPaused(false);
      setError(null);
      setStarting(false);
      return;
    }
    const syncVisibility = () => setPaused(document.visibilityState === 'hidden');
    const onHide = () => setPaused(true);
    const onShow = () => {
      if (document.visibilityState !== 'hidden') setPaused(false);
    };
    syncVisibility();
    document.addEventListener('visibilitychange', syncVisibility);
    window.addEventListener('pagehide', onHide);
    window.addEventListener('pageshow', onShow);
    return () => {
      document.removeEventListener('visibilitychange', syncVisibility);
      window.removeEventListener('pagehide', onHide);
      window.removeEventListener('pageshow', onShow);
    };
  }, [open]);

  useEffect(() => {
    if (!open || paused) {
      setStarting(false);
      return;
    }
    const vidEl = video.current;
    let stopped = false;
    let stream: MediaStream | null = null;
    let zxingControls: { stop: () => void } | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const releaseResources = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (zxingControls) {
        try {
          zxingControls.stop();
        } catch {
          // Ignore teardown errors when camera stream was already ended.
        }
        zxingControls = null;
      }
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
        stream = null;
      }
      const attached = vidEl?.srcObject as MediaStream | null | undefined;
      if (attached && typeof attached.getTracks === 'function') {
        attached.getTracks().forEach((t) => t.stop());
      }
      if (vidEl) {
        try {
          if (typeof vidEl.pause === 'function') vidEl.pause();
        } catch {
          // jsdom throws Not implemented for HTMLMediaElement.prototype.pause.
        }
        vidEl.srcObject = null;
      }
    };

    setError(null);
    setStarting(true);

    const done = (code: string) => {
      if (stopped) return;
      stopped = true;
      releaseResources();
      void notifyScanDetected();
      onDetectedRef.current(code);
    };

    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        if (stopped) return;
        setStarting(false);
        setError({
          kind: 'unavailable',
          showSettingsAction: false,
          message: 'Camera access needs HTTPS (or localhost) and a device with camera support. Use a USB scanner or enter the code manually.',
        });
        return;
      }
      type NativeDetector = (new (o: { formats: string[] }) => Detector) & { getSupportedFormats?: () => Promise<string[]> };
      const Native = (window as unknown as { BarcodeDetector?: NativeDetector }).BarcodeDetector;
      // Barcodes have thin bars: ask for a sharp, high-resolution picture from the back camera.
      const constraints: MediaStreamConstraints = {
        video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } },
      };
      try {
        const wanted = ['code_128', 'qr_code', 'code_39', 'ean_13'];
        const supported = Native ? await Native.getSupportedFormats?.().catch(() => wanted) ?? wanted : [];
        if (stopped || !video.current) return;
        const formats = wanted.filter((f) => supported.includes(f));
        // Use the browser's own reader only if it can read our Code 128 barcode; otherwise ZXing.
        if (Native && formats.includes('code_128')) {
          const media = await navigator.mediaDevices.getUserMedia(constraints);
          if (stopped || !video.current) {
            media.getTracks().forEach((t) => t.stop());
            return;
          }
          stream = media;
          video.current.srcObject = stream;
          await video.current.play();
          if (stopped || !video.current) {
            releaseResources();
            return;
          }
          setStarting(false);
          const detector = new Native({ formats });
          const tick = async () => {
            if (stopped || !video.current) return;
            try {
              const codes = await detector.detect(video.current);
              if (!stopped && codes[0]?.rawValue) return done(codes[0].rawValue);
            } catch { /* frame not ready */ }
            if (!stopped) timer = setTimeout(tick, 200);
          };
          void tick();
        } else {
          const { BrowserMultiFormatReader } = await import('@zxing/browser');
          const { BarcodeFormat, DecodeHintType } = await import('@zxing/library');
          if (stopped || !video.current) return;
          const hints = new Map<number, unknown>([
            [DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.CODE_128, BarcodeFormat.QR_CODE, BarcodeFormat.CODE_39, BarcodeFormat.EAN_13]],
            [DecodeHintType.TRY_HARDER, true],
          ]);
          const reader = new BrowserMultiFormatReader(hints as never, { delayBetweenScanAttempts: 150 });
          const controls = await reader.decodeFromConstraints(constraints, video.current, (result) => {
            if (result) done(result.getText());
          });
          if (stopped) {
            controls.stop();
            releaseResources();
            return;
          }
          zxingControls = controls;
          setStarting(false);
        }
      } catch (e) {
        if (stopped) return;
        releaseResources();
        setStarting(false);
        setError(classifyCameraError(e));
      }
    })();

    return () => {
      stopped = true;
      releaseResources();
    };
  }, [open, paused, attempt]);

  return (
    <Modal open={open} onClose={onClose} title="Scan with camera">
      {error && (
        <div className="space-y-3">
          <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error.message}</p>
          <div className="flex flex-wrap gap-2">
            {error.showSettingsAction && (
              <Button onClick={() => void openNativeAppSettings()}>Open App Settings</Button>
            )}
            <Button variant={error.showSettingsAction ? 'secondary' : 'primary'} onClick={() => setAttempt((a) => a + 1)}>Retry camera</Button>
            <Button variant="secondary" onClick={onClose}>Enter code manually</Button>
          </div>
        </div>
      )}
      <div className={error ? 'hidden' : 'space-y-2'}>
        {starting && <Loading label="Starting camera…" />}
        <video ref={video} className="aspect-video max-h-[52dvh] w-full rounded-md bg-black object-cover" muted playsInline />
        <p className="text-xs text-slate-500">Point the camera at the QR code or barcode. Hold steady 10–15 cm away with good lighting.</p>
      </div>
      <div className="mt-4 flex justify-end"><Button variant="secondary" onClick={onClose}>Close</Button></div>
    </Modal>
  );
}
