'use client';

import { useTranslations } from 'next-intl';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Link, usePathname } from '@/i18n/navigation';

interface Access {
  office: boolean;
  manager: boolean;
}

function useGroups({ office, manager }: Access) {
  const t = useTranslations('settings.tabs');
  return [
    {
      label: t('groupStore'),
      links: [
        // Desktop shows store details at /settings itself; the phone list opens /settings/store.
        { href: '/settings', alt: '/settings/store', label: office ? t('office') : t('store') },
        { href: '/settings/carriers', label: t('carriers') },
        { href: '/settings/pickup', label: t('pickup') },
        { href: '/settings/billing', label: t('billing') },
      ],
    },
    {
      label: t('groupPeople'),
      links: [
        ...(office ? [{ href: '/settings/stores', label: t('stores') }] : []),
        ...(manager ? [{ href: '/settings/team', label: t('team') }] : []),
      ],
    },
    { label: t('groupYou'), links: [{ href: '/settings/account', label: t('account') }] },
  ].filter((g) => g.links.length > 0);
}

/**
 * The settings sections, grouped into Store, People and You.
 * `menu`: the side menu, from `lg` up. `list`: full-width rows, the /settings screen below `lg`.
 */
export function SettingsLinks({ variant, ...access }: Access & { variant: 'menu' | 'list' }) {
  const t = useTranslations('settings.tabs');
  const tNav = useTranslations('nav');
  const pathname = usePathname();
  const groups = useGroups(access);

  if (variant === 'list') {
    return (
      <nav aria-label={t('label')} className="space-y-6 p-4 sm:p-6">
        {/* The top bar shows the title; this gives the page its heading for screen readers. */}
        <h1 className="sr-only">{tNav('settings')}</h1>
        {groups.map((group) => (
          <section key={group.label}>
            <h2 className="mb-2 px-1 text-xs font-semibold text-muted-foreground">{group.label}</h2>
            <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
              {group.links.map(({ href, alt, label }) => (
                <li key={href}>
                  <Link
                    href={alt ?? href}
                    className="flex min-h-12 items-center gap-3 px-4 text-sm text-foreground transition-colors hover:bg-muted/60"
                  >
                    <span className="flex-1">{label}</span>
                    <ChevronRight size={16} aria-hidden className="text-muted-foreground rtl:rotate-180" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </nav>
    );
  }

  return (
    <nav aria-label={t('label')} className="w-52 shrink-0 border-e border-border py-8 max-lg:hidden">
      <ul className="flex flex-col gap-0.5 px-3">
        {groups.map((group, i) => (
          <li key={group.label}>
            <p className={`px-3 pb-1 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase ${i === 0 ? '' : 'pt-4'}`}>
              {group.label}
            </p>
            <ul className="flex flex-col gap-0.5">
              {group.links.map(({ href, alt, label }) => {
                const active = pathname === href || pathname === alt;
                return (
                  <li key={href}>
                    <Link
                      href={href}
                      aria-current={active ? 'page' : undefined}
                      className={`block rounded-md px-3 py-2 text-sm transition-colors ${
                        active ? 'bg-muted font-medium text-foreground' : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
                      }`}
                    >
                      {label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Below `lg`, every section but the list itself gets a way back to the list. */
export function SettingsBack() {
  const t = useTranslations('nav');
  const pathname = usePathname();
  if (pathname === '/settings') return null;
  return (
    <Link
      href="/settings"
      className="inline-flex items-center gap-1 px-4 pt-4 text-sm text-muted-foreground hover:text-foreground sm:px-6 lg:hidden"
    >
      <ChevronLeft size={16} aria-hidden className="rtl:rotate-180" />
      {t('settings')}
    </Link>
  );
}
