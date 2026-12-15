'use client';

import { useTranslations } from 'next-intl';
import { Link, usePathname } from '@/i18n/navigation';

/** Settings sections as links, so each has its own URL and the back button works. */
export function SettingsTabs({ office, manager }: { office: boolean; manager: boolean }) {
  const t = useTranslations('settings.tabs');
  const pathname = usePathname();
  const tabs = [
    { href: '/settings', label: office ? t('office') : t('store') },
    ...(office ? [{ href: '/settings/stores', label: t('stores') }] : []),
    ...(manager ? [{ href: '/settings/team', label: t('team') }] : []),
  ];
  if (tabs.length === 1) return null;

  return (
    <nav aria-label={t('label')} className="border-b border-border px-4 sm:px-6 lg:px-8">
      <ul className="flex gap-4">
        {tabs.map(({ href, label }) => {
          const active = pathname === href;
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={active ? 'page' : undefined}
                className={`inline-block border-b-2 py-3 text-sm transition-colors ${
                  active
                    ? 'border-accent font-medium text-foreground'
                    : 'border-transparent text-muted-foreground hover:text-foreground'
                }`}
              >
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
