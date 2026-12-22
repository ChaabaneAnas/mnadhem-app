import { CanActivate, ExecutionContext, HttpException, HttpStatus, Injectable, SetMetadata, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { PrismaService } from '../../prisma/prisma.service';
import { PricingService } from '../../billing/pricing.service';
import type { RequestScope } from '../scope';
import { subscriptionState } from '@mnadhem/database';

const ALLOW_EXPIRED = 'allowExpired';

/** Lets a route write after the subscription has gone read-only (billing itself, so they can pay). */
export const AllowExpired = () => SetMetadata(ALLOW_EXPIRED, true);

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

export function extractBearer(req: Request): string | undefined {
  const [type, token] = req.headers.authorization?.split(' ') ?? [];
  return type === 'Bearer' ? token : undefined;
}

@Injectable()
export class JwtGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    private readonly reflector: Reflector,
    private readonly pricing: PricingService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = extractBearer(req);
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
        paidUntil: true,
        staff: { where: { userId }, select: { role: true } },
        stores: { select: { id: true } },
      },
    });
    const member = workspace?.staff[0];
    if (!workspace || !member) throw new UnauthorizedException();

    const allStores = workspace.stores.map((s) => s.id);
    if (storeId && !allStores.includes(storeId)) throw new UnauthorizedException();

    // Read-only once the grace period is over: reads still work, writes wait for a payment.
    // Courier webhooks do not pass through here, so stock keeps moving.
    if (
      !['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
      subscriptionState(workspace.paidUntil, await this.pricing.rules()) === 'READ_ONLY' &&
      !this.reflector.getAllAndOverride<boolean>(ALLOW_EXPIRED, [context.getHandler(), context.getClass()])
    )
      throw new HttpException(
        { code: 'SUBSCRIPTION_EXPIRED', message: 'Subscription expired: renew it to make changes.' },
        HttpStatus.PAYMENT_REQUIRED,
      );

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
}
