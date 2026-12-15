import { Injectable, NotFoundException, ForbiddenException, ConflictException } from '@nestjs/common';
import { Prisma, StaffRole, WorkspaceKind, createMerchantWorkspace, slugTaken } from '@mnadhem/database';
import { PrismaService } from '../prisma/prisma.service';
import type { CreateTenantDto } from './dto/create-tenant.dto';
import type { UpdateTenantDto } from './dto/update-tenant.dto';

function slugTakenError(slug: string) {
  return new ConflictException({ code: 'SLUG_TAKEN', message: `Slug "${slug}" is already taken` });
}

@Injectable()
export class TenantsService {
  constructor(private readonly prisma: PrismaService) {}

  /** A solo merchant's workspace and its store; returns the store. */
  async create(dto: CreateTenantDto, userId: string) {
    if (await slugTaken(this.prisma, dto.slug)) throw slugTakenError(dto.slug);
    try {
      const { store } = await createMerchantWorkspace(this.prisma, { userId, ...dto });
      return store;
    } catch (err) {
      // Taken between the check and the insert.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')
        throw slugTakenError(dto.slug);
      throw err;
    }
  }

  /** Every store in the workspaces the user is staff of, with their role there. */
  async findAllForUser(userId: string) {
    const stores = await this.prisma.tenant.findMany({
      where: { workspace: { staff: { some: { userId } } } },
      include: { workspace: { select: { staff: { where: { userId }, select: { role: true } } } } },
    });
    return stores.map(({ workspace, ...store }) => ({ ...store, members: workspace.staff }));
  }

  async findOne(tenantId: string, userId: string) {
    const tenant = await this.prisma.tenant.findFirst({
      where: { id: tenantId, workspace: { staff: { some: { userId } } } },
    });
    if (!tenant)
      throw new NotFoundException({
        code: 'TENANT_NOT_FOUND',
        message: 'Tenant not found or access denied',
      });
    return tenant;
  }

  async update(tenantId: string, dto: UpdateTenantDto, userId: string) {
    const store = await this.assertStaff(tenantId, userId, [StaffRole.OWNER, StaffRole.ADMIN]);
    const slugChanges = dto.slug !== undefined && dto.slug !== store.slug;
    // A solo merchant's workspace carries its store's slug: the webhook path is built from it.
    const moveWorkspaceSlug = slugChanges && store.workspace.kind === WorkspaceKind.MERCHANT;
    if (slugChanges) {
      const [storeClash, workspaceClash] = await Promise.all([
        this.prisma.tenant.findFirst({ where: { slug: dto.slug, NOT: { id: tenantId } } }),
        moveWorkspaceSlug
          ? this.prisma.workspace.findFirst({ where: { slug: dto.slug, NOT: { id: store.workspaceId } } })
          : null,
      ]);
      if (storeClash || workspaceClash) throw slugTakenError(dto.slug!);
    }
    try {
      return await this.prisma.$transaction(async (tx) => {
        if (moveWorkspaceSlug)
          await tx.workspace.update({ where: { id: store.workspaceId }, data: { slug: dto.slug } });
        return tx.tenant.update({ where: { id: tenantId }, data: dto });
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')
        throw slugTakenError(dto.slug ?? '');
      throw err;
    }
  }

  private async assertStaff(tenantId: string, userId: string, roles: StaffRole[]) {
    const store = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      include: { workspace: { include: { staff: { where: { userId } } } } },
    });
    const member = store?.workspace.staff[0];
    if (!store || !member || !roles.includes(member.role)) {
      throw new ForbiddenException({
        code: 'INSUFFICIENT_PERMISSIONS',
        message: 'Insufficient permissions',
      });
    }
    return store;
  }
}
