'use client';

import { useTransition } from 'react';
import { unstable_rethrow } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from '@/hooks/use-toast';
import { useErrorMessage } from '@/lib/api-error';
import { exportSubscriptions } from '../actions';

/** Every row matching the current filters, as a CSV file the browser saves. */
export function ExportButton({ query }: { query: string }) {
  const t = useTranslations('admin.subscriptions');
  const getError = useErrorMessage();
  const [busy, start] = useTransition();

  function run() {
    start(async () => {
      try {
        const { rows } = await exportSubscriptions(query);
        const head = ['name', 'slug', 'kind', 'plan', 'state', 'paid_until', 'orders_this_month', 'orders_allowed', 'lifetime_tnd', 'last_method', 'phone'];
        const cell = (v: unknown) => {
          const s = v === null || v === undefined ? '' : String(v);
          // Quote every cell; a leading = + - @ is neutralised so a spreadsheet never runs it as a formula.
          return `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
        };
        const lines = rows.map((r) =>
          [r.name, r.slug, r.kind, r.plan, r.lifecycle, r.paidUntil.slice(0, 10), r.ordersThisMonth, r.ordersAllowed, r.lifetimeMillimes / 1000, r.lastMethod, r.phone].map(cell).join(','),
        );
        const blob = new Blob([`\uFEFF${head.join(',')}\n${lines.join('\n')}\n`], { type: 'text/csv;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `subscriptions-${new Date().toISOString().slice(0, 10)}.csv`;
        a.click();
        URL.revokeObjectURL(a.href);
      } catch (err) {
        // An expired console pass redirects to the code page: not an error to show.
        unstable_rethrow(err);
        toast({ variant: 'destructive', title: getError(err) });
      }
    });
  }

  return (
    <Button variant="outline" size="sm" onClick={run} disabled={busy}>
      <Download size={14} aria-hidden />
      {t('export')}
    </Button>
  );
}
