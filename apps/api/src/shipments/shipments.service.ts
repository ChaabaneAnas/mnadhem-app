import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { ShipmentStatus } from '@mnadhem/database';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class ShipmentsService {
  constructor(private readonly prisma: PrismaService) {}

  async findOne(id: string, storeIds: string[]) {
    const shipment = await this.prisma.shipment.findFirst({
      where: { id, order: { tenantId: { in: storeIds } } },
      include: {
        order: true,
        webhookEvents: { orderBy: { processedAt: 'asc' } },
      },
    });
    if (!shipment) throw new NotFoundException('Shipment not found');
    return shipment;
  }

  /**
   * Delivered parcels whose cash the courier has not yet handed over — the
   * merchant's receivables queue, and what a weekly payout is reconciled
   * against.
   */
  listAwaitingRemittance(storeIds: string[]) {
    return this.prisma.shipment.findMany({
      where: {
        status: ShipmentStatus.DELIVERED,
        remittedAt: null,
        tenantId: { in: storeIds },
        order: { deletedAt: null },
      },
      orderBy: { updatedAt: 'desc' },
      omit: { labelPdf: true },
      include: {
        courierAccount: { select: { name: true } },
        order: {
          select: {
            reference: true,
            customerName: true,
            wilaya: true,
            codAmount: true,
            tenant: { select: { id: true, name: true } },
          },
        },
      },
    });
  }

  /** Per-shipment toggle; `remitted: false` undoes a mistaken payout entry. */
  async setRemitted(id: string, remitted: boolean, storeIds: string[]) {
    const shipment = await this.prisma.shipment.findFirst({
      where: { id, order: { tenantId: { in: storeIds } } },
    });
    if (!shipment)
      throw new NotFoundException({
        code: 'SHIPMENT_NOT_FOUND',
        message: 'Shipment not found',
      });
    if (shipment.status !== ShipmentStatus.DELIVERED)
      throw new BadRequestException({
        code: 'SHIPMENT_NOT_DELIVERED',
        message: 'Only delivered shipments can be marked remitted',
      });

    return this.prisma.shipment.update({
      where: { id },
      data: { remittedAt: remitted ? new Date() : null },
    });
  }

  /**
   * Records one courier payout across many parcels. Ids that are not this
   * tenant's, not delivered, or already remitted are skipped rather than
   * rejected, so re-submitting the same settlement file is a no-op instead of
   * an error — couriers routinely resend them.
   */
  async remitBulk(shipmentIds: string[], storeIds: string[]) {
    const requested = [...new Set(shipmentIds)];

    return this.prisma.$transaction(async (tx) => {
      const eligible = await tx.shipment.findMany({
        where: {
          id: { in: requested },
          status: ShipmentStatus.DELIVERED,
          remittedAt: null,
          tenantId: { in: storeIds },
        order: { deletedAt: null },
        },
        select: { id: true },
      });

      const ids = eligible.map((s) => s.id);
      if (ids.length > 0) {
        await tx.shipment.updateMany({
          where: { id: { in: ids } },
          data: { remittedAt: new Date() },
        });
      }

      return { remitted: ids.length, skipped: requested.length - ids.length, shipmentIds: ids };
    });
  }
}
