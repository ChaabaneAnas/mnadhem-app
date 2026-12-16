'use client';

import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useRouter } from '@/i18n/navigation';
import { routing } from '@/i18n/routing';
import { toast } from '@/hooks/use-toast';
import { useErrorMessage } from '@/lib/api-error';
import { LOCALE_LABELS, useSwitchLocale } from '../../_components/user-menu';
import { updateAccountName } from '../../account-actions';

/** The signed-in person's own details; the same in every store. */
export function AccountForm({ name: initialName, email }: { name: string; email: string }) {
  const t = useTranslations('settings.account');
  const tc = useTranslations('common');
  const getError = useErrorMessage();
  const { locale, switchTo, pending: switching } = useSwitchLocale();
  const [name, setName] = useState(initialName);
  const [saving, startSaving] = useTransition();
  const router = useRouter();

  function save(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    startSaving(async () => {
      try {
        await updateAccountName(name);
        // The action's own re-render still reads the old session cookie, so the
        // rail kept the old name; this render reads the updated one.
        router.refresh();
        toast({ variant: 'success', title: t('saved') });
      } catch (err) {
        toast({ variant: 'destructive', title: getError(err) });
      }
    });
  }

  return (
    <div className="max-w-2xl p-4 sm:p-6 lg:p-8">
      <div className="mb-6">
        <h1 className="text-xl font-semibold text-foreground">{t('title')}</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">{t('subtitle')}</p>
      </div>
      <form onSubmit={save} className="space-y-4 rounded-lg border border-border bg-card p-6">
        <div className="grid gap-1.5">
          <Label htmlFor="account-name">{t('name')}</Label>
          <Input id="account-name" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={80} autoComplete="name" className="text-sm" />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="account-email">{t('email')}</Label>
          <Input id="account-email" value={email} readOnly disabled dir="ltr" className="text-sm rtl:text-right" />
          <p className="text-xs text-muted-foreground">{t('emailHint')}</p>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="account-language">{t('language')}</Label>
          <Select value={locale} onValueChange={switchTo} disabled={switching}>
            <SelectTrigger id="account-language" className="w-full text-sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {routing.locales.map((code) => (
                <SelectItem key={code} value={code} lang={code}>
                  {LOCALE_LABELS[code]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Button type="submit" size="sm" disabled={saving || name.trim() === initialName} className="rounded-md text-xs font-medium">
          {saving ? tc('saving') : tc('saveChanges')}
        </Button>
      </form>
    </div>
  );
}
