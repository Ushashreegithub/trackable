import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Modal } from '@/components/Dialog';
import { CameraScanner } from '@/components/Scanner';
import { SearchableSelect } from '@/components/SearchableSelect';
import { ToastProvider } from '@/components/Toast';
import { renderWithProviders } from '@/test/utils';
import type { User } from '@/lib/types';
import {
  MobileBackBar,
  MobileBottomBar,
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
