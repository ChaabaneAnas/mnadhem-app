'use client';

import { useTranslations } from 'next-intl';
import { Link, usePathname } from '@/i18n/navigation';
import { LayoutDashboard, Layers, ShoppingCart, Wallet, Settings } from 'lucide-react';
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from '@/components/ui/sidebar';

/** Work waiting, from GET /stats/nav-counts. Null when it could not be loaded. */
export interface NavCounts {
  toDo: number;
  lowStock: number;
  unpaid: number;
}

const navItems = [
  { href: '/dashboard', key: 'dashboard', icon: LayoutDashboard },
  { href: '/orders', key: 'orders', icon: ShoppingCart, count: 'toDo' },
  { href: '/inventory', key: 'inventory', icon: Layers, count: 'lowStock' },
  { href: '/remittance', key: 'remittance', icon: Wallet, count: 'unpaid' },
  { href: '/settings', key: 'settings', icon: Settings },
] as const;

export function SidebarNav({ counts }: { counts: NavCounts | null }) {
  const pathname = usePathname();
  const t = useTranslations('nav');
  // On phones the menu is a sheet over the page: close it, or it hides the page it opened.
  const { setOpenMobile } = useSidebar();

  return (
    <nav aria-label={t('mainNavigation')}>
      <SidebarMenu>
        {navItems.map((item) => {
          const { href, key, icon: Icon } = item;
          const active = pathname === href || pathname.startsWith(href + '/');
          const count = 'count' in item && counts ? counts[item.count] : 0;
          return (
            <SidebarMenuItem key={href}>
              <SidebarMenuButton
                asChild
                isActive={active}
                className="hover:bg-sidebar-foreground/10 hover:text-sidebar-foreground"
              >
                <Link
                  href={href}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setOpenMobile(false)}
                >
                  <Icon size={16} strokeWidth={1.75} className={active ? 'text-chart-4' : undefined} />
                  <span className="min-w-0 flex-1 truncate">{t(key)}</span>
                  {count > 0 && 'count' in item && (
                    <span
                      className={`shrink-0 rounded-full px-2 py-px text-[11px] tabular-nums ${
                        item.count === 'lowStock'
                          ? 'bg-warning-strong/15 text-warning-strong'
                          : 'bg-sidebar-foreground/10 text-sidebar-foreground/80'
                      }`}
                    >
                      {t(`count.${item.count}`, { count })}
                    </span>
                  )}
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          );
        })}
      </SidebarMenu>
    </nav>
  );
}
