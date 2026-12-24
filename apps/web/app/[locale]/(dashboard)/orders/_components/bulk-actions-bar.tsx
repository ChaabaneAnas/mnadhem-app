'use client';

import { useTranslations } from 'next-intl';
import {
  ExternalLink,
  FileText,
  Loader2,
  type LucideIcon,
  MoreHorizontal,
  PackageCheck,
  Printer,
  Send,
  Truck,
  Undo2,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { shipmentCarrier } from '@/lib/carriers';
import { cn } from '@/lib/utils';
import {
  canGenerateAwb,
  canPrintLabel,
  canRequestPickup,
  canSettle,
  canShip,
  externalPickupUrl,
} from '@/lib/order-status';
import type { Order, OrderDialog } from './types';

type BulkAction = {
  key: string;
  label: string;
  icon: LucideIcon;
  primary?: boolean;
} & ({ href: string } | { onSelect: () => void });

/**
 * Floating bar shown while rows are selected.
 *
 * An action is offered only when a selected row qualifies for it — spec section
 * 4.D. The first two are buttons (one on phones) and the rest sit in a menu, so
 * the bar never wraps however mixed the selection is. Mixed selections are still allowed through: the server
 * acts on the eligible subset and reports the rest, which is what makes
 * "select all of this filter and press go" safe.
 *
 * Carrier actions appear only when a carrier is connected. Shipping and settling
 * open a dialog, so they are given just the orders that qualify.
 */
export function BulkActionsBar({
  selected,
  onRun,
  onOpen,
  hasAutomatic,
  onClear,
  pending,
  labelFor,
}: {
  selected: Order[];
  onRun: (action: 'awb' | 'pickup' | 'print', orderIds: string[]) => void;
  onOpen: (dialog: OrderDialog) => void;
  hasAutomatic: boolean;
  onClear: () => void;
  pending: boolean;
  labelFor: (action: 'awb' | 'pickup' | 'print', idle: string) => string;
}) {
  const t = useTranslations('orders');

  if (selected.length === 0) return null;

  const ids = selected.map((order) => order.id);
  const awbCount = selected.filter((o) => canGenerateAwb(o.status)).length;
  const forPickup = selected.filter((o) => !externalPickupUrl(o));
  // One link per carrier whose pickups are requested on its own site.
  const pickupSites = new Map<string, string>();
  for (const order of selected) {
    const url = externalPickupUrl(order);
    if (url) pickupSites.set(url, shipmentCarrier(order.shipment));
  }
  const pickupCount = forPickup.filter((o) => canRequestPickup(o.status)).length;
  // Labels printed on the carrier's site are not ours to print; its link is on each order's menu.
  const forPrint = selected.filter((o) => !o.shipment?.labelUrl);
  const printCount = forPrint.filter(
    (o) => canPrintLabel(o.status) && o.shipment?.awbGeneratedAt,
  ).length;
  const shippable = selected.filter((o) => canShip(o.status));
  const settleable = selected.filter((o) => canSettle(o.status));

  const actions: BulkAction[] = [];
  if (hasAutomatic && awbCount > 0)
    actions.push({
      key: 'awb',
      label: labelFor('awb', t('generateAwbs')),
      icon: FileText,
      onSelect: () => onRun('awb', ids),
    });
  if (printCount > 0)
    actions.push({
      key: 'print',
      label: labelFor('print', t('printLabels')),
      icon: Printer,
      onSelect: () => onRun('print', forPrint.map((o) => o.id)),
    });
  if (hasAutomatic && pickupCount > 0)
    actions.push({
      key: 'pickup',
      label: labelFor('pickup', t('requestPickup')),
      icon: Truck,
      primary: true,
      onSelect: () => onRun('pickup', forPickup.map((o) => o.id)),
    });
  for (const [url, carrier] of pickupSites)
    actions.push({
      key: url,
      label: t('requestOnCarrier', { carrier }),
      icon: Truck,
      primary: true,
      href: url,
    });
  if (shippable.length > 0)
    actions.push({
      key: 'ship',
      label: t('markShipped'),
      icon: Send,
      onSelect: () => onOpen({ type: 'ship', orders: shippable }),
    });
  if (settleable.length > 0)
    actions.push(
      {
        key: 'delivered',
        label: t('markDelivered'),
        icon: PackageCheck,
        primary: true,
        onSelect: () => onOpen({ type: 'DELIVERED', orders: settleable }),
      },
      {
        key: 'returned',
        label: t('markReturned'),
        icon: Undo2,
        onSelect: () => onOpen({ type: 'RETURNED', orders: settleable }),
      },
    );

  return (
    // Centred on the inline axis with logical insets so it sits correctly under
    // RTL, and above the toast viewport's corner rather than on top of it.
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-40 flex justify-center px-4">
      <div className="pointer-events-auto animate-in fade-in-0 slide-in-from-bottom-4 duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] flex w-full max-w-3xl flex-wrap items-center gap-2 rounded-lg border border-border bg-card p-2.5 shadow-lg md:flex-nowrap">
        <span className="me-auto ps-1.5 text-xs font-medium text-foreground whitespace-nowrap">
          {t('selectedCount', { count: selected.length })}
        </span>

        {/* Below md the actions drop to their own line, leaving the close button on top. */}
        {actions.length > 0 && (
          <div className="order-last flex w-full items-center gap-2 md:order-none md:w-auto">
            {actions.slice(0, 2).map((action, index) => {
              const Icon = action.icon;
              const className = cn(
                'gap-1.5 rounded-md text-xs disabled:opacity-40',
                index === 0 ? 'max-md:flex-1' : 'max-md:hidden',
              );
              const variant = action.primary ? 'default' : 'outline';
              return 'href' in action ? (
                <Button key={action.key} size="sm" variant={variant} asChild className={className}>
                  <a href={action.href} target="_blank" rel="noopener noreferrer">
                    <Icon size={13} />
                    {action.label}
                    <ExternalLink size={12} aria-hidden />
                  </a>
                </Button>
              ) : (
                <Button
                  key={action.key}
                  size="sm"
                  variant={variant}
                  disabled={pending}
                  onClick={action.onSelect}
                  className={className}
                >
                  <Icon size={13} />
                  {action.label}
                </Button>
              );
            })}

            {actions.length > 1 && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    size="icon-sm"
                    variant="outline"
                    disabled={pending}
                    aria-label={t('colActions')}
                    className={cn('disabled:opacity-40', actions.length === 2 && 'md:hidden')}
                  >
                    {pending ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <MoreHorizontal size={15} />
                    )}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" side="top" className="min-w-44">
                  {actions.slice(1).map((action, index) => {
                    const Icon = action.icon;
                    // The second action is already a button from md up.
                    const className = index === 0 ? 'md:hidden' : undefined;
                    return 'href' in action ? (
                      <DropdownMenuItem key={action.key} asChild className={className}>
                        <a href={action.href} target="_blank" rel="noopener noreferrer">
                          <Icon />
                          {action.label}
                          <ExternalLink className="ms-auto text-muted-foreground" aria-hidden />
                        </a>
                      </DropdownMenuItem>
                    ) : (
                      <DropdownMenuItem
                        key={action.key}
                        onSelect={action.onSelect}
                        className={className}
                      >
                        <Icon />
                        {action.label}
                      </DropdownMenuItem>
                    );
                  })}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        )}

        <Button
          variant="ghost"
          size="icon-sm"
          onClick={onClear}
          aria-label={t('clearSelection')}
          className="text-muted-foreground hover:text-foreground"
        >
          <X size={14} />
        </Button>
      </div>
    </div>
  );
}
