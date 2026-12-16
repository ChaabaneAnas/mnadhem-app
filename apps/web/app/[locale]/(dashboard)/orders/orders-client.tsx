'use client';

import { useCallback, useEffect, useMemo, useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { ExternalLink, Plus, RefreshCw, X } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { toast } from '@/hooks/use-toast';
import { useErrorMessage } from '@/lib/api-error';
import { useRouter } from '@/i18n/navigation';
import { syncStatuses } from './actions';
import { isManual, type Carrier } from '@/lib/carriers';
import { orderStatusRank, ORDER_STATUS_SEQUENCE } from '@/lib/order-status';
import { BulkActionsBar } from './_components/bulk-actions-bar';
import { CancelModal } from './_components/cancel-modal';
import { CreateOrderSheet } from './_components/create-order-sheet';
import { OrdersCardList } from './_components/orders-card-list';
import { OrdersTable } from './_components/orders-table';
import { ShipModal } from './_components/ship-modal';
import { StatusModal } from './_components/status-modal';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { StatusFilterTabs, type StatusFilter } from './_components/status-filter-tabs';
import { useFulfillment } from './_components/use-fulfillment';
import type { Order, OrderDialog, PickerVariant, SortKey, SortState } from './_components/types';

/** Rows rendered per step; "Show more" adds another step. */
const PAGE_SIZE = 100;

/**
 * Orchestrates the orders view: filter, sort, selection, and the modals.
 *
 * Filtering and sorting run client-side because the page already fetches the
 * full list — see orders/page.tsx. Moving either to the server would add a
 * round-trip per tab click for no benefit at this size.
 */
export function OrdersClient({
  orders,
  variants,
  carriers,
  stores,
}: {
  orders: Order[];
  variants: PickerVariant[];
  carriers: Carrier[];
  /** Non-empty only on an office's "All stores": shows the Store column and filter. */
  stores: { id: string; name: string }[];
}) {
  const t = useTranslations('orders');

  const [createOpen, setCreateOpen] = useState(false);
  const [cancellingOrder, setCancellingOrder] = useState<Order | null>(null);
  const [dialog, setDialog] = useState<OrderDialog | null>(null);
  const [filter, setFilter] = useState<StatusFilter>('ALL');
  const [storeFilter, setStoreFilter] = useState<string>('ALL');
  const showStore = stores.length > 0;
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [sort, setSort] = useState<SortState>({ key: 'createdAt', direction: 'desc' });
  const [limit, setLimit] = useState(PAGE_SIZE);

  // A completed action changes statuses, so a stale selection would leave the
  // bulk bar offering actions the rows no longer qualify for.
  const clearSelection = useCallback(() => setSelectedIds(new Set()), []);
  const { run, perform, pending, labelFor, labelLinks, clearLabelLinks } =
    useFulfillment(clearSelection);
  const hasAutomatic = carriers.some((c) => c.enabled && !isManual(c));
  // Colissimo sends no webhooks; this pulls its states now instead of at the next poll.
  const hasColissimo = carriers.some((c) => c.courier === 'COLISSIMO');
  const [syncing, startSyncing] = useTransition();
  const getError = useErrorMessage();
  const router = useRouter();
  // From "Find an order" in the top bar, and the phone tab bar's "+".
  const searchParams = useSearchParams();
  const query = (searchParams.get('q') ?? '').trim().toLocaleLowerCase();
  useEffect(() => {
    if (searchParams.get('new') === '1') {
      setCreateOpen(true);
      // Not router.replace: it races the navigation that brought "new" here and loses.
      window.history.replaceState(null, '', window.location.pathname);
    }
  }, [searchParams]);

  // Carrier updates land in the database without the merchant doing anything
  // (Colissimo polling, Aramex webhooks), so the list re-reads itself. Only the
  // server data is re-fetched: selection, filters and open dialogs are kept.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') router.refresh();
    };
    const timer = setInterval(refresh, 60_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [router]);

  function sync() {
    startSyncing(async () => {
      try {
        const result = await syncStatuses();
        toast({
          variant: result.failed > 0 ? 'warning' : 'success',
          title: t('syncDone', { checked: result.checked, updated: result.updated }),
          description: result.failed > 0 ? t('syncFailed', { count: result.failed }) : undefined,
        });
      } catch (err) {
        toast({ variant: 'destructive', title: getError(err) });
      }
    });
  }

  const counts = useMemo(() => {
    const base = { ALL: orders.length } as Record<StatusFilter, number>;
    for (const status of ORDER_STATUS_SEQUENCE) base[status] = 0;
    for (const order of orders) base[order.status] = (base[order.status] ?? 0) + 1;
    return base;
  }, [orders]);

  const visible = useMemo(() => {
    // Each word or reference part on its own, so "ORD-0006" finds ORD-20261214-0006.
    const terms = query.split(/[\s-]+/).filter(Boolean);
    const filtered = orders.filter(
      (order) =>
        (filter === 'ALL' || order.status === filter) &&
        (storeFilter === 'ALL' || order.tenant.id === storeFilter) &&
        terms.every((term) =>
          [order.reference, order.customerName, order.shipment?.trackingNumber ?? '']
            .some((field) => field.toLocaleLowerCase().includes(term)),
        ),
    );

    const direction = sort.direction === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      switch (sort.key) {
        case 'codAmount':
          return (Number(a.codAmount) - Number(b.codAmount)) * direction;
        case 'customerName':
          // localeCompare so accented names sort correctly in fr/ar.
          return a.customerName.localeCompare(b.customerName) * direction;
        case 'status':
          return (orderStatusRank(a.status) - orderStatusRank(b.status)) * direction;
        case 'createdAt':
        default:
          return (Date.parse(a.createdAt) - Date.parse(b.createdAt)) * direction;
      }
    });
  }, [orders, filter, storeFilter, sort, query]);

  // Table and card list both render every row they get, so cap what reaches the DOM.
  const shown = useMemo(() => visible.slice(0, limit), [visible, limit]);

  const selected = useMemo(
    () => orders.filter((order) => selectedIds.has(order.id)),
    [orders, selectedIds],
  );

  // Stable, so the memoised rows re-render only when their own selection changes.
  const toggle = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  /** Scoped to the rows on screen, so it never selects rows the merchant can't see. */
  function toggleAll() {
    setSelectedIds((prev) => {
      const everyVisibleSelected =
        shown.length > 0 && shown.every((order) => prev.has(order.id));
      const next = new Set(prev);
      for (const order of shown) {
        if (everyVisibleSelected) next.delete(order.id);
        else next.add(order.id);
      }
      return next;
    });
  }

  /** Re-clicking a column flips direction; a new column starts descending. */
  function handleSort(key: SortKey) {
    setSort((prev) =>
      prev.key === key
        ? { key, direction: prev.direction === 'asc' ? 'desc' : 'asc' }
        : { key, direction: 'desc' },
    );
  }

  function changeFilter(next: StatusFilter) {
    setFilter(next);
    setLimit(PAGE_SIZE);
    // Selections do not survive a tab change: carrying hidden rows into a bulk
    // action is the kind of thing a merchant only notices after the fact.
    clearSelection();
  }

  return (
    <>
      <div className="p-4 sm:p-6 lg:p-8">
        <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className="text-xl font-semibold text-foreground">{t('title')}</h1>
            <p className="mt-0.5 text-sm text-muted-foreground">
              {t('count', { count: orders.length })}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {hasColissimo && (
              <Button
                size="sm"
                variant="outline"
                onClick={sync}
                disabled={syncing}
                className="flex items-center gap-1.5 rounded-md text-xs"
              >
                <RefreshCw size={13} className={syncing ? 'animate-spin' : ''} />
                {syncing ? t('syncing') : t('syncStatuses')}
              </Button>
            )}
            <Button
              size="sm"
              onClick={() => setCreateOpen(true)}
              className="flex items-center gap-1.5 rounded-md text-xs font-medium transition-colors"
            >
              <Plus size={13} />
              {t('newOrder')}
            </Button>
          </div>
        </div>

        {orders.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border bg-card p-16 text-center">
            <p className="text-sm font-medium text-foreground">{t('emptyTitle')}</p>
            <p className="mt-1 text-xs text-muted-foreground">{t('emptyDesc')}</p>
            <Button
              size="sm"
              onClick={() => setCreateOpen(true)}
              className="mt-4 inline-flex items-center gap-1.5 rounded-md text-xs font-medium transition-colors"
            >
              <Plus size={13} />
              {t('createFirst')}
            </Button>
          </div>
        ) : (
          <>
            <div className="mb-4 flex flex-wrap items-center gap-3">
              <StatusFilterTabs value={filter} counts={counts} onChange={changeFilter} />
              {query && (
                <span className="inline-flex items-center gap-1 rounded-full border border-border bg-card py-0.5 ps-2.5 pe-1 text-xs text-foreground">
                  {t('searchResults', { query: searchParams.get('q') ?? '' })}
                  <button
                    type="button"
                    onClick={() => router.replace('/orders')}
                    aria-label={t('clearSearch')}
                    className="rounded-full p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <X size={12} aria-hidden />
                  </button>
                </span>
              )}
              {showStore && (
                <Select
                  value={storeFilter}
                  onValueChange={(v) => {
                    setStoreFilter(v);
                    setLimit(PAGE_SIZE);
                    clearSelection();
                  }}
                >
                  <SelectTrigger size="sm" className="w-48" aria-label={t('storeFilter')}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">{t('allStores')}</SelectItem>
                    {stores.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>

            {visible.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border bg-card p-12 text-center">
                <p className="text-sm text-muted-foreground">{query ? t('emptySearch') : t('emptyFiltered')}</p>
              </div>
            ) : (
              <>
                <OrdersTable
                  orders={shown}
                  selectedIds={selectedIds}
                  sort={sort}
                  onToggle={toggle}
                  onToggleAll={toggleAll}
                  onSort={handleSort}
                  onRun={run}
                  onCancel={setCancellingOrder}
                  onOpen={setDialog}
                  hasAutomatic={hasAutomatic}
                  pending={pending}
                  showStore={showStore}
                />
                <OrdersCardList
                  orders={shown}
                  selectedIds={selectedIds}
                  onToggle={toggle}
                  onRun={run}
                  onCancel={setCancellingOrder}
                  onOpen={setDialog}
                  hasAutomatic={hasAutomatic}
                  pending={pending}
                  showStore={showStore}
                />
                {visible.length > shown.length && (
                  <div className="mt-4 flex items-center justify-center gap-3">
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {t('shownOf', { shown: shown.length, total: visible.length })}
                    </p>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setLimit((l) => l + PAGE_SIZE)}
                    >
                      {t('showMore', { count: Math.min(PAGE_SIZE, visible.length - shown.length) })}
                    </Button>
                  </div>
                )}
              </>
            )}
          </>
        )}
        {/* Room for the floating bulk bar, so it never hides the last rows. */}
        {selected.length > 0 && <div aria-hidden className="h-40" />}
      </div>

      <BulkActionsBar
        selected={selected}
        onRun={run}
        onOpen={setDialog}
        hasAutomatic={hasAutomatic}
        onClear={clearSelection}
        pending={pending}
        labelFor={labelFor}
      />

      {cancellingOrder && (
        <CancelModal order={cancellingOrder} onClose={() => setCancellingOrder(null)} />
      )}
      {dialog?.type === 'ship' && (
        <ShipModal
          orders={dialog.orders}
          carriers={carriers}
          perform={perform}
          pending={pending}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog && dialog.type !== 'ship' && (
        <StatusModal
          orders={dialog.orders}
          event={dialog.type}
          perform={perform}
          pending={pending}
          onClose={() => setDialog(null)}
        />
      )}
      {labelLinks.length > 0 && (
        <ResponsiveModal title={t('labelLinksTitle')} onClose={clearLabelLinks}>
          <p className="mb-3 text-xs text-muted-foreground">{t('labelLinksHint')}</p>
          <ul className="divide-y divide-border rounded-md border border-border">
            {labelLinks.map((link) => (
              <li key={link.orderId}>
                <a
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex min-h-11 items-center justify-between gap-3 px-3 text-sm text-foreground hover:bg-muted"
                >
                  <span className="font-mono">{link.reference}</span>
                  <ExternalLink size={14} className="shrink-0 text-muted-foreground" />
                </a>
              </li>
            ))}
          </ul>
        </ResponsiveModal>
      )}
      {createOpen && (
        <CreateOrderSheet variants={variants} onClose={() => setCreateOpen(false)} />
      )}
    </>
  );
}
