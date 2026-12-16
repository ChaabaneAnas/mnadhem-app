'use client';

import { useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Loader2 } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { signUpWithCredentials } from './actions';

export function SignUpForm({ locale, callbackUrl }: { locale: string; callbackUrl?: string }) {
  const t = useTranslations('auth.signUp');
  const tv = useTranslations('validation');

  const schema = useMemo(
    () =>
      z.object({
        name: z.string().trim().min(1, { message: tv('required') }).min(2, { message: tv('minLength', { count: 2 }) }).max(80, { message: tv('maxLength', { count: 80 }) }),
        email: z.string().trim().min(1, { message: tv('required') }).email({
          message: tv('email'),
        }),
        // The placeholder has always promised a minimum; now it is enforced
        // before the account is created rather than not at all.
        password: z.string().min(8, { message: tv('minLength', { count: 8 }) }).max(128, { message: tv('maxLength', { count: 128 }) }),
      }),
    [tv],
  );

  const form = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { name: '', email: '', password: '' },
  });

  const [submitError, setSubmitError] = useState<string | null>(null);

  async function onSubmit(values: z.infer<typeof schema>) {
    setSubmitError(null);
    const result = await signUpWithCredentials({ ...values, locale, callbackUrl });
    if (!result?.error) return;

    // The server's verdict on the submission, reported as such rather than
    // pinned to an input the user may well have typed correctly.
    setSubmitError(
      result.error === 'email_taken' ? t('errorEmailTaken') : t('errorMissingFields'),
    );
  }

  return (
    <Form {...form}>
      {/* POST if submitted before the script loads, so the password never lands in the URL. */}
      <form method="post" onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
        {submitError && (
          <div role="alert" className="animate-in fade-in-0 slide-in-from-top-1 duration-200 rounded-md bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 px-4 py-3 text-sm text-red-700 dark:text-red-400">
            {submitError}
          </div>
        )}

        <FormField
          control={form.control}
          name="name"
          render={({ field }) => (
            <FormItem className="gap-1">
              <FormLabel>{t('fullName')}</FormLabel>
              <FormControl>
                <Input autoComplete="name" placeholder="Ahmed Benali" {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="email"
          render={({ field }) => (
            <FormItem className="gap-1">
              <FormLabel>{t('email')}</FormLabel>
              <FormControl>
                <Input
                  type="email"
                  dir="ltr"
                  autoComplete="email"
                  placeholder="you@example.com"
                  className="rtl:text-right"
                  {...field}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="password"
          render={({ field }) => (
            <FormItem className="gap-1">
              <FormLabel>{t('password')}</FormLabel>
              <FormControl>
                <PasswordInput
                  autoComplete="new-password"
                  placeholder={t('passwordPlaceholder')}
                  {...field}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <Button
          type="submit"
          disabled={form.formState.isSubmitting}
          className="w-full rounded-md text-sm font-medium transition-colors"
        >
          {form.formState.isSubmitting && <Loader2 className="animate-spin" aria-hidden />}
          {form.formState.isSubmitting ? t('submitting') : t('submit')}
        </Button>
      </form>
    </Form>
  );
}
