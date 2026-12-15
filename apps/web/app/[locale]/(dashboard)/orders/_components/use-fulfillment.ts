'use client';

import { useCallback, useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { useErrorMessage } from '@/lib/api-error';
import { toast } from '@/hooks/use-toast';
import {
  generateAwbs as generateAwbsAction,
  printLabels as printLabelsAction,
  requestPickups as requestPickupsAction,
  type FulfillmentResult,
  type LabelLink,
  type SkippedOrder,
} from '../actions';

/**
 * Runs the fulfillment actions and turns their `{ succeeded, skipped }`
 * result into a toast.
 *
 * Reporting the skipped orders is the whole point — spec section 4.D requires
 * the merchant be told how many were left behind and why, rather than silently
 * acting on a subset. The remittance page's bulk action discards the same shape
 * and says nothing, which is the behaviour this deliberately does not copy.
 */

export type FulfillmentAction = 'awb' | 'pickup' | 'print' | 'ship' | 'deliver' | 'return';

/** Runs an action and reports it. Resolves false when the whole request failed. */
export type Perform = (
  action: FulfillmentAction,
  call: () => Promise<FulfillmentResult>,
) => Promise<boolean>;

/**
 * Distinct skip reasons, most common first, so a toast lists "no label yet"
 * once rather than repeating it per order.
 */
function distinctReasons(skipped: SkippedOrder[]): string[] {
  const counts = new Map<string, number>();
  for (const entry of skipped) {
    counts.set(entry.reason, (counts.get(entry.reason) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([reason]) => reason);
}

export function useFulfillment(onDone?: () => void) {
  const t = useTranslations('orders');
  const getError = useErrorMessage();
  const [pending, startTransition] = useTransition();
  const [running, setRunning] = useState<FulfillmentAction | null>(null);
  // Labels that are carrier pages rather than PDFs; the merchant opens each one.
  const [labelLinks, setLabelLinks] = useState<LabelLink[]>([]);

  const report = useCallback(
    (action: FulfillmentAction, result: FulfillmentResult) => {
      const { succeeded, skipped } = result;
      const reasons = distinctReasons(skipped).map(getError).join(' ');

      if (succeeded > 0 && skipped.length === 0) {
        toast({ variant: 'success', title: t(`${action}Done`, { count: succeeded }) });
        return;
      }

      if (succeeded > 0) {
        toast({
          variant: 'warning',
          title: t(`${action}Partial`, {
            done: succeeded,
            ready: succeeded,
            skipped: skipped.length,
          }),
          description: reasons,
        });
        return;
      }

      // Nothing succeeded: the reasons are the message, not a footnote.
      toast({ variant: 'destructive', title: t(`${action}None`), description: reasons });
    },
    [getError, t],
  );

  /** Hands the merged PDF to the browser as a download. */
  const downloadPdf = useCallback(
    (pdfBase64: string) => {
      const bytes = Uint8Array.from(atob(pdfBase64), (c) => c.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));

      const link = document.createElement('a');
      link.href = url;
      link.download = `${t('labelFileName')}-${new Date().toISOString().slice(0, 10)}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();

      // Revoked on the next tick; revoking synchronously can cancel the download.
      setTimeout(() => URL.revokeObjectURL(url), 0);
    },
    [t],
  );

  const perform: Perform = useCallback(
    (action, call) =>
      new Promise((resolve) => {
        setRunning(action);

        startTransition(async () => {
          try {
            report(action, await call());
            onDone?.();
            resolve(true);
          } catch (err) {
            // A thrown error is a whole-action failure (no default carrier, auth,
            // network) rather than a per-order skip.
            toast({ variant: 'destructive', title: getError(err) });
            resolve(false);
          } finally {
            setRunning(null);
          }
        });
      }),
    [getError, onDone, report],
  );

  /** The actions that need no dialog: labels, printing and pickups. */
  const run = useCallback(
    (action: 'awb' | 'pickup' | 'print', orderIds: string[]) => {
      if (orderIds.length === 0) return;

      void perform(action, async () => {
        if (action === 'awb') return generateAwbsAction(orderIds);
        if (action === 'pickup') return requestPickupsAction(orderIds);
        const result = await printLabelsAction(orderIds);
        if (result.pdfBase64) downloadPdf(result.pdfBase64);
        if (result.labelLinks.length > 0) setLabelLinks(result.labelLinks);
        return result;
      });
    },
    [downloadPdf, perform],
  );

  return {
    run,
    perform,
    pending,
    running,
    labelLinks,
    clearLabelLinks: () => setLabelLinks([]),
    /** Label for a button while its own action is in flight. */
    labelFor: (action: 'awb' | 'pickup' | 'print', idle: string) =>
      running === action
        ? action === 'awb'
          ? t('generating')
          : action === 'pickup'
            ? t('requesting')
            : t('printing')
        : idle,
  };
}
