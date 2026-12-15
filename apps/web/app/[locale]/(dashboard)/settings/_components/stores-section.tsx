'use client';

import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from '@/hooks/use-toast';
import { useErrorMessage } from '@/lib/api-error';
import { createStore, setStoreArchived, type StoreRow } from '../actions';

const toSlug = (v: string) => v.toLowerCase().trim().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');

/** An office's client stores: add one, archive one it no longer serves. */
export function StoresSection({ stores }: { stores: StoreRow[] }) {
  const t = useTranslations('settings.stores');
  const errorMessage = useErrorMessage();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugEdited, setSlugEdited] = useState(false);

  const run = (work: () => Promise<void>, done: string) =>
    startTransition(async () => {
      try {
        await work();
        toast({ variant: 'success', title: done });
        router.refresh();
      } catch (err) {
        toast({ variant: 'destructive', title: errorMessage(err) });
      }
    });

  function add(e: React.FormEvent) {
    e.preventDefault();
    run(async () => {
      await createStore({ name: name.trim(), slug });
      setName('');
      setSlug('');
      setSlugEdited(false);
    }, t('added'));
  }

  const active = stores.filter((s) => !s.archivedAt);
  const archived = stores.filter((s) => s.archivedAt);

  const row = (s: StoreRow) => (
    <li key={s.id} className="flex items-center gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-foreground">{s.name}</p>
        <p className="truncate font-mono text-xs text-muted-foreground">{s.slug}</p>
      </div>
      <Button
        size="sm"
        variant="outline"
        disabled={pending}
        onClick={() => run(() => setStoreArchived(s.id, !s.archivedAt), s.archivedAt ? t('restored') : t('archived'))}
      >
        {s.archivedAt ? t('restore') : t('archive')}
      </Button>
    </li>
  );

  return (
    <div className="space-y-6">
      <form onSubmit={add} className="space-y-4 rounded-lg border border-border bg-card p-6">
        <h2 className="text-sm font-semibold text-foreground">{t('addTitle')}</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <Label htmlFor="store-name">{t('name')}</Label>
            <Input
              id="store-name"
              value={name}
              required
              minLength={2}
              onChange={(e) => {
                setName(e.target.value);
                if (!slugEdited) setSlug(toSlug(e.target.value));
              }}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="store-slug">{t('slug')}</Label>
            <Input
              id="store-slug"
              value={slug}
              required
              pattern="[a-z0-9\-]+"
              className="font-mono"
              onChange={(e) => {
                setSlugEdited(true);
                setSlug(toSlug(e.target.value));
              }}
            />
          </div>
        </div>
        <Button type="submit" size="sm" disabled={pending || name.trim().length < 2 || !slug}>
          {t('add')}
        </Button>
      </form>

      <section aria-labelledby="active-stores">
        <h2 id="active-stores" className="mb-2 text-sm font-semibold text-foreground">
          {t('activeTitle', { count: active.length })}
        </h2>
        {active.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
            {t('empty')}
          </p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border bg-card">{active.map(row)}</ul>
        )}
      </section>

      {archived.length > 0 && (
        <section aria-labelledby="archived-stores">
          <h2 id="archived-stores" className="mb-1 text-sm font-semibold text-foreground">
            {t('archivedTitle')}
          </h2>
          <p className="mb-2 text-xs text-muted-foreground">{t('archivedHint')}</p>
          <ul className="divide-y divide-border rounded-lg border border-border bg-card">{archived.map(row)}</ul>
        </section>
      )}
    </div>
  );
}
