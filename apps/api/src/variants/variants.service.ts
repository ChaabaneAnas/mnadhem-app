import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { nextProductSku, nextVariantSku, variantSkuTaken } from '../common/utils/sku.util';
import type { CreateVariantDto } from './dto/create-variant.dto';
import type { UpdateVariantDto } from './dto/update-variant.dto';
import type { StockAdjustmentDto } from './dto/stock-adjustment.dto';

@Injectable()
export class VariantsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(productId: string, dto: CreateVariantDto, storeIds: string[]) {
    const product = await this.prisma.product.findFirst({
      where: { id: productId, tenantId: { in: storeIds }, deletedAt: null },
    });
    if (!product)
      throw new NotFoundException({ code: 'PRODUCT_NOT_FOUND', message: 'Product not found' });

    const { stockPhysical = 0, sku: given, ...rest } = dto;
    return this.prisma.$transaction(async (tx) => {
      // Unique across the store, not just the product: it is what gets packed and scanned.
      if (given && (await variantSkuTaken(tx, product.tenantId, given)))
        throw new ConflictException({
          code: 'SKU_TAKEN',
          message: `SKU "${given}" already exists in this store`,
        });

      let sku = given;
      if (!sku) {
        // Products from before SKUs were generated may have none; they get one now.
        const productSku =
          product.sku ??
          (
            await tx.product.update({
              where: { id: product.id },
              data: { sku: await nextProductSku(tx, product.tenantId, product.name) },
            })
          ).sku!;
        sku = await nextVariantSku(tx, product.tenantId, productSku, dto);
      }

      return tx.variant.create({
        data: {
          ...rest,
          sku,
          productId,
          stockPhysical,
          stockAvailable: stockPhysical,
          stockReserved: 0,
        },
      });
    });
  }

  findAll(productId: string, storeIds: string[]) {
    return this.prisma.variant.findMany({
      where: { productId, product: { tenantId: { in: storeIds } }, deletedAt: null },
      orderBy: { createdAt: 'asc' },
    });
  }

  async findOne(id: string, storeIds: string[]) {
    const variant = await this.prisma.variant.findFirst({
      where: { id, product: { tenantId: { in: storeIds } }, deletedAt: null },
    });
    if (!variant)
      throw new NotFoundException({ code: 'VARIANT_NOT_FOUND', message: 'Variant not found' });
    return variant;
  }

  async update(id: string, dto: UpdateVariantDto, storeIds: string[]) {
    const variant = await this.findOne(id, storeIds);
    if (dto.sku && dto.sku !== variant.sku) {
      const { tenantId } = await this.prisma.product.findUniqueOrThrow({
        where: { id: variant.productId },
        select: { tenantId: true },
      });
      const conflict = await this.prisma.variant.findFirst({
        where: { product: { tenantId }, sku: dto.sku, deletedAt: null, id: { not: id } },
      });
      if (conflict)
        throw new ConflictException({
          code: 'SKU_TAKEN',
          message: `SKU "${dto.sku}" already exists in this store`,
        });
    }
    return this.prisma.variant.update({ where: { id }, data: dto });
  }

  async adjustStock(id: string, dto: StockAdjustmentDto, storeIds: string[]) {
    const variant = await this.findOne(id, storeIds);
    const newPhysical = variant.stockPhysical + dto.physicalDelta;

    if (newPhysical < 0) {
      throw new BadRequestException({
        code: 'NEGATIVE_STOCK',
        message: 'Adjustment would result in negative physical stock',
      });
    }
    if (newPhysical < variant.stockReserved) {
      throw new BadRequestException({
        code: 'STOCK_BELOW_RESERVED',
        message: `Cannot reduce physical stock below reserved quantity (${variant.stockReserved})`,
      });
    }

    return this.prisma.$transaction(async (tx) => {
      return tx.variant.update({
        where: { id },
        data: {
          stockPhysical: { increment: dto.physicalDelta },
          stockAvailable: { increment: dto.physicalDelta },
        },
      });
    });
  }

  /**
   * Soft-deletes a variant. Blocked if any units are currently reserved with a courier
   * to prevent orphaning in-flight shipment records.
   */
  async remove(id: string, storeIds: string[]) {
    const variant = await this.findOne(id, storeIds);

    if (variant.stockReserved > 0) {
      throw new ConflictException({
        code: 'VARIANT_HAS_RESERVED',
        message: `Cannot archive "${variant.name}" — ${variant.stockReserved} unit(s) are currently with a courier. Wait for those shipments to complete first.`,
      });
    }

    return this.prisma.variant.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
  }
}
