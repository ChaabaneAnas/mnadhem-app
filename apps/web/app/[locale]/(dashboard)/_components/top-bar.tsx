'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { Search } from 'lucide-react';
import { Link, usePathname, useRouter } from '@/i18n/navigation';
import { SidebarTrigger } from '@/components/ui/sidebar';

const SECTIONS = ['dashboard', 'orders', 'inventory', 'remittance', 'settings'] as const;

const SETTINGS_PAGES: Record<string, string> = {
  carriers: 'carriers',
  pickup: 'pickup',
  stores: 'stores',
  team: 'team',
  account: 'account',
};

/** Where you are (store / section / page) and "Find an order", which filters the orders list. */
export function TopBar({ storeName, office }: { storeName: string; office: boolean }) {
  const t = useTranslations('nav');
  const ts = useTranslations('settings.tabs');
  const pathname = usePathname();
  const router = useRouter();
  const params = useSearchParams();
  const onOrders = pathname === '/orders';
  const [query, setQuery] = useState(onOrders ? (params.get('q') ?? '') : '');
  const input = useRef<HTMLInputElement>(null);

  // Keeps the box in step when the list is left or its search cleared elsewhere.
  useEffect(() => setQuery(onOrders ? (params.get('q') ?? '') : ''), [onOrders, params]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const [, path, sub] = pathname.split('/');
  const section = SECTIONS.find((s) => s === path);
  const sectionLabel = section ? t(section) : null;
  // Below `lg`, /settings is the list of sections, not store details.
  const settingsRoot = section === 'settings' && !sub;
  const pageLabel =
    section === 'settings' ? (sub && sub !== 'store' ? SETTINGS_PAGES[sub] && ts(SETTINGS_PAGES[sub]) : office ? ts('office') : ts('store')) : null;

  function find(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    const q = query.trim();
    router.push(q ? { pathname: '/orders', query: { q } } : '/orders');
  }

  return (
    <div className="flex h-12 shrink-0 items-center gap-3 border-b border-border px-4">
      <SidebarTrigger className="max-md:hidden hover:bg-muted hover:text-foreground" />
      <nav aria-label={t('breadcrumb')} className="min-w-0 flex-1">
        <ol className="flex min-w-0 items-center gap-2 text-sm">
          <li className="truncate text-muted-foreground max-sm:hidden">{storeName}</li>
          {sectionLabel && (
            <li className="flex min-w-0 items-center gap-2">
              <span aria-hidden className="text-border max-sm:hidden">/</span>
              {pageLabel ? (
                <Link href={`/${section}`} className={`truncate text-muted-foreground hover:text-foreground ${settingsRoot ? 'max-lg:font-medium max-lg:text-foreground' : 'max-sm:hidden'}`}>
                  {sectionLabel}
                </Link>
              ) : (
                <span aria-current="page" className="truncate font-medium text-foreground">{sectionLabel}</span>
              )}
            </li>
          )}
          {pageLabel && (
            <li className={`flex min-w-0 items-center gap-2 ${settingsRoot ? 'max-lg:hidden' : ''}`}>
              <span aria-hidden className="text-border max-sm:hidden">/</span>
              <span aria-current="page" className="truncate font-medium text-foreground">{pageLabel}</span>
            </li>
          )}
        </ol>
      </nav>
      <form role="search" onSubmit={find} className="relative w-48 max-w-3/5 shrink-0 sm:w-64">
        <Search size={14} aria-hidden className="pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <input
          ref={input}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('findOrder')}
          aria-label={t('findOrder')}
          className="h-8 w-full rounded-md border border-input bg-background ps-8 pe-14 text-sm outline-none placeholder:text-muted-foreground max-sm:placeholder:text-xs focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring max-sm:pe-2"
        />
        <kbd className="pointer-events-none absolute end-2 top-1/2 -translate-y-1/2 rounded border border-border px-1 font-sans text-[11px] text-muted-foreground max-sm:hidden">
          Ctrl K
        </kbd>
      </form>
    </div>
  );
}
