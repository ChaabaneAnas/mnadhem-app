import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { PrismaService } from '../../prisma/prisma.service';
import type { RequestScope } from '../scope';

export interface JwtPayload {
  sub?: string;
  userId?: string;
  activeWorkspaceId?: string;
  /** Null or absent: all the workspace's stores. */
  activeStoreId?: string | null;
  /** Tokens issued before workspaces: one store, whose workspace is implied. */
  activeTenantId?: string;
}

export interface AuthenticatedRequest extends Request {
  user: RequestScope;
}

@Injectable()
export class JwtGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = this.extractBearer(req);
    if (!token) throw new UnauthorizedException();

    let payload: JwtPayload;
    try {
      payload = await this.jwt.verifyAsync<JwtPayload>(token);
    } catch {
      throw new UnauthorizedException();
    }
    const userId = payload.userId ?? payload.sub;
    if (!userId) throw new UnauthorizedException();

    let workspaceId = payload.activeWorkspaceId;
    let storeId = payload.activeStoreId ?? null;
    if (!workspaceId && payload.activeTenantId) {
      storeId = payload.activeTenantId;
      const store = await this.prisma.tenant.findUnique({ where: { id: storeId }, select: { workspaceId: true } });
      workspaceId = store?.workspaceId;
    }
    if (!workspaceId) throw new UnauthorizedException();

    // Checked on every request, not trusted from the token: a token outlives a
    // removed staff member by up to its lifetime otherwise.
    const workspace = await this.prisma.workspace.findUnique({
      where: { id: workspaceId },
      select: {
        kind: true,
        staff: { where: { userId }, select: { role: true } },
        stores: { select: { id: true } },
      },
    });
    const member = workspace?.staff[0];
    if (!workspace || !member) throw new UnauthorizedException();

    const allStores = workspace.stores.map((s) => s.id);
    if (storeId && !allStores.includes(storeId)) throw new UnauthorizedException();

    req.user = {
      userId,
      workspaceId,
      kind: workspace.kind,
      role: member.role,
      storeIds: storeId ? [storeId] : allStores,
      writeStoreId: storeId,
    };
    return true;
  }

  private extractBearer(req: Request): string | undefined {
    const [type, token] = req.headers.authorization?.split(' ') ?? [];
    return type === 'Bearer' ? token : undefined;
  }
}
