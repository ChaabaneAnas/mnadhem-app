import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { AuthenticatedRequest } from '../guards/jwt.guard';

/** The request's scope (user, workspace, role, stores). Same object as `@Scope()`. */
export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) =>
    ctx.switchToHttp().getRequest<AuthenticatedRequest>().user,
);

/** What this request may touch: see RequestScope. */
export const Scope = CurrentUser;

/** The workspace of the session: owner of its carrier accounts and staff. */
export const WorkspaceId = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) =>
    ctx.switchToHttp().getRequest<AuthenticatedRequest>().user?.workspaceId,
);
