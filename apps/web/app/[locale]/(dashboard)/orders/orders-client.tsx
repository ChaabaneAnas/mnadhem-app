'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { ExternalLink, Plus, RefreshCw, X } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { toast } from '@/hooks/use-toast';
import { useErrorMessage } from '@/lib/api-error';
import { useRouter } from '@/i18n/navigation';
import { loadFinishedOrders, syncStatuses } from './actions';
import { isManual, type Carrier } from '@/lib/carriers';
import {
  FINISHED_ORDER_STATUSES,
  needsAttention,
  ORDERS_PAGE,
  orderStatusRank,
  ORDER_STATUS_SEQUENCE,
  canGenerateAwb,
  type OrderStatus,
} from '@/lib/order-status';
import { BulkActionsBar } from './_components/bulk-actions-bar';
import { CancelModal } from './_components/cancel-modal';
import { CreateOrderSheet } from './_components/create-order-sheet';
import { FixAddressModal } from './_components/fix-address-modal';
import { LabelCarrierModal } from './_components/label-carrier-modal';
import { OrdersCardList } from './_components/orders-card-list';
import { OrdersTable } from './_components/orders-table';
import { ShipModal } from './_components/ship-modal';
import { StatusModal } from './_components/status-modal';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ORDERS_PANEL, StatusFilterTabs, type StatusFilter } from './_components/status-filter-tabs';
import { useFulfillment } from './_components/use-fulfillment';
import type { Order, OrderCount, OrderDialog, PickerVariant, SortKey, SortState } from './_components/types';

/** Rows rendered per step; "Show more" adds another step. */
const PAGE_SIZE = 100;

/** Finished orders loaded so far for one tab and store, newest first. */
interface FinishedPage {
  rows: Order[];
  /** The server has no older ones. */
  done: boolean;
}

const isFinished = (status: StatusFilter) => FINISHED_ORDER_STATUSES.includes(status as OrderStatus);

/**
 * Orchestrates the orders view: filter, sort, selection, and the modals.
 *
 * Active orders arrive whole, so their tabs, sorting and bulk selection run
 * client-side with no round-trip. Finished orders only grow: the newest page
 * arrives with the page and older ones load per tab on demand. A search
 * (?q=) arrives already matched by the server, across every status.
 */
// The table shows from `sm` up, the cards below it (see their classes).
const WIDE = '(min-width: 640px)';
const subscribeWide = (onChange: () => void) => {
  const mql = window.matchMedia(WIDE);
  mql.addEventListener('change', onChange);
  return () => mql.removeEventListener('change', onChange);
};
/**
 * Whether the table (true) or the cards (false) are on screen. The server only
 * recognises phones, and draws just their cards; for anything else (null) it
 * draws both and CSS picks. Drawing one halves the work of showing the list.
 */
function useWide(phone: boolean): boolean | null {
  return useSyncExternalStore(subscribeWide, () => window.matchMedia(WIDE).matches, () => (phone ? false : null));
}

export function OrdersClient({
  active,
  finished,
  counts: serverCounts,
  searching,
  variants,
  carriers,
  stores,
  now,
  phone,
}: {
  /** Every active order, or, when searching, the newest matches in any status. */
  active: Order[];
  /** The newest finished orders, any store; empty when searching. */
  finished: Order[];
  counts: OrderCount[];
  searching: boolean;
  variants: PickerVariant[];
  carriers: Carrier[];
  /** Non-empty only on an office's "All stores": shows the Store column and filter. */
  stores: { id: string; name: string }[];
  /** The server's clock at render: time in status agrees between server and browser. */
  now: number;
  /** The request came from a phone's browser. */
  phone: boolean;
}) {
  const t = useTranslations('orders');
  const wide = useWide(phone);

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
  const automatic = carriers.filter((c) => c.enabled && !isManual(c));
  const hasAutomatic = automatic.length > 0;
  /** Orders waiting for the merchant to say which carrier makes their labels. */
  const [choosingFor, setChoosingFor] = useState<string[] | null>(null);
  const startAction: typeof run = (action, orderIds) =>
    action === 'awb' && automatic.length > 1 ? setChoosingFor(orderIds) : run(action, orderIds);
  // These send no webhooks; this pulls their states now instead of at the next poll.
  const canSync = carriers.some((c) => ['COLISSIMO', 'FIRST_DELIVERY', 'X_DELIVERY'].includes(c.courier));
  const [syncing, startSyncing] = useTransition();
  const getError = useErrorMessage();
  const router = useRouter();
  // From "Find an order" in the top bar, and the phone tab bar's "+".
  const searchParams = useSearchParams();
  useEffect(() => {
    if (searchParams.get('new') === '1') {
      setCreateOpen(true);
      // Not router.replace: it races the navigation that brought "new" here and loses.
      window.history.replaceState(null, '', window.location.pathname);
    }
  }, [searchParams]);

  // Carrier updates land in the database without the merchant doing anything
  // (polling, Aramex webhooks). Re-read when they come back to the tab,
  // the moment they are about to act; at most every 30s so quick tab switches
  // stay free. No timer: nobody needs a status within the minute, and rows
  // shifting under the cursor cost more than slightly old data.
  useEffect(() => {
    let last = Date.now();
    const refresh = () => {
      if (document.visibilityState !== 'visible' || Date.now() - last < 30_000) return;
      last = Date.now();
      router.refresh();
    };
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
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

  // Finished orders per tab and store. Reset when the server sends a new first
  // page (after an action or a refresh): older pages may have changed too.
  const firstKey = 'ALL|ALL';
  const [pages, setPages] = useState<Record<string, FinishedPage>>(() => ({
    [firstKey]: { rows: finished, done: finished.length < ORDERS_PAGE },
  }));
  const [seenFinished, setSeenFinished] = useState(finished);
  if (seenFinished !== finished) {
    setSeenFinished(finished);
    setPages({ [firstKey]: { rows: finished, done: finished.length < ORDERS_PAGE } });
  }
  const needsFinished = !searching && (filter === 'ALL' || isFinished(filter));
  const pageKey = `${isFinished(filter) ? filter : 'ALL'}|${storeFilter}`;
  const page = needsFinished ? pages[pageKey] : undefined;
  const [loadingOlder, setLoadingOlder] = useState(false);
  const loading = useRef(new Set<string>());

  const loadPage = useCallback(
    async (key: string, cursor: string | null) => {
      if (loading.current.has(key)) return;
      loading.current.add(key);
      setLoadingOlder(true);
      const [status, store] = key.split('|');
      try {
        const rows = await loadFinishedOrders(
          status === 'ALL' ? null : (status as OrderStatus),
          !store || store === 'ALL' ? null : store,
          cursor,
        );
        setPages((prev) => ({
          ...prev,
          [key]: { rows: [...(cursor ? (prev[key]?.rows ?? []) : []), ...rows], done: rows.length < ORDERS_PAGE },
        }));
      } catch (err) {
        toast({ variant: 'destructive', title: getError(err) });
      } finally {
        loading.current.delete(key);
        setLoadingOlder(false);
      }
    },
    [getError],
  );

  // A finished tab or a store not loaded yet: fetch its first page.
  useEffect(() => {
    if (needsFinished && !pages[pageKey]) void loadPage(pageKey, null);
  }, [needsFinished, pageKey, pages, loadPage]);

  /** Every order on hand, for the selection. */
  const known = useMemo(() => {
    const byId = new Map<string, Order>();
    for (const order of active) byId.set(order.id, order);
    for (const p of Object.values(pages)) for (const order of p.rows) byId.set(order.id, order);
    return byId;
  }, [active, pages]);

  const counts = useMemo(() => {
    const base = { ALL: 0, ATTENTION: 0 } as Record<StatusFilter, number>;
    for (const status of ORDER_STATUS_SEQUENCE) base[status] = 0;
    const add = (status: OrderStatus, n: number) => {
      base[status] = (base[status] ?? 0) + n;
      base.ALL += n;
    };
    // Search results are all there is; otherwise the server counted every order.
    if (searching) for (const order of active) add(order.status, 1);
    else
      for (const c of serverCounts)
        if (storeFilter === 'ALL' || c.storeId === storeFilter) add(c.status, c.count);
    // Active orders are all on hand, so this one is counted here.
    for (const order of active)
      if ((storeFilter === 'ALL' || order.tenant.id === storeFilter) && needsAttention(order, now))
        base.ATTENTION += 1;
    return base;
  }, [searching, active, serverCounts, storeFilter, now]);
  const total = searching ? active.length : serverCounts.reduce((sum, c) => sum + c.count, 0);

  const visible = useMemo(() => {
    const finishedRows = page?.rows ?? [];
    const pool = filter === 'ALL' ? [...active, ...finishedRows] : isFinished(filter) && !searching ? finishedRows : active;
    const filtered = pool.filter(
      (order) =>
        (filter === 'ALL' ||
          (filter === 'ATTENTION' ? needsAttention(order, now) : order.status === filter)) &&
        (storeFilter === 'ALL' || order.tenant.id === storeFilter),
    );

    const direction = sort.direction === 'asc' ? 1 : -1;
    return filtered.sort((a, b) => {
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
  }, [active, page, filter, storeFilter, sort, searching, now]);

  // Table and card list both render every row they get, so cap what reaches the DOM.
  const shown = useMemo(() => visible.slice(0, limit), [visible, limit]);

  const selected = useMemo(
    () => [...selectedIds].flatMap((id) => known.get(id) ?? []),
    [known, selectedIds],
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
              {t('count', { count: total })}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {canSync && (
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

        {total === 0 && !searching ? (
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
              {searching && (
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

            <div id={ORDERS_PANEL} role="tabpanel" aria-label={t('title')}>
              {visible.length === 0 ? (
                <div className="rounded-lg border border-dashed border-border bg-card p-12 text-center">
                  <p className="text-sm text-muted-foreground">
                    {needsFinished && !page
                      ? t('loadingOlder')
                      : searching
                        ? t('emptySearch')
                        : filter === 'ATTENTION'
                          ? t('attentionEmpty')
                          : t('emptyFiltered')}
                  </p>
                </div>
              ) : (
                <>
                  {wide !== false && (
                    <OrdersTable
                      orders={shown}
                      selectedIds={selectedIds}
                      sort={sort}
                      onToggle={toggle}
                      onToggleAll={toggleAll}
                      onSort={handleSort}
                      onRun={startAction}
                      onCancel={setCancellingOrder}
                      onOpen={setDialog}
                      hasAutomatic={hasAutomatic}
                      pending={pending}
                      showStore={showStore}
                      now={now}
                    />
                  )}
                  {wide !== true && (
                    <OrdersCardList
                      orders={shown}
                      selectedIds={selectedIds}
                      onToggle={toggle}
                      onRun={startAction}
                      onCancel={setCancellingOrder}
                      onOpen={setDialog}
                      hasAutomatic={hasAutomatic}
                      pending={pending}
                      showStore={showStore}
                      now={now}
                    />
                  )}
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
                  {visible.length === shown.length && page && !page.done && (
                    <div className="mt-4 flex justify-center">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={loadingOlder}
                        onClick={() => void loadPage(pageKey, page.rows.at(-1)?.id ?? null)}
                      >
                        {loadingOlder ? t('loadingOlder') : t('loadOlder')}
                      </Button>
                    </div>
                  )}
                  {searching && active.length >= ORDERS_PAGE && (
                    <p className="mt-4 text-center text-xs text-muted-foreground">
                      {t('searchCapped', { count: ORDERS_PAGE })}
                    </p>
                  )}
                </>
              )}
            </div>
          </>
        )}
        {/* Room for the floating bulk bar, so it never hides the last rows. */}
        {selected.length > 0 && <div aria-hidden className="h-40" />}
      </div>

      <BulkActionsBar
        selected={selected}
        onRun={startAction}
        onOpen={setDialog}
        hasAutomatic={hasAutomatic}
        onClear={clearSelection}
        pending={pending}
        labelFor={labelFor}
      />

      {cancellingOrder && (
        <CancelModal order={cancellingOrder} onClose={() => setCancellingOrder(null)} />
      )}
      {choosingFor && (
        <LabelCarrierModal
          orderIds={choosingFor}
          count={choosingFor.filter((id) => canGenerateAwb(known.get(id)?.status ?? 'CANCELLED')).length}
          carriers={automatic}
          perform={perform}
          pending={pending}
          onClose={() => setChoosingFor(null)}
        />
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
      {dialog?.type === 'address' && (
        <FixAddressModal order={dialog.order} onClose={() => setDialog(null)} />
      )}
      {(dialog?.type === 'DELIVERED' || dialog?.type === 'RETURNED') && (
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
