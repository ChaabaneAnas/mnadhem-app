import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { nextProductSku, nextVariantSku, variantSkuTaken } from '../common/utils/sku.util';
import type { BulkCreateDto } from './dto/bulk-create.dto';
import type { CreateProductDto } from './dto/create-product.dto';
import type { UpdateProductDto } from './dto/update-product.dto';

@Injectable()
export class ProductsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(dto: CreateProductDto, tenantId: string) {
    if (dto.sku) {
      const conflict = await this.prisma.product.findFirst({
        where: { tenantId, sku: dto.sku, deletedAt: null },
      });
      if (conflict) throw new ConflictException(`SKU "${dto.sku}" already exists`);
    }
    const { storeId: _store, ...data } = dto;
    // A blank SKU gets one generated; it is the product's from then on.
    return this.prisma.$transaction(async (tx) =>
      tx.product.create({
        data: { ...data, sku: data.sku || (await nextProductSku(tx, tenantId, data.name)), tenantId },
      }),
    );
  }

  findAll(storeIds: string[]) {
    return this.prisma.product.findMany({
      where: { tenantId: { in: storeIds }, deletedAt: null },
      include: {
        tenant: { select: { id: true, name: true } },
        variants: {
          where: { deletedAt: null },
          select: {
            id: true,
            name: true,
            sku: true,
            price: true,
            stockPhysical: true,
            stockReserved: true,
            stockAvailable: true,
          },
          orderBy: { createdAt: 'asc' },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findOne(id: string, storeIds: string[]) {
    const product = await this.prisma.product.findFirst({
      where: { id, tenantId: { in: storeIds }, deletedAt: null },
      include: { variants: { where: { deletedAt: null } } },
    });
    if (!product) throw new NotFoundException('Product not found');
    return product;
  }

  async update(id: string, dto: UpdateProductDto, storeIds: string[]) {
    const product = await this.findOne(id, storeIds);
    if (dto.sku && dto.sku !== product.sku) {
      const conflict = await this.prisma.product.findFirst({
        where: { tenantId: product.tenantId, sku: dto.sku, deletedAt: null, id: { not: id } },
      });
      if (conflict) throw new ConflictException(`SKU "${dto.sku}" already exists`);
    }
    return this.prisma.product.update({ where: { id }, data: dto });
  }

  /**
   * Bulk-creates products and variants from CSV-parsed rows.
   * Rows are merged by product SKU (or by name when no SKU): the first row
   * creates the Product, subsequent rows with the same SKU attach as extra
   * Variants — including onto products that already existed before the import.
   * A row is skipped only when a matching active variant (same name or same
   * variant SKU) already exists on the product, so re-uploads stay idempotent.
   * Blank SKUs are generated: the product's from its name (TSH-0012), the
   * variant's from the product SKU + variant name (TSH-0012-RED-M), numbered
   * when the name gives nothing usable.
   */
  async bulkCreate(dto: BulkCreateDto, tenantId: string) {
    let createdProducts = 0;
    let createdVariants = 0;
    let skipped = 0;

    await this.prisma.$transaction(async (tx) => {
      for (const row of dto.rows) {
        let product = row.sku
          ? await tx.product.findFirst({
              where: { tenantId, sku: row.sku, deletedAt: null },
            })
          : // By name: a product created by an earlier upload has a generated SKU now.
            await tx.product.findFirst({
              where: { tenantId, name: row.name, deletedAt: null },
              orderBy: { createdAt: 'asc' },
            });

        if (!product) {
          product = await tx.product.create({
            data: { name: row.name, sku: row.sku || (await nextProductSku(tx, tenantId, row.name)), tenantId },
          });
          createdProducts++;
        }
        // Products from before SKUs were generated may still have none.
        if (!product.sku) {
          product = await tx.product.update({
            where: { id: product.id },
            data: { sku: await nextProductSku(tx, tenantId, product.name) },
          });
        }

        const variantName = row.variantName ?? 'Default';
        const sameName = await tx.variant.findFirst({
          where: { productId: product.id, deletedAt: null, name: variantName },
          select: { id: true },
        });
        if (sameName || (row.variantSku && (await variantSkuTaken(tx, tenantId, row.variantSku)))) {
          skipped++;
          continue;
        }
        const variantSku = row.variantSku || (await nextVariantSku(tx, tenantId, product.sku!, { name: variantName }));

        await tx.variant.create({
          data: {
            name: variantName,
            sku: variantSku,
            price: row.price,
            stockPhysical: row.stockPhysical,
            stockAvailable: row.stockPhysical,
            stockReserved: 0,
            productId: product.id,
          },
        });

        createdVariants++;
      }
    });

    return { createdProducts, createdVariants, skipped, total: dto.rows.length };
  }

  /**
   * Soft-deletes a product and all its active variants in one transaction.
   * Blocked if any variant has units currently reserved with a courier.
   */
  async remove(id: string, storeIds: string[]) {
    const product = await this.prisma.product.findFirst({
      where: { id, tenantId: { in: storeIds }, deletedAt: null },
      include: { variants: { where: { deletedAt: null } } },
    });
    if (!product) throw new NotFoundException('Product not found');

    const hasReservedStock = product.variants.some((v) => v.stockReserved > 0);
    if (hasReservedStock) {
      throw new ConflictException(
        'Cannot archive this product — one or more variants have units currently with a courier. Wait for those shipments to complete first.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.variant.updateMany({
        where: { productId: id, deletedAt: null },
        data: { deletedAt: new Date() },
      });
      return tx.product.update({
        where: { id },
        data: { deletedAt: new Date() },
      });
    });
  }
}
