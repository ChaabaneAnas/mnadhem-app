'use client';

import { useTranslations } from 'next-intl';
import { LayoutDashboard, Layers, Menu, Plus, ShoppingCart } from 'lucide-react';
import { Link, usePathname } from '@/i18n/navigation';
import { useSidebar } from '@/components/ui/sidebar';

/** Phones only: the main places stay visible; "More" opens the rail with everything else. */
export function TabBar() {
  const t = useTranslations('nav');
  const pathname = usePathname();
  const { setOpenMobile } = useSidebar();
  const item = 'flex min-w-0 flex-1 flex-col items-center gap-0.5 px-1 py-2 text-center text-[11px] text-muted-foreground aria-[current=page]:font-medium aria-[current=page]:text-foreground';
  const tab = (href: string, label: string, Icon: typeof Layers) => (
    <Link href={href} aria-current={pathname.startsWith(href) ? 'page' : undefined} className={item}>
      <Icon size={20} strokeWidth={1.75} aria-hidden />
      {label}
    </Link>
  );

  return (
    <nav
      aria-label={t('mainNavigation')}
      className="fixed inset-x-0 bottom-0 z-30 flex items-end border-t border-border bg-background pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      {tab('/dashboard', t('dashboardShort'), LayoutDashboard)}
      {tab('/orders', t('orders'), ShoppingCart)}
      <Link href={{ pathname: '/orders', query: { new: '1' } }} className="flex flex-1 justify-center py-1.5" aria-label={t('newOrder')}>
        <span className="flex size-11 items-center justify-center rounded-full bg-accent text-accent-foreground">
          <Plus size={22} aria-hidden />
        </span>
      </Link>
      {tab('/inventory', t('inventory'), Layers)}
      <button type="button" onClick={() => setOpenMobile(true)} className={item}>
        <Menu size={20} strokeWidth={1.75} aria-hidden />
        {t('more')}
      </button>
    </nav>
  );
}
