'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ApiError } from '@/lib/api';
import { ToastProvider } from '@/components/Toast';
import { MobileBridge, isNativeApp } from '@/mobile';

function RouterMobileBridge() {
  const router = useRouter();
  const pathname = usePathname();
  const navigate = useCallback((path: string) => {
    router.push(path);
  }, [router]);
  const backFallback = useCallback(() => {
    router.replace('/');
  }, [router]);
  return <MobileBridge currentRoute={pathname} onNavigate={navigate} onBackFallback={backFallback} />;
}

export function Providers({ children }: { children: ReactNode }) {
  const [native, setNative] = useState(false);
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            // Inventory is shared state: keep views fresh, never trust stale local copies.
            staleTime: 10_000,
            refetchOnWindowFocus: true,
            retry: (count, error) => !(error instanceof ApiError && error.status >= 400 && error.status < 500) && count < 2,
          },
        },
      }),
  );
  // Scrolling the page with the cursor still in a number field silently changes its value
  // (250 → 248, 0.25 → 0). Leave the field instead, so the wheel only scrolls.
  useEffect(() => {
    setNative(isNativeApp());
    const onWheel = () => {
      const el = document.activeElement;
      if (el instanceof HTMLInputElement && el.type === 'number') el.blur();
    };
    document.addEventListener('wheel', onWheel, { passive: true });
    return () => document.removeEventListener('wheel', onWheel);
  }, []);

  return (
    <QueryClientProvider client={client}>
      <ToastProvider>
        {native && <RouterMobileBridge />}
        {children}
      </ToastProvider>
    </QueryClientProvider>
  );
}
