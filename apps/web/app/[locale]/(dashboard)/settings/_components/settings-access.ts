import 'server-only';
import { cache } from 'react';
import { prisma } from '@mnadhem/database';
import { auth } from '@/auth';

/** Which settings sections this person sees (spec 8): Stores only for an office, Team only for OWNER/ADMIN. */
export const settingsAccess = cache(async () => {
  const session = await auth();
  const user = session?.user;
  const member = user?.activeWorkspaceId
    ? await prisma.workspaceMember.findUnique({
        where: { workspaceId_userId: { workspaceId: user.activeWorkspaceId, userId: user.id } },
        select: { role: true },
      })
    : null;
  return {
    office: user?.activeWorkspaceKind === 'FULFILLMENT',
    manager: member?.role === 'OWNER' || member?.role === 'ADMIN',
  };
});
