'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useApi, useMe } from '@/lib/hooks';
import { navMenu, type NavItem } from '@/lib/roles';
import { ErrorState, Loading, cx } from './ui';
import { inputCls } from './forms';
import { Icons } from './icons';
import { Logo } from './brand/Logo';
import { LANDING } from '@/lib/roles';
import { MobileBackBar, MobileBottomBar } from '@/mobile';

function initials(name: string) {
  return name.replace(/\[.*?\]/g, '').trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('') || '?';
}

export function AppShell({ children }: { children: ReactNode }) {
  const me = useMe();
  const pathname = usePathname();
  const router = useRouter();
  const qc = useQueryClient();
  const [menuOpen, setMenuOpen] = useState(false);
  const [q, setQ] = useState('');
  const [moreOpen, setMoreOpen] = useState(false);
  const unread = useApi<{ unread_count: number }>(me.data ? 'notifications/unread-count' : null, undefined, { refetchInterval: 60_000 });

  useEffect(() => setMenuOpen(false), [pathname]);

  if (me.isLoading) return <div className="p-6"><Loading /></div>;
  if (me.error || !me.data) return <div className="p-6"><ErrorState error={me.error} onRetry={() => me.refetch()} /></div>;

  const user = me.data;
  const { main, more } = navMenu(user.role);
  const isActive = (item: NavItem) => pathname === item.href || pathname.startsWith(`${item.href}/`);
  const showMore = moreOpen || more.some(isActive);
  const link = (item: NavItem, small = false) => {
    const active = isActive(item);
    const Icon = Icons[item.icon];
    return (
      <li key={item.href}>
        <Link
          href={item.href}
          aria-current={active ? 'page' : undefined}
          className={cx(
            'group flex items-center gap-3 rounded-lg px-3 font-medium transition',
            small ? 'py-2 text-sm' : 'py-3 text-base',
            active ? 'bg-gradient-to-r from-brand-600 to-sky-500 text-white shadow-lg shadow-brand-900/40'
              : 'text-slate-300 hover:bg-white/5 hover:text-white',
          )}
        >
          <Icon size={small ? 18 : 22} className={active ? 'text-white' : 'text-slate-400 group-hover:text-white'} />
          {item.label}
        </Link>
      </li>
    );
  };

  const search = (e: FormEvent) => {
    e.preventDefault();
    if (q.trim().length >= 2) router.push(`/search?q=${encodeURIComponent(q.trim())}`);
  };

  const logout = async () => {
    await fetch('/auth/logout', { method: 'POST' }).catch(() => undefined);
    qc.clear();
    window.location.replace('/login');
  };

  return (
    <div className="min-h-screen lg:pl-72">
      <aside className={cx('no-print fixed inset-y-0 left-0 z-40 flex w-72 flex-col bg-slate-950 transition-transform lg:translate-x-0', menuOpen ? 'translate-x-0' : '-translate-x-full')}>
        <div className="flex h-16 flex-none items-center px-5">
          <Link href="/" aria-label="Calderys Traceable home"><Logo size={36} tone="light" subtitle="Material traceability" /></Link>
        </div>
        <nav aria-label="Main" className="sidebar-scroll flex-1 overflow-y-auto px-3 py-4">
          <ul className="space-y-1">{main.map((item) => link(item))}</ul>
          {more.length > 0 && (
            <div className="mt-6">
              <button type="button" onClick={() => setMoreOpen(!showMore)} aria-expanded={showMore}
                className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-semibold uppercase tracking-wider text-slate-500 hover:text-slate-300">
                More
                <span aria-hidden="true" className={cx('transition-transform', showMore && 'rotate-180')}>▾</span>
              </button>
              {showMore && <ul className="mt-1 space-y-0.5">{more.map((item) => link(item, true))}</ul>}
            </div>
          )}
        </nav>
        <div className="flex-none border-t border-white/10 p-4">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 flex-none items-center justify-center rounded-full bg-gradient-to-br from-brand-500 to-sky-500 text-sm font-bold text-white">{initials(user.display_name)}</span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-white">{user.display_name}</p>
              <p className="truncate text-xs text-slate-400">{user.role_display}</p>
            </div>
            <button type="button" onClick={logout} className="rounded-lg p-2 text-slate-400 hover:bg-white/10 hover:text-white" aria-label="Sign out" title="Sign out">
              <Icons.logout size={20} />
            </button>
          </div>
          <div className="mt-3 border-t border-white/5 pt-2.5">
            <Link
              href="/privacy-policy/"
              className="block text-xs text-slate-400 transition hover:text-slate-200"
            >
              Privacy Policy
            </Link>
          </div>
        </div>
      </aside>
      {menuOpen && <div className="fixed inset-0 z-30 bg-slate-900/50 lg:hidden" onClick={() => setMenuOpen(false)} aria-hidden="true" />}

      <header className="no-print sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-slate-200/80 bg-white/85 px-4 backdrop-blur sm:px-6">
        <button type="button" className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden" onClick={() => setMenuOpen(true)} aria-label="Open menu">
          <Icons.menu size={22} />
        </button>
        <form onSubmit={search} role="search" className="relative min-w-0 flex-1">
          <label htmlFor="global-search" className="sr-only">Search</label>
          <Icons.search size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            id="global-search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search receipt, invoice, truck, bag, lot, sample, issue, order…"
            className={cx(inputCls, 'max-w-xl bg-slate-50 pl-10')}
          />
        </form>
        <Link href="/notifications" className="relative inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:min-h-0 lg:min-w-0" aria-label={`Notifications (${unread.data?.unread_count ?? 0} unread)`}>
          <Icons.bell size={22} />
          {!!unread.data?.unread_count && (
            <span className="absolute right-0.5 top-0.5 min-w-[18px] rounded-full bg-red-600 px-1 text-center text-[10px] font-bold leading-[18px] text-white">{unread.data.unread_count}</span>
          )}
        </Link>
        <div className="hidden items-center gap-2 rounded-full border border-slate-200 bg-white py-1 pl-1 pr-3 sm:flex">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-brand-500 to-sky-500 text-xs font-bold text-white">{initials(user.display_name)}</span>
          <span className="text-sm font-medium text-slate-700">{user.role_display}</span>
        </div>
      </header>

      <main className="mx-auto max-w-7xl p-4 pb-24 sm:p-6 lg:p-8 lg:pb-8">
        <MobileBackBar landingHref={LANDING[user.role] || '/packages'} canScan={user.role !== 'FACTORY'} />
        {children}
      </main>
      <MobileBottomBar user={user} unreadCount={unread.data?.unread_count ?? 0} onLogout={logout} />
    </div>
  );
}
