import { createHash, randomBytes } from 'node:crypto';
import { StaffRole, type Prisma, type PrismaClient } from '../generated/prisma';

type Db = PrismaClient | Prisma.TransactionClient;

/** How long an invite link works. */
export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export const hashInviteToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** A new link token (shown once) and the hash to store. */
export function newInviteToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, tokenHash: hashInviteToken(token) };
}

export type InviteError = 'INVITE_INVALID' | 'INVITE_USED' | 'INVITE_EXPIRED';

const RANK: Record<StaffRole, number> = { OWNER: 3, ADMIN: 2, STAFF: 1 };

/** The invite behind a link, without using it; for the "Join <workspace>" page. */
export async function findInvite(db: Db, token: string) {
  const invite = await db.invite.findUnique({
    where: { tokenHash: hashInviteToken(token) },
    include: { workspace: { select: { id: true, name: true } } },
  });
  if (!invite) return { error: 'INVITE_INVALID' as const };
  if (invite.usedAt) return { error: 'INVITE_USED' as const };
  if (invite.expiresAt < new Date()) return { error: 'INVITE_EXPIRED' as const };
  return { invite };
}

/**
 * Uses an invite link: the user becomes staff of its workspace with its role,
 * or keeps a higher role they already have. Single use, even when two people
 * open the link at once: the conditional update lets one through.
 */
export async function acceptInvite(
  db: PrismaClient,
  token: string,
  userId: string,
): Promise<{ workspaceId: string } | { error: InviteError }> {
  const found = await findInvite(db, token);
  if (!found.invite) return { error: found.error };
  const { invite } = found;

  return db.$transaction(async (tx) => {
    const claimed = await tx.invite.updateMany({
      where: { id: invite.id, usedAt: null, expiresAt: { gt: new Date() } },
      data: { usedAt: new Date() },
    });
    if (claimed.count === 0) return { error: 'INVITE_USED' as const };

    const existing = await tx.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId: invite.workspaceId, userId } },
    });
    if (!existing)
      await tx.workspaceMember.create({ data: { workspaceId: invite.workspaceId, userId, role: invite.role } });
    else if (RANK[invite.role] > RANK[existing.role])
      await tx.workspaceMember.update({ where: { id: existing.id }, data: { role: invite.role } });
    return { workspaceId: invite.workspaceId };
  });
}
