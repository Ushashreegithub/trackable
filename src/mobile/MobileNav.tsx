'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Icons } from '@/components/icons';
import { Modal } from '@/components/Dialog';
import { cx } from '@/components/ui';
import { LANDING, navSections } from '@/lib/roles';
import type { User } from '@/lib/types';
import { useKeyboardOpen } from './keyboard';

function isDetailRoute(pathname: string): boolean {
  if (pathname === '/tasks' || pathname === '/notifications' || pathname === '/search') return true;
  return /^\/(packages|receipts|requests|issues|lab\/samples|reports|admin\/master)\/[^/]+/.test(pathname);
}

/** Subtle one-thumb back + quick-scan bar on narrow screens when inside detail routes. */
export function MobileBackBar({ landingHref, canScan = true }: { landingHref: string; canScan?: boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  if (!isDetailRoute(pathname)) return null;

  const goBack = () => {
    if (typeof window !== 'undefined' && window.history.length > 1) router.back();
    else router.push(landingHref);
  };

  return (
    <div className="no-print -mx-1 mb-3 flex items-center justify-between gap-2 lg:hidden">
      <button
        type="button"
        onClick={goBack}
        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 shadow-sm active:bg-slate-50"
      >
        <span aria-hidden="true">←</span> Back
      </button>
      {canScan && pathname !== '/scan' && (
        <Link
          href="/scan"
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-brand-50 px-3 text-sm font-semibold text-brand-700 active:bg-brand-100"
        >
          <Icons.scan size={18} /> Scan another
        </Link>
      )}
    </div>
  );
}

/** Four-shortcut bottom navigation bar for phones/tablets (`< lg`), preserving desktop sidebar. */
export function MobileBottomBar({ user, unreadCount, onLogout }: {
  user: User; unreadCount: number; onLogout: () => void;
}) {
  const pathname = usePathname();
  const [moreOpen, setMoreOpen] = useState(false);
  const keyboardOpen = useKeyboardOpen();

  useEffect(() => {
    setMoreOpen(false);
  }, [pathname]);

  const homeHref = LANDING[user.role] || '/packages';
  const sections = navSections(user.role);

  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  const scanActive = isActive('/scan');
  const homeActive = isActive(homeHref);
  const tasksActive = isActive('/tasks');

  return (
    <>
      {!keyboardOpen && (
        <nav
          aria-label="Mobile navigation"
          className="no-print fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_16px_rgba(15,23,42,0.06)] backdrop-blur lg:hidden"
        >
        <div className="mx-auto grid max-w-lg grid-cols-4 items-center gap-1 px-2 py-1.5">
          <Link
            href="/scan"
            aria-current={scanActive ? 'page' : undefined}
            className={cx(
              'flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl px-2 py-1 text-xs font-semibold transition',
              scanActive
                ? 'bg-gradient-to-r from-brand-600 to-sky-500 text-white shadow-md'
                : 'bg-brand-50 text-brand-700 ring-1 ring-inset ring-brand-200 active:bg-brand-100',
            )}
          >
            <Icons.scan size={22} />
            <span>Scan</span>
          </Link>

          <Link
            href={homeHref}
            aria-current={homeActive ? 'page' : undefined}
            className={cx(
              'flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl px-2 py-1 text-xs font-medium transition',
              homeActive ? 'bg-slate-100 font-semibold text-brand-700' : 'text-slate-600 active:bg-slate-100',
            )}
          >
            <Icons.dashboard size={20} />
            <span>Home</span>
          </Link>

          <Link
            href="/tasks"
            aria-current={tasksActive ? 'page' : undefined}
            className={cx(
              'flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl px-2 py-1 text-xs font-medium transition',
              tasksActive ? 'bg-slate-100 font-semibold text-brand-700' : 'text-slate-600 active:bg-slate-100',
            )}
          >
            <Icons.clipboard size={20} />
            <span>Tasks</span>
          </Link>

          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            aria-expanded={moreOpen}
            className={cx(
              'relative flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl px-2 py-1 text-xs font-medium transition',
              moreOpen ? 'bg-slate-100 font-semibold text-brand-700' : 'text-slate-600 active:bg-slate-100',
            )}
          >
            <Icons.menu size={20} />
            <span>More</span>
            {unreadCount > 0 && (
              <span className="absolute right-3 top-1.5 h-2 w-2 rounded-full bg-red-600" aria-hidden="true" />
            )}
          </button>
        </div>
      </nav>
      )}

      <Modal open={moreOpen} onClose={() => setMoreOpen(false)} title={`${user.display_name} · ${user.role_display}`}>
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-2">
            <Link
              href="/notifications"
              onClick={() => setMoreOpen(false)}
              className="flex min-h-[44px] items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-800 active:bg-slate-50"
            >
              <span className="flex items-center gap-2"><Icons.bell size={18} /> Alerts</span>
              {unreadCount > 0 && (
                <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold text-white">{unreadCount}</span>
              )}
            </Link>
            <Link
              href="/search"
              onClick={() => setMoreOpen(false)}
              className="flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-800 active:bg-slate-50"
            >
              <Icons.search size={18} /> Search
            </Link>
          </div>

          {sections.map((group) => (
            <div key={group.section}>
              <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">{group.section}</h3>
              <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {group.items.map((item) => {
                  const Icon = Icons[item.icon];
                  const active = isActive(item.href);
                  return (
                    <li key={`${group.section}-${item.href}`}>
                      <Link
                        href={item.href}
                        onClick={() => setMoreOpen(false)}
                        className={cx(
                          'flex min-h-[44px] items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition',
                          active ? 'bg-brand-50 text-brand-700 ring-1 ring-brand-200' : 'border border-slate-200/80 text-slate-800 active:bg-slate-50',
                        )}
                      >
                        <Icon size={18} className={active ? 'text-brand-600' : 'text-slate-500'} />
                        <span>{item.label}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}

          <div className="space-y-3 border-t border-slate-100 pt-3">
            <div className="text-center">
              <Link
                href="/privacy-policy/"
                onClick={() => setMoreOpen(false)}
                className="inline-flex min-h-[36px] items-center justify-center px-3 text-xs font-medium text-slate-500 underline decoration-slate-300 underline-offset-2 active:text-slate-700"
              >
                Privacy Policy
              </Link>
            </div>
            <button
              type="button"
              onClick={() => {
                setMoreOpen(false);
                onLogout();
              }}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-700 active:bg-red-100"
            >
              <Icons.logout size={18} /> Sign out
            </button>
          </div>
        </div>
      </Modal>
    </>
  );
}
