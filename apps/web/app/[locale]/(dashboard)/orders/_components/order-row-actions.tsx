'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import {
    ExternalLink,
    FileText,
    MapPin,
    PanelRight,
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
import { shipmentCarrier } from '@/lib/carriers';
import {
    canCancel,
    canFixAddress,
    canGenerateAwb,
    canPrintLabel,
    canRequestPickup,
    canSettle,
    canShip,
    canTrack,
    externalPickupUrl
} from '@/lib/order-status';
import { Link } from '@/i18n/navigation';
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
    const [open, setOpen] = useState(false);

    const showAwb = hasAutomatic && canGenerateAwb(order.status);
    const hasLabel = canPrintLabel(order.status) && !!order.shipment?.awbGeneratedAt;
    const labelUrl = hasLabel && order.shipment?.labelUrl;
    const showPrint = hasLabel && !labelUrl;
    const pickupUrl = externalPickupUrl(order);
    const showPickup = hasAutomatic && canRequestPickup(order.status) && !pickupUrl;
    const showShip = canShip(order.status);
    const showSettle = canSettle(order.status);
    const trackingUrl = canTrack(order.status) && order.shipment?.trackingUrl;
    const showCancel = canCancel(order.status);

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
                <DropdownMenuItem asChild>
                    <Link href={`/orders/${order.id}`}>
                        <PanelRight className="rtl:-scale-x-100" />
                        {t('viewDetails')}
                    </Link>
                </DropdownMenuItem>
                {(showShip || showSettle) && <DropdownMenuSeparator />}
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
                {labelUrl && (
                    <DropdownMenuItem asChild>
                        <a href={labelUrl} target="_blank" rel="noopener noreferrer">
                            <Printer />
                            {t('printLabelOnCarrier', { carrier: shipmentCarrier(order.shipment) })}
                            <ExternalLink className="ms-auto text-muted-foreground" aria-hidden />
                        </a>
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
                {pickupUrl && (
                    <DropdownMenuItem asChild>
                        <a href={pickupUrl} target="_blank" rel="noopener noreferrer">
                            <Truck />
                            {t('requestPickupOnCarrier', { carrier: shipmentCarrier(order.shipment) })}
                            <ExternalLink className="ms-auto text-muted-foreground" aria-hidden />
                        </a>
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
                {canFixAddress(order.status) && (
                    <DropdownMenuItem
                        disabled={disabled}
                        onSelect={() => onOpen({ type: 'address', order })}
                    >
                        <MapPin />
                        {t('fixAddress')}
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
                {trackingUrl && (
                    <DropdownMenuItem asChild>
                        <a href={trackingUrl} target="_blank" rel="noopener noreferrer">
                            <ExternalLink />
                            {t('trackPackage')}
                        </a>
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
