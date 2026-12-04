import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import LoginPage from '@/app/login/page';
import { AppShell } from '@/components/AppShell';
import type { User } from '@/lib/types';
import { MobileBottomBar } from '@/mobile/MobileNav';
import { mockFetch, page, renderWithProviders } from '@/test/utils';
import PrivacyPolicyPage from './page';

vi.mock('next/navigation', () => ({
  usePathname: () => '/stock',
  useRouter: () => ({ back: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

afterEach(() => {
  vi.unstubAllGlobals();
});

const sampleUser: User = {
  id: 1,
  username: 'warehouse_user',
  email: 'warehouse@example.com',
  first_name: 'Test',
  last_name: 'User',
  display_name: 'Test User',
  role: 'WAREHOUSE',
  role_display: 'Warehouse',
  department: 'MIX',
  phone: '',
  is_active: true,
  date_joined: '2026-01-01T00:00:00Z',
  last_login: null,
};

describe('PrivacyPolicyPage', () => {
  it('renders publicly without AppShell or auth API calls and preserves all 12 sections', () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    render(<PrivacyPolicyPage />);

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Privacy Policy – Calderys Traceable' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/December 4, 2026/)).toBeInTheDocument();

    const sectionHeadings = [
      '1. Interpretation and Definitions',
      '2. Collecting and Using Your Personal Data',
      '3. Use of Your Personal Data',
      '4. Sharing and Disclosure of Information',
      '5. Retention of Personal Data',
      '6. Transfer of Personal Data',
      '7. Requests to Access, Correct or Delete Personal Data',
      '8. Security of Personal Data',
      "9. Children's Privacy",
      '10. Third-Party Websites and Services',
      '11. Changes to This Privacy Policy',
      '12. Contact Us',
    ];
    for (const title of sectionHeadings) {
      expect(screen.getByRole('heading', { level: 2, name: title })).toBeInTheDocument();
    }

    expect(
      screen.getByText("We do not sell users' personal information to advertisers."),
    ).toBeInTheDocument();

    const websiteLink = screen.getByRole('link', { name: 'https://diracai.com/' });
    expect(websiteLink).toHaveAttribute('href', 'https://diracai.com/');

    const contactLink = screen.getByRole('link', { name: 'https://diracai.com/contact' });
    expect(contactLink).toHaveAttribute('href', 'https://diracai.com/contact');
  });
});

describe('Privacy Policy navigation links', () => {
  it('renders a /privacy-policy/ link on the login page', () => {
    renderWithProviders(<LoginPage />);
    expect(screen.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute(
      'href',
      expect.stringMatching(/^\/privacy-policy\/?$/),
    );
  });

  it('renders a /privacy-policy/ link inside the mobile More sheet', async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <MobileBottomBar user={sampleUser} unreadCount={0} onLogout={vi.fn()} />,
    );

    await user.click(screen.getByRole('button', { name: /More/ }));
    expect(screen.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute(
      'href',
      expect.stringMatching(/^\/privacy-policy\/?$/),
    );
  });

  it('renders a /privacy-policy/ link in the desktop AppShell sidebar footer', async () => {
    mockFetch({
      '/bff/auth/me': { body: sampleUser },
      '/bff/notifications/unread-count': { body: { unread: 0 } },
      '/bff/notifications': { body: page([]) },
    });

    renderWithProviders(
      <AppShell>
        <div>Page body</div>
      </AppShell>,
    );

    await waitFor(() => {
      expect(screen.getByText('Test User')).toBeInTheDocument();
    });
    expect(screen.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute(
      'href',
      expect.stringMatching(/^\/privacy-policy\/?$/),
    );
  });
});
