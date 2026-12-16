import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { OrderStatus, Prisma, WorkspaceKind } from '@mnadhem/database';
import { PrismaService } from '../prisma/prisma.service';
import type { RequestScope } from '../common/scope';
import { PICKUP_SELECT } from '../couriers/carrier.types';
import type { CreateStoreDto, UpdatePickupDto, UpdateStoreDto, UpdateWorkspaceDto } from './dto/workspace.dto';

const STORE_SELECT = { id: true, name: true, slug: true, storeType: true, archivedAt: true, createdAt: true } as const;
/** An order in one of these is finished: nothing left for the office to do or collect. */
const CLOSED = [OrderStatus.DELIVERED, OrderStatus.RETURNED, OrderStatus.CANCELLED];

const slugTaken = (slug: string) =>
  new ConflictException({ code: 'SLUG_TAKEN', message: `Slug "${slug}" is already taken` });

const notAnOffice = () =>
  new BadRequestException({ code: 'NOT_AN_OFFICE', message: 'Only a fulfillment office has several stores.' });

/** The workspace settings and an office's stores (spec 7.3). */
@Injectable()
export class WorkspaceService {
  constructor(private readonly prisma: PrismaService) {}

  get(scope: RequestScope) {
    return this.prisma.workspace.findUniqueOrThrow({
      where: { id: scope.workspaceId },
      select: { id: true, name: true, slug: true, kind: true },
    });
  }

  /**
   * Renames the workspace. A solo merchant's workspace and store are one thing
   * to them, so both change together and keep the same name and slug.
   */
  async update(scope: RequestScope, dto: UpdateWorkspaceDto) {
    const merchant = scope.kind === WorkspaceKind.MERCHANT;
    const store = merchant
      ? await this.prisma.tenant.findFirst({ where: { workspaceId: scope.workspaceId }, select: { id: true } })
      : null;
    if (dto.slug) await this.assertSlugFree(dto.slug, { workspaceId: scope.workspaceId, storeId: store?.id });

    return this.saving(dto.slug, () =>
      this.prisma.$transaction(async (tx) => {
        if (store) await tx.tenant.update({ where: { id: store.id }, data: { name: dto.name, slug: dto.slug } });
        return tx.workspace.update({
          where: { id: scope.workspaceId },
          data: { name: dto.name, slug: dto.slug },
          select: { id: true, name: true, slug: true, kind: true },
        });
      }),
    );
  }

  /** Where couriers collect parcels; one address for the whole workspace. */
  getPickup(scope: RequestScope) {
    return this.prisma.workspace.findUniqueOrThrow({ where: { id: scope.workspaceId }, select: PICKUP_SELECT });
  }

  savePickup(scope: RequestScope, dto: UpdatePickupDto) {
    return this.prisma.workspace.update({ where: { id: scope.workspaceId }, data: dto, select: PICKUP_SELECT });
  }

  /** Every store of the workspace, archived ones included (Settings shows them apart). */
  listStores(scope: RequestScope) {
    return this.prisma.tenant.findMany({
      where: { workspaceId: scope.workspaceId },
      select: STORE_SELECT,
      orderBy: { createdAt: 'asc' },
    });
  }

  async createStore(scope: RequestScope, dto: CreateStoreDto) {
    if (scope.kind !== WorkspaceKind.FULFILLMENT) throw notAnOffice();
    await this.assertSlugFree(dto.slug, {});
    return this.saving(dto.slug, () =>
      this.prisma.tenant.create({
        data: { name: dto.name, slug: dto.slug, workspaceId: scope.workspaceId },
        select: STORE_SELECT,
      }),
    );
  }

  async updateStore(scope: RequestScope, id: string, dto: UpdateStoreDto) {
    if (scope.kind !== WorkspaceKind.FULFILLMENT) throw notAnOffice();
    const store = await this.prisma.tenant.findFirst({ where: { id, workspaceId: scope.workspaceId } });
    if (!store) throw new NotFoundException({ code: 'STORE_NOT_FOUND', message: 'Store not found' });
    if (dto.slug && dto.slug !== store.slug) await this.assertSlugFree(dto.slug, { storeId: id });

    if (dto.archived === true && !store.archivedAt) {
      const open = await this.prisma.order.count({
        where: { tenantId: id, deletedAt: null, status: { notIn: CLOSED } },
      });
      if (open > 0)
        throw new BadRequestException({
          code: 'STORE_HAS_OPEN_ORDERS',
          message: `This store still has ${open} order(s) not delivered, returned or cancelled.`,
        });
    }

    return this.saving(dto.slug, () =>
      this.prisma.tenant.update({
        where: { id },
        data: {
          name: dto.name,
          slug: dto.slug,
          ...(dto.archived !== undefined && { archivedAt: dto.archived ? (store.archivedAt ?? new Date()) : null }),
        },
        select: STORE_SELECT,
      }),
    );
  }

  /** Stores and workspaces share one slug namespace; `except` are the rows being renamed. */
  private async assertSlugFree(slug: string, except: { workspaceId?: string; storeId?: string }) {
    const [store, workspace] = await Promise.all([
      this.prisma.tenant.findFirst({ where: { slug, ...(except.storeId && { NOT: { id: except.storeId } }) } }),
      this.prisma.workspace.findFirst({ where: { slug, ...(except.workspaceId && { NOT: { id: except.workspaceId } }) } }),
    ]);
    if (store || workspace) throw slugTaken(slug);
  }

  /** A slug taken between the check and the write still reads as SLUG_TAKEN. */
  private async saving<T>(slug: string | undefined, write: () => Promise<T>): Promise<T> {
    try {
      return await write();
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw slugTaken(slug ?? '');
      throw err;
    }
  }
}
