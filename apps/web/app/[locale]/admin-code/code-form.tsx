'use client';

import { useActionState } from 'react';
import { useTranslations } from 'next-intl';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useErrorMessage } from '@/lib/api-error';
import { submitAdminCode } from './actions';

export function CodeForm() {
  const t = useTranslations('admin.code');
  const errorMessage = useErrorMessage();
  const [error, submit, pending] = useActionState(submitAdminCode, null);

  return (
    <form action={submit} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="code">{t('label')}</Label>
        <Input
          id="code"
          name="code"
          dir="ltr"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={7}
          required
          autoFocus
          aria-invalid={Boolean(error)}
          aria-describedby={error ? 'code-error' : undefined}
          className="text-center font-medium tracking-[0.3em] tabular-nums"
        />
        {error && (
          <p id="code-error" role="alert" className="text-sm text-destructive">
            {errorMessage(error)}
          </p>
        )}
      </div>
      <Button type="submit" disabled={pending} className="w-full">
        {pending && <Loader2 className="animate-spin" aria-hidden />}
        {t('submit')}
      </Button>
    </form>
  );
}
