'use client';

import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import {
    ExternalLink,
    FileText,
    MoreHorizontal,
    PackageCheck,
    Printer,
    Send,
    Truck,
    Undo2,
    X
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger
} from '@/components/ui/dropdown-menu';
import { toast } from '@/hooks/use-toast';
import { useErrorMessage } from '@/lib/api-error';
import {
    canCancel,
    canGenerateAwb,
    canPrintLabel,
    canRequestPickup,
    canSettle,
    canShip,
    canTrack
} from '@/lib/order-status';
import { getTrackingUrl } from '../actions';
import type { Order, OrderDialog } from './types';

/**
 * Per-row actions, replacing the single Cancel link the column used to hold.
 *
 * Which entries appear is driven entirely by the order's status, so an action
 * the backend would refuse is never offered — the safeguards in spec section
 * 4.D still run server-side, but a merchant should not have to discover them by
 * clicking.
 */
export function OrderRowActions({
    order,
    onRun,
    onCancel,
    onOpen,
    hasAutomatic,
    disabled
}: {
    order: Order;
    onRun: (action: 'awb' | 'pickup' | 'print', orderIds: string[]) => void;
    onCancel: (order: Order) => void;
    onOpen: (dialog: OrderDialog) => void;
    /** Whether a connected carrier can create labels and take pickup requests. */
    hasAutomatic: boolean;
    disabled: boolean;
}) {
    const t = useTranslations('orders');
    const getError = useErrorMessage();
    const [tracking, startTracking] = useTransition();
    const [open, setOpen] = useState(false);

    const showAwb = hasAutomatic && canGenerateAwb(order.status);
    const showPrint = canPrintLabel(order.status) && !!order.shipment?.awbGeneratedAt;
    const showPickup = hasAutomatic && canRequestPickup(order.status);
    const showShip = canShip(order.status);
    const showSettle = canSettle(order.status);
    const showTrack = canTrack(order.status) && !!order.shipment?.trackingNumber;
    const showCancel = canCancel(order.status);

    // Every terminal status lands here; rendering an empty menu button would
    // suggest there is something to click.
    // Anything that can be labelled, printed, tracked or cancelled can also be
    // shipped or settled, so these two cover every order that is still open.
    if (!showShip && !showSettle) {
        return null;
    }

    /**
     * Resolved on demand rather than embedded in every row: the URL comes from
     * the carrier provider, and fetching one per row would mean a query per order
     * on every page load.
     */
    function openTracking() {
        startTracking(async () => {
            try {
                const { url } = await getTrackingUrl(order.id);
                if (url) window.open(url, '_blank', 'noopener,noreferrer');
                else toast({ variant: 'default', title: t('noTrackingUrl') });
            } catch (err) {
                toast({ variant: 'destructive', title: getError(err) });
            }
        });
    }

    return (
        <DropdownMenu open={open} onOpenChange={setOpen}>
            <DropdownMenuTrigger asChild>
                <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t('colActions')}
                    className="text-muted-foreground"
                >
                    <MoreHorizontal size={15} />
                </Button>
            </DropdownMenuTrigger>

            <DropdownMenuContent align="end" className="min-w-44">
                {showAwb && (
                    <DropdownMenuItem
                        disabled={disabled}
                        onSelect={() => onRun('awb', [order.id])}
                    >
                        <FileText />
                        {t('generateAwb')}
                    </DropdownMenuItem>
                )}
                {showPrint && (
                    <DropdownMenuItem
                        disabled={disabled}
                        onSelect={() => onRun('print', [order.id])}
                    >
                        <Printer />
                        {t('printLabel')}
                    </DropdownMenuItem>
                )}
                {showPickup && (
                    <DropdownMenuItem
                        disabled={disabled}
                        onSelect={() => onRun('pickup', [order.id])}
                    >
                        <Truck />
                        {t('requestPickup')}
                    </DropdownMenuItem>
                )}
                {showShip && (
                    <DropdownMenuItem
                        disabled={disabled}
                        onSelect={() => onOpen({ type: 'ship', orders: [order] })}
                    >
                        <Send />
                        {t('markShipped')}
                    </DropdownMenuItem>
                )}
                {showSettle && (
                    <>
                        <DropdownMenuItem
                            disabled={disabled}
                            onSelect={() => onOpen({ type: 'DELIVERED', orders: [order] })}
                        >
                            <PackageCheck />
                            {t('markDelivered')}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                            disabled={disabled}
                            onSelect={() => onOpen({ type: 'RETURNED', orders: [order] })}
                        >
                            <Undo2 />
                            {t('markReturned')}
                        </DropdownMenuItem>
                    </>
                )}
                {showTrack && (
                    <DropdownMenuItem
                        disabled={tracking}
                        onSelect={openTracking}
                    >
                        <ExternalLink />
                        {t('trackPackage')}
                    </DropdownMenuItem>
                )}

                {showCancel && <DropdownMenuSeparator />}
                {showCancel && (
                    <DropdownMenuItem
                        variant="destructive"
                        onSelect={() => onCancel(order)}
                    >
                        <X />
                        {t('cancel')}
                    </DropdownMenuItem>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
