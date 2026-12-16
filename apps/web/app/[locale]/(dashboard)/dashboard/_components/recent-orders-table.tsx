'use client';

import { useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/navigation';
import { ChevronRight } from 'lucide-react';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatTND } from '@/lib/format';
import { orderStatusClasses, type OrderStatus } from '@/lib/order-status';

interface Order {
  id: string;
  reference: string;
  customerName: string;
  wilaya: string;
  codAmount: string | number;
  status: OrderStatus;
  createdAt: string;
}

/** The latest orders, as the API sent them; finding an older one is the orders page's job. */
export function RecentOrdersTable({ orders: rows }: { orders: Order[] }) {
  const router = useRouter();
  const t = useTranslations('dashboard');
  const ts = useTranslations('orderStatus');
  const to = useTranslations('orders');

  return (
      <div className="@container rounded-lg border border-border bg-card">
          <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-border">
              <h2 className="text-sm font-semibold text-foreground">
                  {t('recentOrders')}
              </h2>
              <Link
                  href="/orders"
                  className="rounded-sm text-xs font-medium text-muted-foreground underline decoration-input underline-offset-4 outline-none hover:text-foreground hover:decoration-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                  {t('viewAllOrders')}
              </Link>
          </div>

          {rows.length === 0 ? (
              <p className="px-4 py-10 text-center text-xs text-muted-foreground">
                  {t('noOrdersFound')}
              </p>
          ) : (
              <>
                  {/* Compact list rows (phone) */}
                  <div className="divide-y divide-border @2xl:hidden">
                      {rows.map((o) => (
                          <button
                              key={o.id}
                              type="button"
                              onClick={() => router.push('/orders')}
                              className="flex w-full items-center gap-3 px-4 py-3 text-start transition-colors hover:bg-muted/50"
                          >
                              <div className="min-w-0 flex-1">
                                  <p className="truncate font-mono text-xs text-foreground">
                                      {o.reference}
                                  </p>
                                  {/* dir=auto: a Latin name in Arabic UI truncates at its end; w-fit keeps it on the row's start side */}
                                  <p dir="auto" className="w-fit max-w-full truncate text-xs text-muted-foreground">
                                      {o.customerName} · {o.wilaya}
                                  </p>
                              </div>
                              <div className="flex shrink-0 flex-col items-end gap-1">
                                  <span
                                      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${orderStatusClasses(o.status)}`}
                                  >
                                      {ts(o.status)}
                                  </span>
                                  <span className="text-xs tabular-nums text-muted-foreground">
                                      {formatTND(o.codAmount)}
                                  </span>
                              </div>
                              <ChevronRight
                                  size={16}
                                  className="shrink-0 text-muted-foreground rtl:rotate-180"
                              />
                          </button>
                      ))}
                  </div>

                  {/* Table (tablet/desktop) */}
                  <div className="hidden @2xl:block">
                      <Table>
                          <TableHeader>
                              <TableRow>
                                  <TableHead>{to('colReference')}</TableHead>
                                  <TableHead>{to('colCustomer')}</TableHead>
                                  <TableHead className="text-end">
                                      COD
                                  </TableHead>
                                  <TableHead>{to('colStatus')}</TableHead>
                              </TableRow>
                          </TableHeader>
                          <TableBody>
                              {rows.map((o) => {
                                  return (
                                      <TableRow
                                          key={o.id}
                                          onClick={() => router.push('/orders')}
                                          className="cursor-pointer"
                                      >
                                          <TableCell className="font-mono text-xs text-muted-foreground">
                                              {o.reference}
                                          </TableCell>
                                          <TableCell className="text-foreground">
                                              {o.customerName}
                                              <span className="block text-xs text-muted-foreground">
                                                  {o.wilaya}
                                              </span>
                                          </TableCell>
                                          <TableCell className="text-end tabular-nums text-foreground">
                                              {formatTND(o.codAmount)}
                                          </TableCell>
                                          <TableCell>
                                              <span
                                                  className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${orderStatusClasses(o.status)}`}
                                              >
                                                  {ts(o.status)}
                                              </span>
                                          </TableCell>
                                      </TableRow>
                                  );
                              })}
                          </TableBody>
                      </Table>
                  </div>
              </>
          )}

      </div>
  );
}
