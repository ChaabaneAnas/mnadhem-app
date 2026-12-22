import {
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { PrismaService } from '../../prisma/prisma.service';
import { extractBearer, type JwtPayload } from './jwt.guard';

const WITHOUT_ADMIN_PASS = 'withoutAdminPass';

/** For the route that hands out the pass. */
export const WithoutAdminPass = () => SetMetadata(WITHOUT_ADMIN_PASS, true);

/**
 * Proof that an authenticator code was accepted. It names the admin as
 * `adminId`, not `userId`, so JwtGuard refuses it as a login token.
 */
export interface AdminPass {
  purpose: 'admin-console';
  adminId: string;
  /** AdminTotp.enrolledAt, in ms: a new key ends the passes given under the old one. */
  enrolledAt: number;
}

interface AdminRequest extends Request {
  adminId: string;
}

/** The platform admin making the request. */
export const AdminId = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest<AdminRequest>().adminId,
);

/**
 * Limits a route to the people who run Mnadhem itself. Stands alone, without
 * JwtGuard: an admin needs no workspace. The flag is read on every request, so
 * revoking someone takes effect at once.
 */
@Injectable()
export class PlatformAdminGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AdminRequest>();
    const login = await this.verify<JwtPayload>(extractBearer(req));
    const userId = login?.userId ?? login?.sub;
    if (!userId) throw new UnauthorizedException();

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { isPlatformAdmin: true, adminTotp: { select: { enrolledAt: true } } },
    });
    if (!user?.isPlatformAdmin || !user.adminTotp)
      throw new ForbiddenException({ code: 'INSUFFICIENT_PERMISSIONS', message: 'Insufficient permissions' });
    req.adminId = userId;

    if (this.reflector.get<boolean>(WITHOUT_ADMIN_PASS, context.getHandler())) return true;

    const pass = await this.verify<AdminPass>(req.header('x-admin-pass'));
    if (
      pass?.purpose !== 'admin-console' ||
      pass.adminId !== userId ||
      pass.enrolledAt !== user.adminTotp.enrolledAt.getTime()
    )
      throw new ForbiddenException({ code: 'ADMIN_CODE_REQUIRED', message: 'Enter your authenticator code' });
    return true;
  }

  private verify<T extends object>(token: string | undefined): Promise<T | null> {
    return token ? this.jwt.verifyAsync<T>(token).catch(() => null) : Promise.resolve(null);
  }
}
