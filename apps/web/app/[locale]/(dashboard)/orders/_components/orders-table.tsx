'use client';

import { memo } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Checkbox } from '@/components/ui/checkbox';
import { formatDateTime, formatShortDate, formatTND } from '@/lib/format';
import { Link } from '@/i18n/navigation';
import { ItemsSummary, OrderSignals, OrderStatusCell, PhoneLinks } from './order-cells';
import { OrderRowActions } from './order-row-actions';
import type { Order, OrderDialog, SortKey, SortState } from './types';

/** Sortable headers, in column order. Reference and Wilaya stay static. */
const SORTABLE: { key: SortKey; label: string }[] = [
  { key: 'customerName', label: 'colCustomer' },
  { key: 'codAmount', label: 'colCodAmount' },
  { key: 'status', label: 'colStatus' },
  { key: 'createdAt', label: 'colDate' },
];

function SortIcon({ active, direction }: { active: boolean; direction: 'asc' | 'desc' }) {
  // Vertical arrows carry no reading direction, so they need no RTL flip.
  if (!active) return <ChevronsUpDown size={12} />;
  return direction === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />;
}

export function OrdersTable({
  orders,
  selectedIds,
  sort,
  onToggle,
  onToggleAll,
  onSort,
  onRun,
  onCancel,
  onOpen,
  hasAutomatic,
  pending,
  showStore = false,
  now,
}: {
  orders: Order[];
  selectedIds: Set<string>;
  sort: SortState;
  onToggle: (id: string) => void;
  onToggleAll: () => void;
  onSort: (key: SortKey) => void;
  onRun: (action: 'awb' | 'pickup' | 'print', orderIds: string[]) => void;
  onCancel: (order: Order) => void;
  onOpen: (dialog: OrderDialog) => void;
  hasAutomatic: boolean;
  pending: boolean;
  /** An office's "All stores": the store comes first after the reference. */
  showStore?: boolean;
  /** The server's clock at render, for time in status. */
  now: number;
}) {
  const t = useTranslations('orders');

  const selectedHere = orders.filter((o) => selectedIds.has(o.id)).length;
  // Only the rows currently visible count — select-all follows the active
  // filter, so switching tabs never silently widens what the bulk bar acts on.
  const allSelected = orders.length > 0 && selectedHere === orders.length;
  const headerState = allSelected ? true : selectedHere > 0 ? 'indeterminate' : false;

  return (
    <div className="hidden overflow-x-auto rounded-lg border border-border bg-card sm:block">
      <Table className="text-sm [&_th]:whitespace-normal">
        <TableHeader>
          <TableRow className="border-b border-border bg-muted hover:bg-muted">
            <TableHead className="h-auto w-10 px-3 py-3">
              <Checkbox
                checked={headerState}
                onCheckedChange={onToggleAll}
                aria-label={t('selectAll')}
              />
            </TableHead>

            <TableHead className="h-auto px-3 py-3">
              {t('colReference')}
            </TableHead>
            {showStore && <TableHead className="h-auto px-3 py-3">{t('colStore')}</TableHead>}

            {SORTABLE.slice(0, 2).map((column, i) => [
              i === 1 && (
                <TableHead key="items" className="h-auto px-3 py-3">
                  {t('items')}
                </TableHead>
              ),
              <SortableHead
                key={column.key}
                column={column}
                sort={sort}
                onSort={onSort}
                label={t(column.label)}
                hint={t('sortBy', { column: t(column.label) })}
              />,
            ])}

            <TableHead className="h-auto px-3 py-3">
              {t('colWilaya')}
            </TableHead>

            {SORTABLE.slice(2).map((column, i) => [
              i === 1 && (
                <TableHead key="signals" className="h-auto px-3 py-3">
                  {t('colSignals')}
                </TableHead>
              ),
              <SortableHead
                key={column.key}
                column={column}
                sort={sort}
                onSort={onSort}
                label={t(column.label)}
                hint={t('sortBy', { column: t(column.label) })}
              />,
            ])}

            {/* Pinned to the row end so the menu stays reachable when the table scrolls. */}
            <TableHead className="sticky end-0 h-auto w-12 border-s border-border bg-muted px-2 py-3">
              <span className="sr-only">{t('colActions')}</span>
            </TableHead>
          </TableRow>
        </TableHeader>

        <TableBody>
          {orders.map((order) => (
            <OrderTableRow
              key={order.id}
              order={order}
              selected={selectedIds.has(order.id)}
              onToggle={onToggle}
              onRun={onRun}
              onCancel={onCancel}
              onOpen={onOpen}
              hasAutomatic={hasAutomatic}
              pending={pending}
              showStore={showStore}
              now={now}
            />
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/** One row, memoised: ticking a checkbox re-renders only that row, not all of them. */
const OrderTableRow = memo(function OrderTableRow({
  order,
  selected,
  onToggle,
  onRun,
  onCancel,
  onOpen,
  hasAutomatic,
  pending,
  showStore,
  now,
}: {
  order: Order;
  selected: boolean;
  onToggle: (id: string) => void;
  onRun: (action: 'awb' | 'pickup' | 'print', orderIds: string[]) => void;
  onCancel: (order: Order) => void;
  onOpen: (dialog: OrderDialog) => void;
  hasAutomatic: boolean;
  pending: boolean;
  showStore: boolean;
  now: number;
}) {
  const t = useTranslations('orders');
  return (
    <TableRow
      data-state={selected ? 'selected' : undefined}
      className="group border-b border-border hover:bg-muted/50"
    >
      <TableCell className="px-3 py-3">
        <Checkbox
          checked={selected}
          onCheckedChange={() => onToggle(order.id)}
          aria-label={`${t('selectRow')} ${order.reference}`}
        />
      </TableCell>
      <TableCell className="px-3 py-3">
        <Link
          href={`/orders/${order.id}`}
          // One per row: preloading them all costs a request each on every visit.
          prefetch={false}
          className="rounded-sm font-mono text-xs text-foreground underline decoration-border underline-offset-4 outline-none hover:decoration-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          {order.reference}
        </Link>
      </TableCell>
      {showStore && (
        <TableCell className="px-3 py-3 text-sm text-foreground">{order.tenant.name}</TableCell>
      )}
      <TableCell className="min-w-32 max-w-44 px-3 py-3 text-sm whitespace-normal text-foreground">
        <span dir="auto" title={order.customerName} className="block max-w-36 truncate">
          {order.customerName}
        </span>
        <span className="text-xs">
          <PhoneLinks order={order} />
        </span>
      </TableCell>
      <TableCell className="w-38 max-w-38 px-3 py-3 text-sm whitespace-normal text-foreground 2xl:w-56 2xl:max-w-56">
        <ItemsSummary items={order.items} oneLine />
      </TableCell>
      <TableCell className="px-3 py-3 text-sm tabular-nums text-foreground">
        {formatTND(order.codAmount)}
      </TableCell>
      <TableCell className="max-w-40 px-3 py-3 text-sm whitespace-normal text-muted-foreground">
        {/* The delegation is for checking an address, done in the details panel. */}
        <span
          title={order.commune ? `${order.wilaya} · ${order.commune}` : undefined}
          className="block max-w-28 truncate text-foreground"
        >
          {order.wilaya}
        </span>
      </TableCell>
      <TableCell className="px-3 py-3">
        <OrderStatusCell order={order} />
      </TableCell>
      <TableCell className="px-3 py-3">
        <OrderSignals order={order} now={now} warningsOnly />
      </TableCell>
      <TableCell
        title={formatDateTime(order.createdAt)}
        className="px-3 py-3 text-xs tabular-nums text-muted-foreground"
      >
        {formatShortDate(order.createdAt)}
      </TableCell>
      <TableCell className="sticky end-0 border-s border-border bg-card px-2 py-3 text-end group-hover:bg-[color-mix(in_oklab,var(--muted)_50%,var(--card))] group-data-[state=selected]:bg-muted">
        <OrderRowActions
          order={order}
          onRun={onRun}
          onCancel={onCancel}
          onOpen={onOpen}
          hasAutomatic={hasAutomatic}
          disabled={pending}
        />
      </TableCell>
    </TableRow>
  );
});

function SortableHead({
  column,
  sort,
  onSort,
  label,
  hint,
}: {
  column: { key: SortKey };
  sort: SortState;
  onSort: (key: SortKey) => void;
  label: string;
  hint: string;
}) {
  const active = sort.key === column.key;
  return (
    <TableHead
      aria-sort={active ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'}
      className="h-auto px-3 py-3"
    >
      <button
        type="button"
        onClick={() => onSort(column.key)}
        title={hint}
        aria-label={hint}
        className="inline-flex items-center gap-1 pointer-coarse:min-h-11 uppercase tracking-wide transition-colors hover:text-foreground"
      >
        {label}
        <SortIcon active={active} direction={sort.direction} />
      </button>
    </TableHead>
  );
}
