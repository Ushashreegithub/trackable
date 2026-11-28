import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Modal } from '@/components/Dialog';
import { CameraScanner, ScanBox } from '@/components/Scanner';
import { SearchableSelect } from '@/components/SearchableSelect';
import { ToastProvider } from '@/components/Toast';
import { renderWithProviders } from '@/test/utils';
import type { User } from '@/lib/types';
import {
  MobileBackBar,
  MobileBottomBar,
  classifyCameraError,
  handleAndroidBackPress,
  isAndroidApp,
  isNativeApp,
  parseInAppPath,
  shouldAutoFocusInput,
} from './index';

let mockPathname = '/scan';
const mockBack = vi.fn();
const mockPush = vi.fn();

vi.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
  useRouter: () => ({ back: mockBack, push: mockPush }),
}));

beforeEach(() => {
  mockPathname = '/scan';
  mockBack.mockReset();
  mockPush.mockReset();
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
    expect(status.textContent).toMatch(/Close and reopen Trackable/i);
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
