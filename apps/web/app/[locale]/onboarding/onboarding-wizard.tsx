'use client';

import { useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useForm, type UseFormReturn } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ChevronLeft, MessageCircle, Globe, Warehouse, Loader2 } from 'lucide-react';
import { BrandHeading } from '@/components/logo';
import { createManualStore, createOffice, createStorefrontStore } from './actions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

type Track = 'MANUAL' | 'SHOPIFY' | 'OFFICE' | null;

/**
 * The server action normalises the slug (lowercases it and rewrites anything
 * outside `[a-z0-9-]` to a hyphen), so anything non-empty is acceptable here —
 * validating the stricter shape would reject input the server would have fixed.
 */
function useStoreSchema() {
  const tv = useTranslations('validation');

  return useMemo(
    () =>
      z.object({
        storeName: z.string().trim().min(1, { message: tv('required') }),
        storeSlug: z.string().trim().min(1, { message: tv('required') }),
        platform: z.string(),
      }),
    [tv],
  );
}

type StoreFormValues = z.infer<ReturnType<typeof useStoreSchema>>;

/**
 * An error the server redirected back with — a slug taken between validating
 * and saving, say. It is the server's verdict on the submission, so it is shown
 * as one rather than attributed to an input the user may have typed correctly.
 */
function SetupError({ initialError }: { initialError?: string }) {
  const t = useTranslations('onboarding');
  const tc = useTranslations('common');

  if (!initialError) return null;

  return (
    <div role="alert" className="mb-4 rounded-md bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 px-4 py-3 text-sm text-red-700 dark:text-red-400">
      {t.has(`errors.${initialError}`) ? t(`errors.${initialError}`) : tc('somethingWrong')}
    </div>
  );
}

/** Same rewrite the server applies, plus accents dropped: "Boutique Démo" -> "boutique-demo". */
function slugify(name: string) {
  return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

/** Name and slug of the store, or of the office when `office` is set. */
function StoreFields({ form, office = false }: { form: UseFormReturn<StoreFormValues>; office?: boolean }) {
  const t = useTranslations('onboarding');
  const k = (key: 'storeName' | 'storeNamePlaceholder' | 'storeSlug' | 'storeSlugPlaceholder') =>
    office ? t(key.replace('store', 'office') as never) : t(key);

  return (
    <>
      <FormField
        control={form.control}
        name="storeName"
        render={({ field }) => (
          <FormItem className="gap-1.5">
            <FormLabel>{k('storeName')}</FormLabel>
            <FormControl>
              <Input
                autoFocus
                placeholder={k('storeNamePlaceholder')}
                {...field}
                onChange={(e) => {
                  field.onChange(e);
                  // An Arabic name has no Latin letters to borrow, so the slug is left to the user.
                  // After a slug_taken redirect the slug comes back filled in; leave it for the user to change.
                  if (!form.getFieldState('storeSlug').isDirty && !form.formState.defaultValues?.storeSlug) form.setValue('storeSlug', slugify(e.target.value));
                }}
              />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />

      <FormField
        control={form.control}
        name="storeSlug"
        render={({ field }) => (
          <FormItem className="gap-1.5">
            <FormLabel>{k('storeSlug')}</FormLabel>
            <FormControl>
              <Input dir="ltr" placeholder={k('storeSlugPlaceholder')} className="font-mono text-sm rtl:text-right" {...field} />
            </FormControl>
            <FormDescription className="text-xs">{t('slugHint')}</FormDescription>
            <FormMessage />
          </FormItem>
        )}
      />
    </>
  );
}

function TrackSelector({ onSelect }: { onSelect: (t: Track) => void }) {
  const t = useTranslations('onboarding');
  return (
    <div className="w-full max-w-lg">
      <BrandHeading subtitle={t('welcome')} />

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {/* User B — Social / DM */}
        <Button
          type="button"
          variant="outline"
          onClick={() => onSelect('MANUAL')}
          className="h-auto flex flex-col items-start justify-start gap-4 rounded-xl border-border bg-card p-6 text-start whitespace-normal transition-colors hover:border-ring hover:bg-card"
        >
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-secondary">
            <MessageCircle size={20} className="text-muted-foreground" strokeWidth={1.75} />
          </div>
          <div>
            <p className="text-sm font-semibold text-foreground">{t('manualTitle')}</p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{t('manualDesc')}</p>
          </div>
          <span className="inline-flex items-center rounded-full bg-green-50 dark:bg-green-950/40 px-2 py-0.5 text-xs font-medium text-green-800 dark:text-green-400 border border-green-200 dark:border-green-900/60">
            {t('manualBadge')}
          </span>
        </Button>

        {/* User A — Storefront */}
        <Button
          type="button"
          variant="outline"
          onClick={() => onSelect('SHOPIFY')}
          className="h-auto flex flex-col items-start justify-start gap-4 rounded-xl border-border bg-card p-6 text-start whitespace-normal transition-colors hover:border-ring hover:bg-card"
        >
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-secondary">
            <Globe size={20} className="text-muted-foreground" strokeWidth={1.75} />
          </div>
          <div>
            <p className="text-sm font-semibold text-foreground">{t('storefrontTitle')}</p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {t('storefrontDesc')}
            </p>
          </div>
          <span className="inline-flex items-center rounded-full bg-secondary px-2 py-0.5 text-xs font-medium text-muted-foreground border border-border">
            {t('storefrontBadge')}
          </span>
        </Button>
      </div>

      {/* Offices hold several merchants' stock: a different account, not a third way to take orders. */}
      <Button
        type="button"
        variant="outline"
        onClick={() => onSelect('OFFICE')}
        className="mt-4 h-auto w-full flex items-center justify-start gap-4 rounded-xl border-border bg-card p-5 text-start whitespace-normal transition-colors hover:border-ring hover:bg-card"
      >
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-secondary">
          <Warehouse size={20} className="text-muted-foreground" strokeWidth={1.75} />
        </div>
        <div>
          <p className="text-sm font-semibold text-foreground">{t('officeTitle')}</p>
          <p className="mt-1 text-xs leading-relaxed text-pretty text-muted-foreground">{t('officeDesc')}</p>
        </div>
      </Button>
    </div>
  );
}

function BackButton({ onBack }: { onBack: () => void }) {
  const t = useTranslations('common');
  return (
    <Button
      type="button"
      variant="link"
      onClick={onBack}
      className="mb-6 flex items-center gap-1 p-0 h-auto text-sm text-muted-foreground hover:text-foreground hover:no-underline transition-colors"
    >
      <ChevronLeft size={15} className="rtl:rotate-180" />
      {t('back')}
    </Button>
  );
}

/** The actions still take `FormData`, so validated values are packed back into one. */
function toFormData(values: StoreFormValues, withPlatform: boolean): FormData {
  const data = new FormData();
  data.set('storeName', values.storeName);
  data.set('storeSlug', values.storeSlug);
  if (withPlatform) data.set('platform', values.platform);
  return data;
}

function ManualSetupForm({
  onBack,
  initialError,
  defaultName,
  defaultSlug,
}: {
  onBack: () => void;
  initialError?: string;
  defaultName?: string;
  defaultSlug?: string;
}) {
  const t = useTranslations('onboarding');
  const schema = useStoreSchema();
  const form = useForm<StoreFormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      storeName: defaultName ?? '',
      storeSlug: defaultSlug ?? '',
      platform: 'SHOPIFY',
    },
  });

  return (
    <div className="w-full max-w-sm">
      <BackButton onBack={onBack} />

      <div className="mb-8">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          {t('createStoreTitle')}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">{t('createStoreDesc')}</p>
      </div>

      <div className="rounded-lg border border-border bg-card p-6">
        <SetupError initialError={initialError} />
        <Form {...form}>
          <form
            onSubmit={form.handleSubmit((values) => createManualStore(toFormData(values, false)))}
            className="space-y-4"
          >
            <StoreFields form={form} />
            <Button
              type="submit"
              disabled={form.formState.isSubmitting}
              className="w-full rounded-md text-sm font-medium transition-colors"
            >
              {form.formState.isSubmitting && <Loader2 className="animate-spin" aria-hidden />}
              {form.formState.isSubmitting ? t('creating') : t('createStore')}
            </Button>
          </form>
        </Form>
      </div>
    </div>
  );
}

function OfficeSetupForm({
  onBack,
  initialError,
  defaultName,
  defaultSlug,
}: {
  onBack: () => void;
  initialError?: string;
  defaultName?: string;
  defaultSlug?: string;
}) {
  const t = useTranslations('onboarding');
  const schema = useStoreSchema();
  const form = useForm<StoreFormValues>({
    resolver: zodResolver(schema),
    defaultValues: { storeName: defaultName ?? '', storeSlug: defaultSlug ?? '', platform: 'SHOPIFY' },
  });

  return (
    <div className="w-full max-w-sm">
      <BackButton onBack={onBack} />

      <div className="mb-8">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">{t('createOfficeTitle')}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t('createOfficeDesc')}</p>
      </div>

      <div className="rounded-lg border border-border bg-card p-6">
        <SetupError initialError={initialError} />
        <Form {...form}>
          <form
            onSubmit={form.handleSubmit((values) => createOffice(toFormData(values, false)))}
            className="space-y-4"
          >
            <StoreFields form={form} office />
            <Button
              type="submit"
              disabled={form.formState.isSubmitting}
              className="w-full rounded-md text-sm font-medium transition-colors"
            >
              {form.formState.isSubmitting && <Loader2 className="animate-spin" aria-hidden />}
              {form.formState.isSubmitting ? t('creating') : t('createOffice')}
            </Button>
          </form>
        </Form>
      </div>
    </div>
  );
}

function StorefrontSetupForm({
  onBack,
  initialError,
  defaultName,
  defaultSlug,
}: {
  onBack: () => void;
  initialError?: string;
  defaultName?: string;
  defaultSlug?: string;
}) {
  const t = useTranslations('onboarding');
  const tc = useTranslations('common');
  const schema = useStoreSchema();
  const form = useForm<StoreFormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      storeName: defaultName ?? '',
      storeSlug: defaultSlug ?? '',
      platform: 'SHOPIFY',
    },
  });

  return (
    <div className="w-full max-w-sm">
      <BackButton onBack={onBack} />

      <div className="mb-8">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          {t('setupStoreTitle')}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">{t('setupStoreDesc')}</p>
      </div>

      <div className="space-y-4">
        <div className="rounded-lg border border-border bg-card p-6">
          <SetupError initialError={initialError} />
          <Form {...form}>
            <form
              onSubmit={form.handleSubmit((values) =>
                createStorefrontStore(toFormData(values, true)),
              )}
              className="space-y-4"
            >
              <StoreFields form={form} />

              <FormField
                control={form.control}
                name="platform"
                render={({ field }) => (
                  <FormItem className="gap-1.5">
                    <FormLabel>{t('platform')}</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder={t('selectPlatform')} />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="SHOPIFY">Shopify</SelectItem>
                        <SelectItem value="WOOCOMMERCE">WooCommerce</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {/* Integration coming-soon card */}
              <div className="rounded-lg border border-border bg-muted p-4">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <p className="text-xs font-semibold text-foreground">{t('syncTitle')}</p>
                  <span className="shrink-0 inline-flex items-center rounded-full bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 px-2 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-400">
                    {tc('comingSoon')}
                  </span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{t('syncDesc')}</p>
              </div>

              <Button
                type="submit"
                disabled={form.formState.isSubmitting}
                className="w-full rounded-md text-sm font-medium transition-colors"
              >
                {form.formState.isSubmitting && <Loader2 className="animate-spin" aria-hidden />}
                {form.formState.isSubmitting ? t('creating') : t('continueToDashboard')}
              </Button>
            </form>
          </Form>
        </div>
      </div>
    </div>
  );
}

export function OnboardingWizard({
  initialError,
  initialTrack,
  defaultStoreName,
  defaultStoreSlug,
}: {
  initialError?: string;
  initialTrack?: 'MANUAL' | 'STOREFRONT' | 'OFFICE';
  defaultStoreName?: string;
  defaultStoreSlug?: string;
}) {
  // After an error redirect, resume on the setup form the user was on.
  const [track, setTrack] = useState<Track>(
    initialTrack === 'MANUAL'
      ? 'MANUAL'
      : initialTrack === 'STOREFRONT'
        ? 'SHOPIFY'
        : initialTrack === 'OFFICE'
          ? 'OFFICE'
          : null,
  );

  // Animate moves between steps only; arriving on the page (or back from an error) shows the step at once.
  const moved = useRef(false);
  const go = (next: Track) => {
    moved.current = true;
    setTrack(next);
  };

  return (
    <div
      key={track ?? 'pick'}
      className={`flex w-full justify-center ${moved.current ? 'animate-in fade-in-0 slide-in-from-bottom-2 duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]' : ''}`}
    >
      <Step track={track} setTrack={go} initialError={initialError} defaultStoreName={defaultStoreName} defaultStoreSlug={defaultStoreSlug} />
    </div>
  );
}

function Step({
  track,
  setTrack,
  initialError,
  defaultStoreName,
  defaultStoreSlug,
}: {
  track: Track;
  setTrack: (t: Track) => void;
  initialError?: string;
  defaultStoreName?: string;
  defaultStoreSlug?: string;
}) {
  if (track === 'OFFICE') {
    return (
      <OfficeSetupForm
        onBack={() => setTrack(null)}
        initialError={initialError}
        defaultName={defaultStoreName}
        defaultSlug={defaultStoreSlug}
      />
    );
  }

  if (track === null) {
    return <TrackSelector onSelect={setTrack} />;
  }

  if (track === 'MANUAL') {
    return (
      <ManualSetupForm
        onBack={() => setTrack(null)}
        initialError={initialError}
        defaultName={defaultStoreName}
        defaultSlug={defaultStoreSlug}
      />
    );
  }

  return (
    <StorefrontSetupForm
      onBack={() => setTrack(null)}
      initialError={initialError}
      defaultName={defaultStoreName}
      defaultSlug={defaultStoreSlug}
    />
  );
}
