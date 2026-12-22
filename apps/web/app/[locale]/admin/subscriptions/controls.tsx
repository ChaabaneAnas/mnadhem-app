'use client';

import { useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { usePathname, useRouter } from '@/i18n/navigation';
import { PLANS, VIEWS } from '../_lib';

const ANY = 'any';

/** Changes some URL parameters and goes back to the first page; `undefined` removes one. */
function useSetParams() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  return (change: Record<string, string | undefined>) => {
    const next = new URLSearchParams(params.toString());
    next.delete('page');
    for (const [k, v] of Object.entries(change)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    const query = next.toString();
    router.push(query ? `${pathname}?${query}` : pathname);
  };
}

export function ViewTabs({ view, counts }: { view: string; counts: Record<string, number> }) {
  const t = useTranslations('admin.subscriptions');
  const setParams = useSetParams();
  return (
    // min-w-0: inside a flex column the strip would otherwise grow past the screen instead of scrolling.
    <Tabs className="w-full min-w-0" value={view} onValueChange={(v) => setParams({ view: v === 'all' ? undefined : v, ws: undefined })}>
      <TabsList aria-label={t('views')}>
        {VIEWS.map((v) => (
          <TabsTrigger key={v} value={v} aria-controls="subscriptions-panel">
            {t(`view.${v}`)}
            <span className="tabular-nums">{counts[v] ?? 0}</span>
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}

export function Filters({ q, plan, kind }: { q?: string; plan?: string; kind?: string }) {
  const t = useTranslations('admin.subscriptions');
  const ta = useTranslations('admin');
  const tb = useTranslations('billing');
  const setParams = useSetParams();
  const [text, setText] = useState(q ?? '');

  return (
    <div className="flex flex-wrap items-end gap-2">
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          setParams({ q: text.trim() || undefined });
        }}
        className="flex min-w-0 flex-[1_1_240px] items-end gap-2 sm:max-w-sm"
      >
        <div className="min-w-0 flex-1 space-y-1.5">
          <Label htmlFor="sub-q">{t('search')}</Label>
          <Input id="sub-q" type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={t('searchPlaceholder')} />
        </div>
        <Button type="submit" variant="outline" size="icon" aria-label={t('search')}>
          <Search aria-hidden />
        </Button>
      </form>
      <div className="space-y-1.5">
        <Label htmlFor="sub-plan">{t('plan')}</Label>
        <Select value={plan ?? ANY} onValueChange={(v) => setParams({ plan: v === ANY ? undefined : v })}>
          <SelectTrigger id="sub-plan" className="min-w-32">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ANY}>{t('any')}</SelectItem>
            {PLANS.map((p) => (
              <SelectItem key={p} value={p}>{tb(`plan.${p}`)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="sub-kind">{t('kind')}</Label>
        <Select value={kind ?? ANY} onValueChange={(v) => setParams({ kind: v === ANY ? undefined : v })}>
          <SelectTrigger id="sub-kind" className="min-w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ANY}>{t('anyKind')}</SelectItem>
            <SelectItem value="MERCHANT">{ta('kind.MERCHANT')}</SelectItem>
            <SelectItem value="FULFILLMENT">{ta('kind.FULFILLMENT')}</SelectItem>
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}
