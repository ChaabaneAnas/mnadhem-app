'use client';

import { useTransition } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useParams } from 'next/navigation';
import { Languages, LogOut, MoreHorizontal, UserRound } from 'lucide-react';
import { Link, usePathname, useRouter } from '@/i18n/navigation';
import { routing } from '@/i18n/routing';
import { persistLocale } from '@/lib/set-locale';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { signOutAction } from '../account-actions';

export const LOCALE_LABELS: Record<string, string> = { fr: 'Français', ar: 'العربية', en: 'English' };

/** Switches the interface language and remembers it (cookie and account). */
export function useSwitchLocale() {
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const params = useParams();
  const [pending, startTransition] = useTransition();

  function switchTo(next: string) {
    if (next === locale) return;
    startTransition(() => {
      void persistLocale(next);
      // @ts-expect-error -- params typing is route-specific; safe for these static routes.
      router.replace({ pathname, params }, { locale: next });
    });
  }
  return { locale, switchTo, pending };
}

const initials = (text: string) =>
  text
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();

/** Who is signed in, at the foot of the rail; its menu holds language and Sign out. */
export function UserMenu({
  name,
  email,
  role,
  accountLink = true,
}: {
  name: string | null;
  email: string;
  role: string | null;
  /** False in the admin console: the account page belongs to the store app. */
  accountLink?: boolean;
}) {
  const t = useTranslations('nav');
  const { locale, switchTo, pending } = useSwitchLocale();
  const shown = name || email;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="flex w-full items-center gap-3 rounded-md px-2 py-2 text-start outline-none transition-colors hover:bg-sidebar-accent/60 focus-visible:ring-2 focus-visible:ring-sidebar-ring data-[state=open]:bg-sidebar-accent/60">
        <span
          aria-hidden
          className="flex size-8 shrink-0 items-center justify-center rounded-full bg-sidebar-foreground/90 text-[11px] font-semibold text-sidebar"
        >
          {initials(shown)}
        </span>
        <span className="min-w-0 flex-1">
          <span dir="auto" className="block w-fit max-w-full truncate text-sm font-medium text-sidebar-foreground">{shown}</span>
          {role && <span className="block truncate text-xs text-sidebar-foreground/60">{role}</span>}
        </span>
        <MoreHorizontal size={16} className="shrink-0 text-sidebar-foreground/60" aria-hidden />
        <span className="sr-only">{t('accountMenu')}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" sideOffset={6} className="w-(--radix-dropdown-menu-trigger-width) min-w-56">
        <DropdownMenuLabel className="font-normal">
          <span className="block truncate text-xs text-muted-foreground">{email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {accountLink && (
          <DropdownMenuItem asChild>
            <Link href="/settings/account">
              <UserRound size={15} />
              {t('yourAccount')}
            </Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuSub>
          <DropdownMenuSubTrigger disabled={pending} className="gap-2">
            <Languages size={15} />
            {t('language')}
            <span className="ms-auto ps-3 text-xs text-muted-foreground">{LOCALE_LABELS[locale]}</span>
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuRadioGroup value={locale} onValueChange={switchTo}>
              {routing.locales.map((code) => (
                <DropdownMenuRadioItem key={code} value={code} lang={code}>
                  {LOCALE_LABELS[code]}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSeparator />
        <form action={signOutAction}>
          <DropdownMenuItem asChild>
            <button type="submit" className="w-full">
              <LogOut size={15} />
              {t('signOut')}
            </button>
          </DropdownMenuItem>
        </form>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
