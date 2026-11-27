'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { useMe } from '@/lib/hooks';
import type { Package } from '@/lib/types';
import { Alert, Button, Card, LinkButton, Loading, PageHeader } from '@/components/ui';
import { CameraScanner, ScanBox } from '@/components/Scanner';
import { hapticError } from '@/mobile';
import { Icons } from '@/components/icons';

/** Scan-to-open: resolve a QR URL, token or printed package ID to the live server record. */
export default function ScanPage() {
  const router = useRouter();
  const me = useMe();
  const [error, setError] = useState<unknown>(null);
  const [lastCode, setLastCode] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);

  const open = async (code: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setLastCode(code);
    try {
      const pkg = await api<Package>('inventory/packages/resolve', { query: { code } });
      router.push(`/packages/${pkg.id}`);
    } catch (e) {
      void hapticError();
      setError(e);
      setBusy(false);
    }
  };

  if (me.data?.role === 'FACTORY') {
    return (
      <div className="space-y-4">
        <PageHeader title="Scan package" subtitle="Warehouse package scanning is restricted to operations roles." />
        <Alert tone="info" title="Factory access">
          Use Material requests and Issues to raise requests or acknowledge dispatches assigned to your department.
        </Alert>
        <div className="flex flex-wrap gap-2">
          <LinkButton href="/requests" variant="primary" size="lg">Open requests</LinkButton>
          <LinkButton href="/issues" variant="secondary" size="lg">Open issues</LinkButton>
        </div>
      </div>
    );
  }

  const errStatus = error instanceof ApiError ? error.status : null;
  const errMessage = errStatus === 404
    ? `No package matches “${lastCode}”. Check the printed label or scan again.`
    : error instanceof Error
      ? error.message
      : null;

  return (
    <div className="space-y-4">
      <PageHeader title="Scan package" subtitle="Scan a package QR code, barcode, or enter the package ID." />

      <div className="lg:hidden">
        <Button
          size="lg"
          className="w-full bg-gradient-to-r from-brand-600 to-sky-500 text-white shadow-md"
          onClick={() => setCameraOpen(true)}
          disabled={busy}
        >
          <Icons.scan size={22} /> Open camera scanner
        </Button>
      </div>

      <Card>
        <ScanBox onScan={open} busy={busy} label="Or type / scan with USB reader" />
        {busy && <div className="mt-3"><Loading label="Finding package…" /></div>}
        {!!error && !busy && (
          <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900">
            <p className="font-semibold">{errStatus === 404 ? 'Package not found' : 'Could not open package'}</p>
            <p className="mt-1">{errMessage}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="md" onClick={() => setCameraOpen(true)}>Rescan with camera</Button>
              <Button variant="secondary" size="md" onClick={() => setError(null)}>Clear</Button>
            </div>
          </div>
        )}
      </Card>

      <CameraScanner
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onDetected={(code) => {
          setCameraOpen(false);
          void open(code);
        }}
      />
    </div>
  );
}
