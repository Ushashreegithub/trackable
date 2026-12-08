import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { Capacitor } from '@capacitor/core';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Providers } from '@/app/providers';
import { LabelSheet } from '@/app/(app)/labels/LabelSheet';
import UnloadingPage from '@/app/(app)/unloading/page';
import { AppShell } from '@/components/AppShell';
import { Attachments } from '@/components/Attachments';
import { Modal } from '@/components/Dialog';
import { CameraScanner, ScanBox } from '@/components/Scanner';
import { SearchableSelect } from '@/components/SearchableSelect';
import { ToastProvider } from '@/components/Toast';
import { IssueForm } from '@/components/issuing/IssueForm';
import { ApiError, api, download, resetAuthRedirectState } from '@/lib/api';
import { mockFetch, page, renderWithProviders } from '@/test/utils';
import type { MaterialRequest, User } from '@/lib/types';
import {
  MobileBackBar,
  MobileBottomBar,
  NATIVE_DOWNLOAD_RESULT_EVENT,
  NATIVE_PRINT_RESULT_EVENT,
  classifyCameraError,
  getDownloadStrategy,
  getInAppHistory,
  handleAndroidBackPress,
  hasNativeDownloadBridge,
  hasNativePrintBridge,
  isAndroidApp,
  isNativeApp,
  parseInAppPath,
  recordRouteVisit,
  resetInAppHistory,
  shouldAutoFocusInput,
  triggerNativePrint,
} from './index';

let mockPathname = '/scan';
let mockSearchParams = new URLSearchParams();
const mockBack = vi.fn();
const mockPush = vi.fn();
const mockReplace = vi.fn();
const mockGetLaunchUrl = vi.fn<() => Promise<{ url?: string } | undefined>>(async () => undefined);
const mockAddAppListener = vi.fn<(event: string, cb: (data: unknown) => void) => Promise<{ remove: () => Promise<void> }>>(
  async () => ({ remove: vi.fn().mockResolvedValue(undefined) }),
);
const mockExitApp = vi.fn(async () => undefined);

vi.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
  useRouter: () => ({ back: mockBack, push: mockPush, replace: mockReplace }),
  useSearchParams: () => mockSearchParams,
}));

vi.mock('@capacitor/app', () => ({
  App: {
    getLaunchUrl: () => mockGetLaunchUrl(),
    addListener: (event: string, cb: (data: unknown) => void) => mockAddAppListener(event, cb),
    exitApp: () => mockExitApp(),
  },
}));

beforeEach(() => {
  mockPathname = '/scan';
  mockSearchParams = new URLSearchParams();
  mockBack.mockReset();
  mockPush.mockReset();
  mockReplace.mockReset();
  mockGetLaunchUrl.mockReset();
  mockGetLaunchUrl.mockResolvedValue(undefined);
  mockAddAppListener.mockReset();
  mockAddAppListener.mockImplementation(async () => ({ remove: vi.fn().mockResolvedValue(undefined) }));
  mockExitApp.mockReset();
  resetAuthRedirectState();
  resetInAppHistory();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  resetInAppHistory();
});

const makeUser = (role: User['role'], role_display: string = role): User => ({
  id: 1,
  username: `user_${role.toLowerCase()}`,
  email: 'u@example.com',
  first_name: 'Test',
  last_name: 'User',
  display_name: 'Test User',
  role,
  role_display,
  department: 'MIX',
  phone: '',
  is_active: true,
  date_joined: '2026-01-01T00:00:00Z',
  last_login: null,
});

describe('Mobile runtime detection', () => {
  it('reports web / non-native defaults in jsdom browser environment', () => {
    expect(isNativeApp()).toBe(false);
    expect(isAndroidApp()).toBe(false);
  });

  it('disables automatic keyboard focus on phone viewports and enables it on desktop', () => {
    const origWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true });
    expect(shouldAutoFocusInput()).toBe(false);
    Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
    expect(shouldAutoFocusInput()).toBe(true);
    Object.defineProperty(window, 'innerWidth', { value: origWidth, configurable: true });
  });
});

describe('Deep-link parser', () => {
  it('accepts safe scan and entity paths from https and trackable:// links', () => {
    expect(parseInAppPath('https://trackable.example.com/scan/tok_123?src=qr')).toBe('/scan/tok_123?src=qr');
    expect(parseInAppPath('trackable://scan/tok_123')).toBe('/scan/tok_123');
    expect(parseInAppPath('https://trackable.example.com/packages/pkg-1')).toBe('/packages/pkg-1');
  });

  it('rejects unsupported schemes and open redirects', () => {
    expect(parseInAppPath('javascript:alert(1)')).toBeNull();
    expect(parseInAppPath('https://evil.example//phish')).toBeNull();
    expect(parseInAppPath('https://trackable.example.com/unknown/route')).toBeNull();
  });
});

describe('Android hardware back handler', () => {
  it('closes an open dialog before navigating back or exiting', () => {
    const dlg = document.createElement('div');
    dlg.setAttribute('role', 'dialog');
    document.body.appendChild(dlg);
    const escSpy = vi.fn();
    document.addEventListener('keydown', escSpy);
    const exitApp = vi.fn();

    const result = handleAndroidBackPress(true, exitApp);
    expect(result).toBe('closed-dialog');
    expect(escSpy).toHaveBeenCalledTimes(1);
    expect(escSpy.mock.calls[0][0].key).toBe('Escape');
    expect(exitApp).not.toHaveBeenCalled();

    document.removeEventListener('keydown', escSpy);
    dlg.remove();
  });

  it('closes an open navigation drawer backdrop when no dialog is open', () => {
    const backdrop = document.createElement('div');
    backdrop.className = 'fixed inset-0 z-30';
    const clickSpy = vi.fn();
    backdrop.addEventListener('click', clickSpy);
    document.body.appendChild(backdrop);

    const result = handleAndroidBackPress(true, vi.fn());
    expect(result).toBe('closed-drawer');
    expect(clickSpy).toHaveBeenCalledTimes(1);
    backdrop.remove();
  });

  it('steps back in history when canGoBack is true, or exits otherwise', () => {
    const backSpy = vi.spyOn(window.history, 'back').mockImplementation(() => undefined);
    const origLength = window.history.length;
    Object.defineProperty(window.history, 'length', { value: 3, configurable: true });
    expect(handleAndroidBackPress(true, vi.fn())).toBe('navigated-back');
    expect(backSpy).toHaveBeenCalledTimes(1);

    const exitApp = vi.fn();
    expect(handleAndroidBackPress(false, exitApp)).toBe('exit-app');
    expect(exitApp).toHaveBeenCalledTimes(1);

    Object.defineProperty(window.history, 'length', { value: origLength, configurable: true });
    backSpy.mockRestore();
  });
});

describe('Mobile navigation components', () => {
  it('renders Scan, Home, Tasks, More and opens role-scoped More modules sheet', async () => {
    const onLogout = vi.fn();
    renderWithProviders(<MobileBottomBar user={makeUser('WAREHOUSE', 'Warehouse')} unreadCount={2} onLogout={onLogout} />);

    expect(screen.getByRole('link', { name: 'Scan' })).toHaveAttribute('href', '/scan');
    expect(screen.getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/stock');
    expect(screen.getByRole('link', { name: 'Tasks' })).toHaveAttribute('href', '/tasks');

    await userEvent.click(screen.getByRole('button', { name: 'More' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Stock' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Users' })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(onLogout).toHaveBeenCalledTimes(1);
  });

  it('shows MobileBackBar only on detail routes and respects canScan', () => {
    mockPathname = '/stock';
    const { rerender } = renderWithProviders(<MobileBackBar landingHref="/stock" />);
    expect(screen.queryByRole('button', { name: /Back/ })).not.toBeInTheDocument();

    mockPathname = '/packages/pkg-uuid';
    rerender(<MobileBackBar landingHref="/stock" />);
    expect(screen.getByRole('button', { name: /Back/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Scan another/ })).toHaveAttribute('href', '/scan');

    rerender(<MobileBackBar landingHref="/requests" canScan={false} />);
    expect(screen.getByRole('button', { name: /Back/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Scan another/ })).not.toBeInTheDocument();
  });
});

describe('Offline recovery screen (mobile-web/error.html)', () => {
  function mountErrorHtml() {
    const html = readFileSync(path.resolve(process.cwd(), 'mobile-web/error.html'), 'utf8');
    const bodyMatch = /<body>([\s\S]*?)<script>([\s\S]*?)<\/script>[\s\S]*?<\/body>/i.exec(html);
    expect(bodyMatch).not.toBeNull();
    document.body.innerHTML = bodyMatch![1];
    vm.runInThisContext(bodyMatch![2]);
    return {
      btn: document.getElementById('retry-btn') as HTMLButtonElement,
      status: document.getElementById('retry-status') as HTMLElement,
    };
  }

  it('calls native TrackableOfflineBridge.reconnect without reloading error.html and locks rapid double-clicks', () => {
    const reconnect = vi.fn();
    const reloadSpy = vi.fn();
    Object.defineProperty(window, 'location', {
      value: { ...window.location, reload: reloadSpy },
      configurable: true,
    });
    (window as unknown as { TrackableOfflineBridge?: { reconnect: () => void } }).TrackableOfflineBridge = { reconnect };

    const { btn, status } = mountErrorHtml();
    expect(btn.disabled).toBe(false);

    btn.click();
    btn.click();

    expect(reconnect).toHaveBeenCalledTimes(1);
    expect(reconnect).toHaveBeenCalledWith();
    expect(reloadSpy).not.toHaveBeenCalled();
    expect(btn.disabled).toBe(true);
    expect(btn.textContent).toBe('Reconnecting…');
    expect(status.textContent).toMatch(/Checking connection/i);

    const retryCb = (window as unknown as { __trackableRetryResult?: (ok: boolean, msg?: string) => void }).__trackableRetryResult;
    retryCb?.(false, 'Server is still unreachable.');
    expect(btn.disabled).toBe(false);
    expect(btn.textContent).toBe('Retry Connection');
    expect(status.textContent).toBe('Server is still unreachable.');

    delete (window as unknown as { TrackableOfflineBridge?: unknown }).TrackableOfflineBridge;
    document.body.innerHTML = '';
  });

  it('shows clear guidance when native reconnect bridge is unavailable without reloading', () => {
    delete (window as unknown as { TrackableOfflineBridge?: unknown }).TrackableOfflineBridge;
    const { btn, status } = mountErrorHtml();
    btn.click();
    expect(btn.disabled).toBe(false);
    expect(status.textContent).toMatch(/Close and reopen Calderys Traceable/i);
    document.body.innerHTML = '';
  });
});

describe('Phase 4.2 Android UI & keyboard compatibility safeguards', () => {
  it('hides MobileBottomBar when soft keyboard shrinks mobile visualViewport and restores on close or orientation change', async () => {
    const origWidth = window.innerWidth;
    const origHeight = window.innerHeight;
    const origVisualViewport = window.visualViewport;

    const vvListeners = new Map<string, Set<EventListener>>();
    const mockVv = {
      width: 390,
      height: 800,
      addEventListener: (type: string, cb: EventListener) => {
        if (!vvListeners.has(type)) vvListeners.set(type, new Set());
        vvListeners.get(type)!.add(cb);
      },
      removeEventListener: (type: string, cb: EventListener) => {
        vvListeners.get(type)?.delete(cb);
      },
    };
    const emitVvResize = () => {
      vvListeners.get('resize')?.forEach((cb) => cb(new Event('resize')));
    };

    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
    Object.defineProperty(window, 'visualViewport', { value: mockVv, configurable: true });

    try {
      renderWithProviders(
        <div>
          <input aria-label="Lot search" type="text" />
          <MobileBottomBar user={makeUser('WAREHOUSE', 'Warehouse')} unreadCount={0} onLogout={vi.fn()} />
        </div>,
      );

      expect(screen.getByRole('navigation', { name: 'Mobile navigation' })).toBeInTheDocument();

      const input = screen.getByLabelText('Lot search');
      input.focus();
      act(() => {
        mockVv.height = 460;
        emitVvResize();
      });

      expect(screen.queryByRole('navigation', { name: 'Mobile navigation' })).not.toBeInTheDocument();

      act(() => {
        input.blur();
        mockVv.height = 800;
        emitVvResize();
      });

      expect(screen.getByRole('navigation', { name: 'Mobile navigation' })).toBeInTheDocument();

      // Rotating portrait -> landscape resets baseline height so nav stays visible
      act(() => {
        Object.defineProperty(window, 'innerWidth', { value: 800, configurable: true });
        mockVv.width = 800;
        mockVv.height = 390;
        emitVvResize();
      });

      expect(screen.getByRole('navigation', { name: 'Mobile navigation' })).toBeInTheDocument();
    } finally {
      Object.defineProperty(window, 'innerWidth', { value: origWidth, configurable: true });
      Object.defineProperty(window, 'innerHeight', { value: origHeight, configurable: true });
      Object.defineProperty(window, 'visualViewport', { value: origVisualViewport, configurable: true });
    }
  });

  it('positions ToastProvider above MobileBottomBar on mobile while preserving lg:bottom-4 desktop layout', () => {
    const { container } = renderWithProviders(
      <ToastProvider>
        <span>Content</span>
      </ToastProvider>,
    );
    const region = container.querySelector('[aria-live="polite"]');
    expect(region).toHaveClass('bottom-20');
    expect(region).toHaveClass('lg:bottom-4');
  });

  it('constrains CameraScanner preview height for landscape phones, Dialog overscroll, and SearchableSelect height', async () => {
    const origMediaDevices = navigator.mediaDevices;
    const origBarcodeDetector = (window as unknown as { BarcodeDetector?: unknown }).BarcodeDetector;

    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: vi.fn(() => new Promise(() => undefined)) },
      configurable: true,
    });
    (window as unknown as { BarcodeDetector?: unknown }).BarcodeDetector = class {
      static getSupportedFormats = async () => ['code_128'];
    };

    let unmountScanner = () => {};
    try {
      await act(async () => {
        unmountScanner = renderWithProviders(<CameraScanner open onDetected={vi.fn()} onClose={vi.fn()} />).unmount;
      });
      const videoEl = document.querySelector('video');
      expect(videoEl).toHaveClass('max-h-[52dvh]');
    } finally {
      unmountScanner();
      Object.defineProperty(navigator, 'mediaDevices', { value: origMediaDevices, configurable: true });
      (window as unknown as { BarcodeDetector?: unknown }).BarcodeDetector = origBarcodeDetector;
    }

    renderWithProviders(
      <Modal open onClose={vi.fn()} title="Test Modal">
        <SearchableSelect label="Material" options={[{ value: '1', label: 'Alumina 90' }]} value="" onChange={vi.fn()} />
      </Modal>,
    );
    expect(screen.getByRole('dialog')).toHaveClass('overscroll-contain');

    await userEvent.click(screen.getByRole('combobox'));
    const listbox = screen.getByRole('listbox');
    expect(listbox).toHaveClass('max-h-48');
    expect(listbox).toHaveClass('sm:max-h-60');
  });
});

describe('Phase 4.3A P1-1 & P1-2: Camera lifecycle, visibility recovery & permission handling', () => {
  function setupCameraMocks(getUserMediaImpl: () => Promise<MediaStream>) {
    const origMediaDevices = navigator.mediaDevices;
    const origBarcodeDetector = (window as unknown as { BarcodeDetector?: unknown }).BarcodeDetector;
    const origVisibility = Object.getOwnPropertyDescriptor(document, 'visibilityState');

    const playSpy = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    const pauseSpy = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    const getUserMedia = vi.fn(getUserMediaImpl);

    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia },
      configurable: true,
    });
    (window as unknown as { BarcodeDetector?: unknown }).BarcodeDetector = class {
      static getSupportedFormats = async () => ['code_128'];
      detect = async () => [];
    };

    const setVisibility = (state: 'visible' | 'hidden') => {
      Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    };

    return {
      getUserMedia,
      setVisibility,
      restore: () => {
        playSpy.mockRestore();
        pauseSpy.mockRestore();
        Object.defineProperty(navigator, 'mediaDevices', { value: origMediaDevices, configurable: true });
        (window as unknown as { BarcodeDetector?: unknown }).BarcodeDetector = origBarcodeDetector;
        if (origVisibility) {
          Object.defineProperty(document, 'visibilityState', origVisibility);
        } else {
          delete (document as unknown as { visibilityState?: unknown }).visibilityState;
        }
        delete (window as unknown as { TrackablePermissionBridge?: unknown }).TrackablePermissionBridge;
      },
    };
  }

  it('stops active tracks and detaches video.srcObject on background, restarts on visible resume without duplicates, and ignores closed modals', async () => {
    const activeTracks = new Set<{ stop: () => void }>();
    const mocks = setupCameraMocks(async () => {
      const track = {
        stop: vi.fn(() => {
          activeTracks.delete(track);
        }),
      };
      activeTracks.add(track);
      return { getTracks: () => [track] } as unknown as MediaStream;
    });

    try {
      let ui: ReturnType<typeof renderWithProviders>;
      await act(async () => {
        ui = renderWithProviders(<CameraScanner open onDetected={vi.fn()} onClose={vi.fn()} />);
      });

      expect(mocks.getUserMedia).toHaveBeenCalledTimes(1);
      expect(activeTracks.size).toBe(1);
      const videoEl = document.querySelector('video')!;
      expect(videoEl.srcObject).not.toBeNull();

      // Background app -> stops stream immediately and clears srcObject
      await act(async () => {
        mocks.setVisibility('hidden');
      });
      expect(activeTracks.size).toBe(0);
      expect(videoEl.srcObject).toBeNull();

      // Resume -> starts exactly one fresh session
      await act(async () => {
        mocks.setVisibility('visible');
      });
      expect(mocks.getUserMedia).toHaveBeenCalledTimes(2);
      expect(activeTracks.size).toBe(1);

      // Repeated background/resume cycles never leak or double-allocate streams
      await act(async () => {
        mocks.setVisibility('hidden');
      });
      expect(activeTracks.size).toBe(0);
      await act(async () => {
        mocks.setVisibility('visible');
      });
      expect(activeTracks.size).toBe(1);
      expect(mocks.getUserMedia).toHaveBeenCalledTimes(3);

      // Close modal -> transitions from hidden to visible do NOT restart camera
      await act(async () => {
        ui!.rerender(<CameraScanner open={false} onDetected={vi.fn()} onClose={vi.fn()} />);
      });
      expect(activeTracks.size).toBe(0);

      await act(async () => {
        mocks.setVisibility('hidden');
      });
      await act(async () => {
        mocks.setVisibility('visible');
      });
      expect(mocks.getUserMedia).toHaveBeenCalledTimes(3);
      ui!.unmount();
    } finally {
      mocks.restore();
    }
  });

  it('ignores late camera rejection errors after the scanner modal is closed', async () => {
    let rejectGUM!: (err: Error) => void;
    const mocks = setupCameraMocks(
      () =>
        new Promise<MediaStream>((_res, rej) => {
          rejectGUM = rej;
        }),
    );

    try {
      let ui: ReturnType<typeof renderWithProviders>;
      await act(async () => {
        ui = renderWithProviders(<CameraScanner open onDetected={vi.fn()} onClose={vi.fn()} />);
      });

      await act(async () => {
        ui!.rerender(<CameraScanner open={false} onDetected={vi.fn()} onClose={vi.fn()} />);
      });

      // Late rejection settles after cleanup -> must not populate stale error when reopened
      await act(async () => {
        rejectGUM(Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' }));
      });

      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      ui!.unmount();
    } finally {
      mocks.restore();
    }
  });

  it('distinguishes permission denials from hardware errors, scopes Settings button cleanly, keeps manual input usable, and recovers on return', async () => {
    const openAppSettings = vi.fn();
    (window as unknown as { TrackablePermissionBridge?: { openAppSettings: () => void } }).TrackablePermissionBridge = {
      openAppSettings,
    };

    let mode: 'deny' | 'busy' | 'unavailable' | 'allow' = 'deny';
    const mocks = setupCameraMocks(async () => {
      if (mode === 'deny') {
        throw Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' });
      }
      if (mode === 'busy') {
        throw Object.assign(new Error('Could not start video source'), { name: 'NotReadableError' });
      }
      if (mode === 'unavailable') {
        throw Object.assign(new Error('Requested device not found'), { name: 'NotFoundError' });
      }
      return { getTracks: () => [{ stop: vi.fn() }] } as unknown as MediaStream;
    });

    const onScan = vi.fn();
    try {
      const ui = renderWithProviders(<ScanBox onScan={onScan} />);

      // Manual input stays usable regardless of camera permissions
      await userEvent.type(screen.getByLabelText('Scan or type a code'), 'PKG-9001{Enter}');
      expect(onScan).toHaveBeenCalledWith('PKG-9001');

      await act(async () => {
        await userEvent.click(screen.getByRole('button', { name: 'Scan with camera' }));
      });

      expect(screen.getByRole('alert')).toHaveTextContent(/Android App Settings/i);
      const settingsBtn = screen.getByRole('button', { name: 'Open App Settings' });
      expect(openAppSettings).not.toHaveBeenCalled();

      await userEvent.click(settingsBtn);
      expect(openAppSettings).toHaveBeenCalledTimes(1);

      // Returning from Android Settings after enabling permission recovers scanning automatically
      mode = 'allow';
      await act(async () => {
        mocks.setVisibility('hidden');
      });
      await act(async () => {
        mocks.setVisibility('visible');
      });
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(document.querySelector('video')?.srcObject).not.toBeNull();

      // Hardware errors show dedicated guidance WITHOUT Open App Settings
      mode = 'busy';
      await act(async () => {
        mocks.setVisibility('hidden');
      });
      await act(async () => {
        mocks.setVisibility('visible');
      });
      expect(screen.getByRole('alert')).toHaveTextContent(/busy or could not start/i);
      expect(screen.queryByRole('button', { name: 'Open App Settings' })).not.toBeInTheDocument();

      expect(classifyCameraError(Object.assign(new Error('Requested device not found'), { name: 'NotFoundError' }), true)).toEqual({
        kind: 'unavailable',
        showSettingsAction: false,
        message: expect.stringMatching(/No compatible camera/i),
      });

      // Web browsers without native bridge never show Open App Settings even for permission denial
      expect(classifyCameraError(Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' }), false)).toEqual({
        kind: 'permission',
        showSettingsAction: false,
        message: expect.stringMatching(/browser or device settings/i),
      });
      ui.unmount();
    } finally {
      mocks.restore();
    }
  });
});

describe('Phase 4.3A P1-3: Android back dismisses SearchableSelect before Modal or navigation', () => {
  it('closes an open SearchableSelect inside a Modal on first Back press and closes the Modal on the second Back press', async () => {
    const onCloseModal = vi.fn();
    const backSpy = vi.spyOn(window.history, 'back').mockImplementation(() => undefined);
    const exitApp = vi.fn();

    renderWithProviders(
      <Modal open onClose={onCloseModal} title="Move package">
        <SearchableSelect
          label="Location"
          options={[
            { value: '1', label: 'Rack A' },
            { value: '2', label: 'Rack B' },
          ]}
          value=""
          onChange={vi.fn()}
        />
      </Modal>,
    );

    await userEvent.click(screen.getByRole('combobox'));
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    act(() => {
      expect(handleAndroidBackPress(true, exitApp)).toBe('closed-dropdown');
    });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(onCloseModal).not.toHaveBeenCalled();
    expect(backSpy).not.toHaveBeenCalled();
    expect(exitApp).not.toHaveBeenCalled();

    act(() => {
      expect(handleAndroidBackPress(true, exitApp)).toBe('closed-dialog');
    });
    expect(onCloseModal).toHaveBeenCalledTimes(1);
    expect(backSpy).not.toHaveBeenCalled();
    backSpy.mockRestore();
  });

  it('closes an open SearchableSelect on a non-modal form without navigating back, and preserves Escape & selection', async () => {
    const backSpy = vi.spyOn(window.history, 'back').mockImplementation(() => undefined);
    const onChange = vi.fn();
    const exitApp = vi.fn();

    renderWithProviders(
      <div>
        <SearchableSelect
          label="Supplier"
          options={[
            { value: 's1', label: 'Calderys Refractories' },
            { value: 's2', label: 'Bauxite Corp' },
          ]}
          value=""
          onChange={onChange}
        />
        <SearchableSelect
          label="Material"
          options={[{ value: 'm1', label: 'Alumina 90' }]}
          value=""
          onChange={vi.fn()}
        />
      </div>,
    );

    const supplierBox = screen.getByRole('combobox', { name: 'Supplier' });
    await userEvent.click(supplierBox);
    expect(screen.getByRole('listbox')).toBeInTheDocument();

    act(() => {
      expect(handleAndroidBackPress(true, exitApp)).toBe('closed-dropdown');
    });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(backSpy).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();

    // Keyboard Escape still works & Enter selection still works
    await userEvent.click(supplierBox);
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();

    await userEvent.click(supplierBox);
    await userEvent.click(screen.getByRole('option', { name: 'Calderys Refractories' }));
    expect(onChange).toHaveBeenCalledWith('s1');

    // With no dropdown or dialog open, Back steps back in history cleanly
    const origLength = window.history.length;
    Object.defineProperty(window.history, 'length', { value: 3, configurable: true });
    expect(handleAndroidBackPress(true, exitApp)).toBe('navigated-back');
    expect(backSpy).toHaveBeenCalledTimes(1);
    Object.defineProperty(window.history, 'length', { value: origLength, configurable: true });
    backSpy.mockRestore();
  });
});

describe('Phase 4.3B: Auth history replacement & redirect lock recovery', () => {
  it('AppShell logout calls /auth/logout and uses location.replace(/login) so Back cannot re-enter auth pages', async () => {
    const replaceSpy = vi.fn();
    const assignSpy = vi.fn();
    const origLocation = window.location;
    Object.defineProperty(window, 'location', {
      value: { ...origLocation, pathname: '/scan', search: '', replace: replaceSpy, assign: assignSpy },
      configurable: true,
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith('/bff/auth/me')) return new Response(JSON.stringify(makeUser('WAREHOUSE', 'Warehouse')), { status: 200 });
      if (url.startsWith('/bff/notifications/unread-count')) return new Response(JSON.stringify({ unread_count: 0 }), { status: 200 });
      if (url === '/auth/logout') return new Response(JSON.stringify({ ok: true }), { status: 200 });
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    try {
      renderWithProviders(<AppShell><div>Shell content</div></AppShell>);
      await screen.findByText('Shell content');
      await userEvent.click(screen.getAllByRole('button', { name: 'Sign out' })[0]);

      await waitFor(() => expect(replaceSpy).toHaveBeenCalledWith('/login'));
      expect(assignSpy).not.toHaveBeenCalled();
      expect(fetchMock).toHaveBeenCalledWith('/auth/logout', { method: 'POST' });
    } finally {
      Object.defineProperty(window, 'location', { value: origLocation, configurable: true });
    }
  });

  it('api 401 uses location.replace once across concurrent calls, resets if interrupted, and avoids looping on /login', async () => {
    vi.useFakeTimers();
    const replaceSpy = vi.fn();
    const assignSpy = vi.fn();
    const origLocation = window.location;
    Object.defineProperty(window, 'location', {
      value: { ...origLocation, pathname: '/packages/pkg-1', search: '?tab=trace', replace: replaceSpy, assign: assignSpy },
      configurable: true,
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ message: 'Expired' }), { status: 401 })),
    );

    try {
      await Promise.allSettled([api('inventory/packages/1'), api('inventory/packages/2')]);
      expect(replaceSpy).toHaveBeenCalledTimes(1);
      expect(replaceSpy).toHaveBeenCalledWith('/login?next=%2Fpackages%2Fpkg-1%3Ftab%3Dtrace');
      expect(assignSpy).not.toHaveBeenCalled();

      // If navigation was interrupted, lock resets cleanly so a later 401 still redirects
      vi.advanceTimersByTime(3100);
      await expect(api('inventory/packages/3')).rejects.toThrow();
      expect(replaceSpy).toHaveBeenCalledTimes(2);

      // Already on /login -> do not redirect into /login?next=/login
      vi.advanceTimersByTime(3100);
      Object.defineProperty(window, 'location', {
        value: { ...origLocation, pathname: '/login', search: '', replace: replaceSpy, assign: assignSpy },
        configurable: true,
      });
      await expect(api('auth/me')).rejects.toThrow();
      expect(replaceSpy).toHaveBeenCalledTimes(2);
    } finally {
      Object.defineProperty(window, 'location', { value: origLocation, configurable: true });
    }
  });
});

describe('Phase 4.3B: Mobile deep links via router & cold-start Back fallback', () => {
  it('wires Next router into MobileBridge for cold & warm deep links and falls back safely when cold history is empty', async () => {
    const origLocation = window.location;
    const assignSpy = vi.fn();
    let mockLocPathname = '/';
    Object.defineProperty(window, 'location', {
      value: {
        ...origLocation,
        get pathname() {
          return mockLocPathname;
        },
        search: '',
        assign: assignSpy,
      },
      configurable: true,
    });

    const listeners: Record<string, ((data: unknown) => void) | undefined> = {};
    const removeSpy = vi.fn().mockResolvedValue(undefined);
    const nativeSpy = vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    const platformSpy = vi.spyOn(Capacitor, 'getPlatform').mockReturnValue('android');
    mockGetLaunchUrl.mockResolvedValue({ url: 'trackable://packages/pkg-cold' });
    mockAddAppListener.mockImplementation(async (eventName: string, cb: (data: unknown) => void) => {
      listeners[eventName] = cb;
      return { remove: removeSpy };
    });

    try {
      const { unmount } = render(<Providers><div>Root child</div></Providers>);

      await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/packages/pkg-cold'));
      expect(assignSpy).not.toHaveBeenCalled();

      // Warm deep link when app is already running
      act(() => {
        listeners.appUrlOpen?.({ url: 'https://trackable.example.com/scan/tok-99?src=qr' });
      });
      expect(mockPush).toHaveBeenCalledWith('/scan/tok-99?src=qr');

      // Disallowed deep link stays blocked
      act(() => {
        listeners.appUrlOpen?.({ url: 'https://evil.example//phish' });
      });
      expect(mockPush).toHaveBeenCalledTimes(2);

      // Cold-start hardware Back on detail route with empty history uses fallback router.replace('/') instead of exiting
      mockLocPathname = '/packages/pkg-cold';
      const origLength = window.history.length;
      Object.defineProperty(window.history, 'length', { value: 1, configurable: true });
      act(() => {
        listeners.backButton?.({ canGoBack: false });
      });
      expect(mockReplace).toHaveBeenCalledWith('/');
      expect(mockExitApp).not.toHaveBeenCalled();
      Object.defineProperty(window.history, 'length', { value: origLength, configurable: true });

      unmount();
      await waitFor(() => expect(removeSpy).toHaveBeenCalled());
    } finally {
      Object.defineProperty(window, 'location', { value: origLocation, configurable: true });
      nativeSpy.mockRestore();
      platformSpy.mockRestore();
    }
  });

  it('distinguishes cold detail routes from landing root in handleAndroidBackPress', () => {
    const origLocation = window.location;
    const exitApp = vi.fn();
    const fallback = vi.fn();

    try {
      Object.defineProperty(window, 'location', { value: { ...origLocation, pathname: '/packages/uuid-1' }, configurable: true });
      expect(handleAndroidBackPress(false, exitApp, fallback)).toBe('navigated-fallback');
      expect(fallback).toHaveBeenCalledTimes(1);
      expect(exitApp).not.toHaveBeenCalled();

      Object.defineProperty(window, 'location', { value: { ...origLocation, pathname: '/stock' }, configurable: true });
      expect(handleAndroidBackPress(false, exitApp, fallback)).toBe('exit-app');
      expect(exitApp).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(window, 'location', { value: origLocation, configurable: true });
    }
  });
});

describe('Phase 4.3B: Unloading & IssueForm scan concurrency and mobile autofocus', () => {
  it('respects shouldAutoFocusInput on UnloadingPage and locks rapid duplicate scans while busy, recovering on error', async () => {
    const origWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true });

    let resolveScan!: (res: Response) => void;
    let scanCalls = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith('/bff/auth/me')) return new Response(JSON.stringify(makeUser('RECEIVING', 'Receiving')), { status: 200 });
        if (url.startsWith('/bff/receiving/goods-receipts')) return new Response(JSON.stringify(page([])), { status: 200 });
        if (url.startsWith('/bff/inventory/packages/resolve')) {
          scanCalls++;
          return new Promise<Response>((res) => {
            resolveScan = res;
          });
        }
        if (url.startsWith('/bff/inventory/packages')) return new Response(JSON.stringify(page([])), { status: 200 });
        return new Response('{}', { status: 404 });
      }),
    );

    try {
      const { unmount } = renderWithProviders(<UnloadingPage />);
      const truckInput = await screen.findByLabelText('Find truck');
      // Mobile viewport does not auto-open virtual keyboard on /unloading entry
      expect(truckInput).not.toHaveFocus();

      const scanInput = screen.getByLabelText('Scan the bag label');
      await userEvent.type(scanInput, 'BAG-001{Enter}');
      await userEvent.type(scanInput, 'BAG-001{Enter}');

      expect(scanCalls).toBe(1);

      // Fail first resolution -> busy resets cleanly so next scan executes
      await act(async () => {
        resolveScan(new Response(JSON.stringify({ message: 'Package not found' }), { status: 404 }));
      });
      expect(await screen.findByText('Package not found')).toBeInTheDocument();

      await userEvent.type(scanInput, 'BAG-002{Enter}');
      expect(scanCalls).toBe(2);
      await act(async () => {
        resolveScan(new Response(JSON.stringify({ message: 'Try again' }), { status: 404 }));
      });
      unmount();

      // Desktop viewport preserves Find truck autofocus
      Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
      const desktop = renderWithProviders(<UnloadingPage />);
      expect(await screen.findByLabelText('Find truck')).toHaveFocus();
      desktop.unmount();
    } finally {
      Object.defineProperty(window, 'innerWidth', { value: origWidth, configurable: true });
    }
  });

  it('prevents concurrent scan resolution requests in IssueForm and unlocks after error', async () => {
    let resolveScan!: (res: Response) => void;
    let scanCalls = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith('/bff/policy')) return new Response(JSON.stringify({ 'issue.whole_packages_only': true }), { status: 200 });
        if (url.startsWith('/bff/inventory/requests/req-1/suggestions')) return new Response('[]', { status: 200 });
        if (url.startsWith('/bff/inventory/packages/resolve')) {
          scanCalls++;
          return new Promise<Response>((res) => {
            resolveScan = res;
          });
        }
        return new Response('{}', { status: 404 });
      }),
    );

    const request = {
      id: 'req-1',
      request_number: 'REQ-001',
      lines: [{ id: 'l1', material: 5, remaining_quantity: '100' }],
    } as unknown as MaterialRequest;

    renderWithProviders(<IssueForm request={request} onIssued={vi.fn()} />);
    const input = screen.getByLabelText('Scan package to pick');

    await userEvent.type(input, 'PKG-1{Enter}');
    await userEvent.type(input, 'PKG-1{Enter}');
    expect(scanCalls).toBe(1);

    await act(async () => {
      resolveScan(new Response(JSON.stringify({ message: 'Unknown code' }), { status: 404 }));
    });
    expect(await screen.findByText('Unknown code')).toBeInTheDocument();

    await userEvent.type(input, 'PKG-2{Enter}');
    expect(scanCalls).toBe(2);
    await act(async () => {
      resolveScan(new Response(JSON.stringify({ message: 'Unknown code 2' }), { status: 404 }));
    });
  });
});

describe('Phase 4.3B: Keyboard lifecycle across device rotation', () => {
  it('preserves keyboard-open state when rotating mid-typing and restores MobileBottomBar when keyboard closes or auto-dismisses', () => {
    const origWidth = window.innerWidth;
    const origHeight = window.innerHeight;
    const origVisualViewport = window.visualViewport;

    const vvListeners = new Map<string, Set<EventListener>>();
    const mockVv = {
      width: 390,
      height: 800,
      addEventListener: (type: string, cb: EventListener) => {
        if (!vvListeners.has(type)) vvListeners.set(type, new Set());
        vvListeners.get(type)!.add(cb);
      },
      removeEventListener: (type: string, cb: EventListener) => {
        vvListeners.get(type)?.delete(cb);
      },
    };
    const emitVvResize = () => {
      vvListeners.get('resize')?.forEach((cb) => cb(new Event('resize')));
    };

    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
    Object.defineProperty(window, 'visualViewport', { value: mockVv, configurable: true });

    try {
      const { unmount } = renderWithProviders(
        <div>
          <input aria-label="Lot search" type="text" />
          <MobileBottomBar user={makeUser('WAREHOUSE', 'Warehouse')} unreadCount={0} onLogout={vi.fn()} />
        </div>,
      );

      const input = screen.getByLabelText('Lot search');
      input.focus();

      // Open keyboard in portrait
      act(() => {
        mockVv.height = 460;
        emitVvResize();
      });
      expect(screen.queryByRole('navigation', { name: 'Mobile navigation' })).not.toBeInTheDocument();

      // Rotate to landscape while keyboard stays open (shrunk 200px height) -> nav remains hidden
      act(() => {
        Object.defineProperty(window, 'innerWidth', { value: 800, configurable: true });
        Object.defineProperty(window, 'innerHeight', { value: 200, configurable: true });
        mockVv.width = 800;
        mockVv.height = 200;
        emitVvResize();
      });
      expect(screen.queryByRole('navigation', { name: 'Mobile navigation' })).not.toBeInTheDocument();

      // Keyboard closes in landscape (390px) even with input still focused -> nav restores
      act(() => {
        Object.defineProperty(window, 'innerHeight', { value: 390, configurable: true });
        mockVv.height = 390;
        emitVvResize();
      });
      expect(screen.getByRole('navigation', { name: 'Mobile navigation' })).toBeInTheDocument();

      // Re-open keyboard in landscape (baseline is now 390px) -> nav hides again
      act(() => {
        mockVv.height = 200;
        emitVvResize();
      });
      expect(screen.queryByRole('navigation', { name: 'Mobile navigation' })).not.toBeInTheDocument();

      // Rotate back to portrait while keyboard auto-closes on rotation -> nav restores
      act(() => {
        Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true });
        Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
        mockVv.width = 390;
        mockVv.height = 800;
        emitVvResize();
      });
      expect(screen.getByRole('navigation', { name: 'Mobile navigation' })).toBeInTheDocument();

      unmount();
    } finally {
      Object.defineProperty(window, 'innerWidth', { value: origWidth, configurable: true });
      Object.defineProperty(window, 'innerHeight', { value: origHeight, configurable: true });
      Object.defineProperty(window, 'visualViewport', { value: origVisualViewport, configurable: true });
    }
  });
});

describe('Phase 4.3B bugfix: Root Dashboard Back exits when no meaningful in-app history exists', () => {
  it('exits app on Dashboard even when WebView canGoBack and history.length > 1 from / or /login redirects', () => {
    const backSpy = vi.spyOn(window.history, 'back').mockImplementation(() => undefined);
    const exitApp = vi.fn();
    const origLength = window.history.length;
    const origLocation = window.location;

    Object.defineProperty(window.history, 'length', { value: 3, configurable: true });
    Object.defineProperty(window, 'location', {
      value: { ...origLocation, pathname: '/management' },
      configurable: true,
    });

    try {
      // Simulates cold launch: /login -> / -> Dashboard (/management) leaving WebView history.length=3 & canGoBack=true
      recordRouteVisit('/login');
      recordRouteVisit('/');
      recordRouteVisit('/management');
      expect(getInAppHistory()).toEqual(['/management']);

      expect(handleAndroidBackPress(true, exitApp)).toBe('exit-app');
      expect(exitApp).toHaveBeenCalledTimes(1);
      expect(backSpy).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(window.history, 'length', { value: origLength, configurable: true });
      Object.defineProperty(window, 'location', { value: origLocation, configurable: true });
      backSpy.mockRestore();
    }
  });

  it('supports in-app navigation Back back to Dashboard and exits on the final Dashboard Back press', async () => {
    const backSpy = vi.spyOn(window.history, 'back').mockImplementation(() => undefined);
    const origLength = window.history.length;
    const origLocation = window.location;
    let currentPath = '/';

    Object.defineProperty(window.history, 'length', { value: 4, configurable: true });
    Object.defineProperty(window, 'location', {
      value: {
        ...origLocation,
        get pathname() {
          return currentPath;
        },
      },
      configurable: true,
    });

    const listeners: Record<string, ((data: unknown) => void) | undefined> = {};
    const nativeSpy = vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    const platformSpy = vi.spyOn(Capacitor, 'getPlatform').mockReturnValue('android');
    mockAddAppListener.mockImplementation(async (eventName: string, cb: (data: unknown) => void) => {
      listeners[eventName] = cb;
      return { remove: vi.fn().mockResolvedValue(undefined) };
    });

    try {
      mockPathname = '/';
      const { rerender, unmount } = render(<Providers><div>App</div></Providers>);
      await waitFor(() => expect(mockAddAppListener).toHaveBeenCalledWith('backButton', expect.any(Function)));

      // Redirect from / -> Dashboard (/stock)
      currentPath = '/stock';
      mockPathname = '/stock';
      rerender(<Providers><div>App</div></Providers>);

      // Navigate in-app: /stock -> /packages/pkg-1 -> /tasks
      currentPath = '/packages/pkg-1';
      mockPathname = '/packages/pkg-1';
      rerender(<Providers><div>App</div></Providers>);
      currentPath = '/tasks';
      mockPathname = '/tasks';
      rerender(<Providers><div>App</div></Providers>);
      expect(getInAppHistory()).toEqual(['/stock', '/packages/pkg-1', '/tasks']);

      // Back #1: /tasks -> /packages/pkg-1
      act(() => {
        listeners.backButton?.({ canGoBack: true });
      });
      expect(backSpy).toHaveBeenCalledTimes(1);
      expect(mockExitApp).not.toHaveBeenCalled();

      // Back #2: /packages/pkg-1 -> /stock (Dashboard)
      act(() => {
        listeners.backButton?.({ canGoBack: true });
      });
      expect(backSpy).toHaveBeenCalledTimes(2);
      expect(mockExitApp).not.toHaveBeenCalled();

      // Back #3 on Dashboard (/stock): even with canGoBack=true (due to initial '/'), exits cleanly via App.exitApp()
      currentPath = '/stock';
      mockPathname = '/stock';
      rerender(<Providers><div>App</div></Providers>);
      act(() => {
        listeners.backButton?.({ canGoBack: true });
      });
      expect(backSpy).toHaveBeenCalledTimes(2);
      expect(mockExitApp).toHaveBeenCalledTimes(1);

      unmount();
    } finally {
      Object.defineProperty(window.history, 'length', { value: origLength, configurable: true });
      Object.defineProperty(window, 'location', { value: origLocation, configurable: true });
      nativeSpy.mockRestore();
      platformSpy.mockRestore();
      backSpy.mockRestore();
    }
  });
});

describe('Phase 4.4 Stage 1: Native Android printing', () => {
  const pkgLabel = {
    package_id: 'BAG-2026-0001',
    package_type: '25 KG BAG',
    material_code: 'CAL-AL2O3',
    material_name: 'Calcined Alumina',
    batch_number: 'LOT-42',
    quantity: '0.025',
    unit: 't',
    grade: 'A',
    expiry_date: '2027-06-01',
    retest_date: null,
    barcode_value: 'BAG-2026-0001',
  };

  const pkgDetail = {
    id: 'pkg-1',
    package_id: 'BAG-2026-0001',
    receipt: 'rec-1',
    label_print_count: 0,
    allowed_actions: ['print_label', 'print_release_tag'],
    blocking_reasons: [],
    status_display: 'Created',
  };

  afterEach(() => {
    delete (window as unknown as { TrackablePrintBridge?: unknown }).TrackablePrintBridge;
  });

  it('detects and invokes TrackablePrintBridge only in Android native app', () => {
    const printCurrentPage = vi.fn();
    (window as unknown as { TrackablePrintBridge?: { printCurrentPage: () => void } }).TrackablePrintBridge = {
      printCurrentPage,
    };

    expect(hasNativePrintBridge()).toBe(false);
    expect(triggerNativePrint()).toBe(false);
    expect(printCurrentPage).not.toHaveBeenCalled();

    const nativeSpy = vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    const platformSpy = vi.spyOn(Capacitor, 'getPlatform').mockReturnValue('android');
    try {
      expect(hasNativePrintBridge()).toBe(true);
      expect(triggerNativePrint()).toBe(true);
      expect(printCurrentPage).toHaveBeenCalledTimes(1);

      printCurrentPage.mockImplementation(() => {
        throw new Error('bridge disconnected');
      });
      expect(triggerNativePrint()).toBe(false);
    } finally {
      nativeSpy.mockRestore();
      platformSpy.mockRestore();
    }
  });

  it('preserves window.print and afterprint confirmation on desktop web', async () => {
    mockSearchParams = new URLSearchParams('ids=pkg-1');
    const windowPrintSpy = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    const bridgeSpy = vi.fn();
    (window as unknown as { TrackablePrintBridge?: { printCurrentPage: () => void } }).TrackablePrintBridge = {
      printCurrentPage: bridgeSpy,
    };
    const { calls } = mockFetch({
      '/bff/inventory/packages/pkg-1/label': { body: pkgLabel },
      '/bff/inventory/packages/pkg-1': { body: pkgDetail },
      'POST /bff/inventory/packages/pkg-1/print-label': { body: { ok: true } },
    });

    try {
      const user = userEvent.setup();
      renderWithProviders(<LabelSheet />);
      await screen.findByText('Print package labels');

      await user.click(screen.getByRole('button', { name: 'Print' }));
      expect(windowPrintSpy).toHaveBeenCalledTimes(1);
      expect(bridgeSpy).not.toHaveBeenCalled();
      expect(calls.some((c) => c.init?.method === 'POST')).toBe(false);

      act(() => {
        window.dispatchEvent(new Event('afterprint'));
      });
      expect(await screen.findByRole('dialog')).toHaveTextContent('Did the labels print correctly?');

      await user.click(screen.getByRole('button', { name: 'Yes, record print' }));
      await waitFor(() => {
        expect(calls.some((c) => c.url === '/bff/inventory/packages/pkg-1/print-label' && c.init?.method === 'POST')).toBe(true);
      });
    } finally {
      windowPrintSpy.mockRestore();
    }
  });

  it('uses TrackablePrintBridge on Android and does not auto-record on submit or open modal on cancel/failure', async () => {
    mockSearchParams = new URLSearchParams('ids=pkg-1&kind=release');
    const windowPrintSpy = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    const nativeSpy = vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    const platformSpy = vi.spyOn(Capacitor, 'getPlatform').mockReturnValue('android');
    const printCurrentPage = vi.fn();
    (window as unknown as { TrackablePrintBridge?: { printCurrentPage: () => void } }).TrackablePrintBridge = {
      printCurrentPage,
    };
    const { calls } = mockFetch({
      '/bff/inventory/packages/pkg-1/label': { body: pkgLabel },
      '/bff/inventory/packages/pkg-1': { body: pkgDetail },
      'POST /bff/inventory/packages/pkg-1/print-release-tag': { body: { ok: true } },
    });

    try {
      const user = userEvent.setup();
      renderWithProviders(<LabelSheet />);
      await screen.findByText('Print release tags');

      await user.click(screen.getByRole('button', { name: 'Print' }));
      expect(printCurrentPage).toHaveBeenCalledTimes(1);
      expect(windowPrintSpy).not.toHaveBeenCalled();
      expect(calls.some((c) => c.init?.method === 'POST')).toBe(false);

      // Cancel must NOT open confirmation modal or call backend
      act(() => {
        window.dispatchEvent(
          new CustomEvent(NATIVE_PRINT_RESULT_EVENT, {
            detail: { outcome: 'cancelled', message: 'Printing was cancelled. No print was recorded.' },
          }),
        );
      });
      expect(await screen.findByText('Printing was cancelled. No print was recorded.')).toBeInTheDocument();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

      // Failure must NOT open confirmation modal or call backend
      act(() => {
        window.dispatchEvent(
          new CustomEvent(NATIVE_PRINT_RESULT_EVENT, {
            detail: { outcome: 'failed', message: 'Android Print Manager failed to spool this print job.' },
          }),
        );
      });
      expect(await screen.findByText('Android Print Manager failed to spool this print job.')).toBeInTheDocument();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(calls.some((c) => c.init?.method === 'POST')).toBe(false);

      // Unknown/unavailable PrintJobInfo must NOT open confirmation modal or call backend
      act(() => {
        window.dispatchEvent(
          new CustomEvent(NATIVE_PRINT_RESULT_EVENT, {
            detail: { outcome: 'unknown', message: "Print status could not be confirmed by Android Print Manager. No print was recorded — use 'Already printed? Record it' if the labels printed." },
          }),
        );
      });
      expect(await screen.findByText("Print status could not be confirmed by Android Print Manager. No print was recorded — use 'Already printed? Record it' if the labels printed.")).toBeInTheDocument();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(calls.some((c) => c.init?.method === 'POST')).toBe(false);

      // Submitted opens confirmation modal, still waiting for explicit user confirmation
      act(() => {
        window.dispatchEvent(new CustomEvent(NATIVE_PRINT_RESULT_EVENT, { detail: { outcome: 'submitted' } }));
      });
      expect(await screen.findByRole('dialog')).toHaveTextContent('Did the labels print correctly?');
      expect(calls.some((c) => c.init?.method === 'POST')).toBe(false);

      await user.click(screen.getByRole('button', { name: 'Yes, record print' }));
      await waitFor(() => {
        expect(calls.some((c) => c.url === '/bff/inventory/packages/pkg-1/print-release-tag' && c.init?.method === 'POST')).toBe(true);
      });

      // Repeated print request after a completed/cancelled flow works cleanly and re-opens confirmation question (not stale done state)
      await user.click(screen.getByRole('button', { name: 'Stay here' }));
      await user.click(screen.getByRole('button', { name: 'Print' }));
      expect(printCurrentPage).toHaveBeenCalledTimes(2);
      act(() => {
        window.dispatchEvent(new CustomEvent(NATIVE_PRINT_RESULT_EVENT, { detail: { outcome: 'submitted' } }));
      });
      expect(await screen.findByRole('dialog')).toHaveTextContent('Did the labels print correctly?');
      expect(screen.getByRole('button', { name: 'Yes, record print' })).toBeInTheDocument();
    } finally {
      windowPrintSpy.mockRestore();
      nativeSpy.mockRestore();
      platformSpy.mockRestore();
    }
  });

  it('preserves manual Already printed fallback and handles missing native print bridge safely on Android', async () => {
    mockSearchParams = new URLSearchParams('ids=pkg-1');
    const windowPrintSpy = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    const nativeSpy = vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    const platformSpy = vi.spyOn(Capacitor, 'getPlatform').mockReturnValue('android');
    mockFetch({
      '/bff/inventory/packages/pkg-1/label': { body: pkgLabel },
      '/bff/inventory/packages/pkg-1': { body: pkgDetail },
    });

    try {
      const user = userEvent.setup();
      renderWithProviders(<LabelSheet />);
      await screen.findByText('Print package labels');

      await user.click(screen.getByRole('button', { name: 'Print' }));
      expect(windowPrintSpy).not.toHaveBeenCalled();
      expect(
        await screen.findByText("Native Android printing is unavailable in this app build. Print from a web browser or use 'Already printed? Record it'."),
      ).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Already printed? Record it' }));
      expect(await screen.findByRole('dialog')).toHaveTextContent('Did the labels print correctly?');
    } finally {
      windowPrintSpy.mockRestore();
      nativeSpy.mockRestore();
      platformSpy.mockRestore();
    }
  });
});

describe('Phase 4.4 Stage 2: Native Android downloads', () => {
  afterEach(() => {
    delete (window as unknown as { TrackableDownloadBridge?: unknown }).TrackableDownloadBridge;
  });

  it('keeps browser-blob strategy on desktop web and selects native strategy only on Android with bridge', () => {
    (window as unknown as { TrackableDownloadBridge?: { downloadBffPath: () => void } }).TrackableDownloadBridge = {
      downloadBffPath: vi.fn(),
    };
    expect(hasNativeDownloadBridge()).toBe(false);
    expect(getDownloadStrategy()).toBe('browser-blob');

    const nativeSpy = vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    const platformSpy = vi.spyOn(Capacitor, 'getPlatform').mockReturnValue('android');
    try {
      expect(hasNativeDownloadBridge()).toBe(true);
      expect(getDownloadStrategy()).toBe('native-filesystem-share');
    } finally {
      nativeSpy.mockRestore();
      platformSpy.mockRestore();
    }
  });

  it('preserves blob anchor download on desktop and mobile browsers', async () => {
    const createObjectURL = vi.fn(() => 'blob:https://calderys.diracai.com/test-file');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL }));
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const downloadBridgeSpy = vi.fn();
    (window as unknown as { TrackableDownloadBridge?: { downloadBffPath: () => void } }).TrackableDownloadBridge = {
      downloadBffPath: downloadBridgeSpy,
    };

    const fetchFn = vi.fn(async () => new Response('col1,col2\n1,2\n', {
      status: 200,
      headers: {
        'content-type': 'text/csv',
        'content-disposition': 'attachment; filename="inward.csv"',
      },
    }));
    vi.stubGlobal('fetch', fetchFn);

    try {
      await download('reports/inward-register', { export: 'csv' });
      expect(fetchFn).toHaveBeenCalledWith('/bff/reports/inward-register?export=csv', { credentials: 'same-origin' });
      expect(createObjectURL).toHaveBeenCalledTimes(1);
      expect(clickSpy).toHaveBeenCalledTimes(1);
      expect(downloadBridgeSpy).not.toHaveBeenCalled();
    } finally {
      clickSpy.mockRestore();
    }
  });

  it('routes Attachment PDFs and XLSX/CSV exports through TrackableDownloadBridge on Android and handles errors/cancellation', async () => {
    const nativeSpy = vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    const platformSpy = vi.spyOn(Capacitor, 'getPlatform').mockReturnValue('android');
    const createObjectURL = vi.fn(() => 'blob:unused');
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL }));
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const calls: Array<{ requestId: string; path: string }> = [];
    const downloadBffPath = vi.fn((requestId: string, bffPath: string) => {
      calls.push({ requestId, path: bffPath });
      if (bffPath.includes('forbidden')) {
        queueMicrotask(() => {
          window.dispatchEvent(
            new CustomEvent(NATIVE_DOWNLOAD_RESULT_EVENT, {
              detail: {
                requestId,
                status: 'error',
                errorStatus: 403,
                errorCode: 'forbidden',
                errorMessage: 'You do not have permission to download this document.',
                serverRequestId: 'req-403',
              },
            }),
          );
        });
        return;
      }
      if (bffPath.includes('cancelled')) {
        queueMicrotask(() => {
          window.dispatchEvent(
            new CustomEvent(NATIVE_DOWNLOAD_RESULT_EVENT, {
              detail: { requestId, status: 'cancelled', errorMessage: 'Download cancelled.' },
            }),
          );
        });
        return;
      }
      queueMicrotask(() => {
        window.dispatchEvent(
          new CustomEvent(NATIVE_DOWNLOAD_RESULT_EVENT, {
            detail: { requestId, status: 'opened', filename: 'coa_report.pdf' },
          }),
        );
      });
    });

    (window as unknown as { TrackableDownloadBridge?: { downloadBffPath: (id: string, p: string) => void } }).TrackableDownloadBridge = {
      downloadBffPath,
    };

    try {
      const user = userEvent.setup();
      renderWithProviders(
        <Attachments
          docs={[
            {
              id: 'doc-1',
              document_type: 'COA',
              original_filename: 'coa_report.pdf',
              file_size_bytes: 20480,
              uploaded_by_name: 'Lab Tech',
              download_url: 'https://calderys.diracai.com/api/v1/laboratory/attachments/doc-1/download/',
              created_at: '2026-12-01T10:00:00Z',
              notes: '',
            },
            {
              id: 'doc-forbidden',
              document_type: 'INVOICE',
              original_filename: 'restricted.pdf',
              file_size_bytes: 10240,
              uploaded_by_name: 'Gate',
              download_url: '/api/v1/receiving/documents/doc-forbidden/download/',
              created_at: '2026-12-01T10:00:00Z',
              notes: '',
            },
          ]}
          uploadPath="laboratory/samples/s-1/attachments"
          types={['COA', 'INVOICE']}
          canUpload={false}
          onUploaded={() => undefined}
        />,
      );

      const buttons = screen.getAllByRole('button', { name: 'Download' });
      await user.click(buttons[0]);
      await waitFor(() => expect(calls[0]?.path).toBe('/bff/laboratory/attachments/doc-1/download'));

      await download('reports/inward-register', { export: 'xlsx' });
      expect(calls[1]?.path).toBe('/bff/reports/inward-register?export=xlsx');

      // 403 error from native download surfaces toast message in Attachments and ApiError in download()
      await user.click(buttons[1]);
      expect(await screen.findByText('You do not have permission to download this document.')).toBeInTheDocument();

      await expect(download('receiving/documents/doc-forbidden/download')).rejects.toMatchObject({
        name: 'Error',
        status: 403,
        code: 'forbidden',
        requestId: 'req-403',
      });
      await expect(download('receiving/documents/doc-forbidden/download')).rejects.toBeInstanceOf(ApiError);

      // Cancelled download rejects cleanly without claiming success
      await expect(download('receiving/documents/cancelled/download')).rejects.toThrow('Download cancelled.');

      expect(fetchSpy).not.toHaveBeenCalled();
      expect(createObjectURL).not.toHaveBeenCalled();
    } finally {
      nativeSpy.mockRestore();
      platformSpy.mockRestore();
    }
  });

  it('reports an actionable error when TrackableDownloadBridge is missing on Android', async () => {
    const nativeSpy = vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    const platformSpy = vi.spyOn(Capacitor, 'getPlatform').mockReturnValue('android');
    try {
      await expect(download('reports/current-stock', { export: 'csv' })).rejects.toThrow(
        'File downloads require an updated Calderys Traceable Android app build.',
      );
    } finally {
      nativeSpy.mockRestore();
      platformSpy.mockRestore();
    }
  });
});
