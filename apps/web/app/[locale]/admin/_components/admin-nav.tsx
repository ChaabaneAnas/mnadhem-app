'use client';

import { useEffect, useRef } from 'react';
import { useTranslations } from 'next-intl';
import { Inbox, LayoutDashboard, ScrollText, Tags, Users } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Link, usePathname } from '@/i18n/navigation';
import { Logo } from '@/components/logo';
import { cn } from '@/lib/utils';
import { UserMenu } from '../../(dashboard)/_components/user-menu';

const ITEMS = [
  { href: '/admin', key: 'overview', icon: LayoutDashboard, exact: true },
  { href: '/admin/review', key: 'review', icon: Inbox, badge: true },
  { href: '/admin/subscriptions', key: 'subscriptions', icon: Users },
  { href: '/admin/pricing', key: 'pricing', icon: Tags },
  { href: '/admin/audit', key: 'audit', icon: ScrollText },
] as const;

/** The console's side menu; on a phone, one row that scrolls sideways under the brand. */
export function AdminNav({ pending, name, email }: { pending: number; name: string | null; email: string }) {
  const t = useTranslations('admin.nav');
  const pathname = usePathname();
  // On a phone the row scrolls: bring the current page's link into it.
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    list.current?.querySelector('[aria-current]')?.scrollIntoView({ inline: 'center', block: 'nearest' });
  }, [pathname]);

  return (
    <nav
      aria-label={t('label')}
      className="flex w-full flex-col gap-2 bg-sidebar px-3 pt-3 pb-2 text-sidebar-foreground md:sticky md:top-0 md:h-svh md:w-60 md:flex-none md:gap-1 md:py-4"
    >
      <div className="flex items-center gap-2.5 px-2 md:pb-4">
        <Logo className="h-6 w-6 shrink-0 [--logo-accent:var(--sidebar-ring)]" aria-hidden />
        <div className="flex flex-col leading-tight">
          <span className="text-sm font-semibold">Mnadhem</span>
          <span className="text-[11px] text-sidebar-foreground/60">{t('subtitle')}</span>
        </div>
        <div className="ms-auto max-w-44 md:hidden">
          <UserMenu name={name} email={email} role={null} accountLink={false} />
        </div>
      </div>
      {/* -mx/px: the row scrolls to the screen edge instead of clipping at the padding. */}
      <ul ref={list} className="-mx-3 flex gap-1 overflow-x-auto px-3 [scrollbar-width:none] md:mx-0 md:flex-col md:overflow-visible md:px-0">
        {ITEMS.map((item) => {
          const active = 'exact' in item ? pathname === item.href : pathname.startsWith(item.href);
          const Icon = item.icon;
          return (
            <li key={item.href} className="shrink-0">
              <Link
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex min-h-10 items-center gap-2.5 rounded-md px-2.5 text-sm whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none',
                  active
                    ? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground'
                    : 'text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
                )}
              >
                <Icon size={16} strokeWidth={1.75} aria-hidden className={active ? 'text-sidebar-ring' : undefined} />
                <span className="md:flex-1">{t(item.key)}</span>
                {'badge' in item && pending > 0 && (
                  <Badge className="border-transparent bg-warning-strong px-2 py-px text-[11px] font-semibold text-primary tabular-nums">{pending}</Badge>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
      <div className="mt-auto hidden md:block">
        <UserMenu name={name} email={email} role={null} accountLink={false} />
      </div>
    </nav>
  );
}
