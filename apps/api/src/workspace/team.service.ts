import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { INVITE_TTL_MS, StaffRole, newInviteToken } from '@mnadhem/database';
import { PrismaService } from '../prisma/prisma.service';
import type { RequestScope } from '../common/scope';

const forbidden = () =>
  new ForbiddenException({ code: 'INSUFFICIENT_PERMISSIONS', message: 'Insufficient permissions' });

/**
 * Staff and their invite links. Spec 5: OWNER does everything; ADMIN manages
 * STAFF only; the OWNER can be neither removed nor demoted.
 */
@Injectable()
export class TeamService {
  constructor(private readonly prisma: PrismaService) {}

  async list(scope: RequestScope) {
    const [members, invites] = await Promise.all([
      this.prisma.workspaceMember.findMany({
        where: { workspaceId: scope.workspaceId },
        select: { id: true, userId: true, role: true, joinedAt: true, user: { select: { name: true, email: true } } },
        orderBy: { joinedAt: 'asc' },
      }),
      this.prisma.invite.findMany({
        where: { workspaceId: scope.workspaceId, usedAt: null, expiresAt: { gt: new Date() } },
        select: { id: true, role: true, expiresAt: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    return {
      members: members.map(({ user, ...m }) => ({ ...m, name: user.name, email: user.email })),
      invites,
    };
  }

  /** The token is returned this once; only its hash is kept. */
  async invite(scope: RequestScope, role: StaffRole) {
    this.assertCanGrant(scope, role);
    const { token, tokenHash } = newInviteToken();
    const invite = await this.prisma.invite.create({
      data: {
        workspaceId: scope.workspaceId,
        role,
        tokenHash,
        expiresAt: new Date(Date.now() + INVITE_TTL_MS),
        createdById: scope.userId,
      },
    });
    return { id: invite.id, role, token, expiresAt: invite.expiresAt };
  }

  async revokeInvite(scope: RequestScope, id: string) {
    const invite = await this.prisma.invite.findFirst({ where: { id, workspaceId: scope.workspaceId, usedAt: null } });
    if (!invite) throw new NotFoundException({ code: 'INVITE_NOT_FOUND', message: 'Invite not found' });
    this.assertCanGrant(scope, invite.role);
    await this.prisma.invite.delete({ where: { id } });
    return { revoked: true };
  }

  async changeRole(scope: RequestScope, memberId: string, role: StaffRole) {
    const member = await this.managed(scope, memberId);
    this.assertCanGrant(scope, role);
    return this.prisma.workspaceMember.update({
      where: { id: member.id },
      data: { role },
      select: { id: true, role: true },
    });
  }

  /** Access ends on the member's next request: the guard checks membership every time. */
  async remove(scope: RequestScope, memberId: string) {
    const member = await this.managed(scope, memberId);
    await this.prisma.workspaceMember.delete({ where: { id: member.id } });
    return { removed: true };
  }

  /** A member the caller may change: never the OWNER, and an ADMIN only by the OWNER. */
  private async managed(scope: RequestScope, memberId: string) {
    const member = await this.prisma.workspaceMember.findFirst({ where: { id: memberId, workspaceId: scope.workspaceId } });
    if (!member) throw new NotFoundException({ code: 'MEMBER_NOT_FOUND', message: 'Member not found' });
    if (member.role === StaffRole.OWNER)
      throw new ForbiddenException({ code: 'CANNOT_CHANGE_OWNER', message: 'The owner cannot be changed or removed.' });
    if (member.role === StaffRole.ADMIN && scope.role !== StaffRole.OWNER) throw forbidden();
    return member;
  }

  /** There is one OWNER; only the OWNER makes admins. */
  private assertCanGrant(scope: RequestScope, role: StaffRole) {
    if (role === StaffRole.OWNER) throw forbidden();
    if (role === StaffRole.ADMIN && scope.role !== StaffRole.OWNER) throw forbidden();
  }
}
