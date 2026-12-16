import 'server-only';
import { cache } from 'react';
import { prisma, type WorkspaceKind } from '@mnadhem/database';

/** Where a session points: a workspace, and one of its stores or all of them (null). */
export interface SessionScope {
  workspaceId: string;
  workspaceName: string;
  workspaceKind: WorkspaceKind;
  storeId: string | null;
  storeName: string | null;
}

export interface ReachableWorkspace {
  id: string;
  name: string;
  kind: WorkspaceKind;
  /** Not archived, oldest first. */
  stores: { id: string; name: string }[];
}

/**
 * Every workspace the user is staff of, with the stores the switcher offers.
 * Once per request: the session check and the dashboard layout both need it.
 */
export const reachableWorkspaces = cache(async (userId: string): Promise<ReachableWorkspace[]> => {
  const rows = await prisma.workspaceMember.findMany({
    where: { userId },
    orderBy: { joinedAt: 'asc' },
    select: {
      workspace: {
        select: {
          id: true,
          name: true,
          kind: true,
          stores: { where: { archivedAt: null }, select: { id: true, name: true }, orderBy: { createdAt: 'asc' } },
        },
      },
    },
  });
  return rows.map((r) => r.workspace);
});

/**
 * The scope to open with, or the one asked for if the user may use it. A solo
 * merchant always works in their one store; an office opens on "All stores".
 * Null when the user has no workspace (onboarding) or asked for one they lost.
 */
export async function resolveScope(
  userId: string,
  wanted?: { workspaceId: string; storeId: string | null },
): Promise<SessionScope | null> {
  const workspaces = await reachableWorkspaces(userId);
  const ws = wanted ? workspaces.find((w) => w.id === wanted.workspaceId) : workspaces[0];
  if (!ws) return null;

  let store: { id: string; name: string } | null = null;
  if (ws.kind === 'MERCHANT') store = ws.stores[0] ?? null;
  else if (wanted?.storeId) {
    store = ws.stores.find((s) => s.id === wanted.storeId) ?? null;
    if (!store) return null;
  }
  return {
    workspaceId: ws.id,
    workspaceName: ws.name,
    workspaceKind: ws.kind,
    storeId: store?.id ?? null,
    storeName: store?.name ?? null,
  };
}
