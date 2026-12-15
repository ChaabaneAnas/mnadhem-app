'use server';

import { revalidatePath } from 'next/cache';
import { auth, unstable_update } from '@/auth';
import { codedError } from '@/lib/api';
import { resolveScope } from '@/lib/scopes';

/**
 * Points the session at another workspace, or another of its stores (null =
 * all stores). Checked here and again in the session callback: the switcher's
 * list may be stale, and a removed member must not get back in through it.
 */
export async function switchScope(workspaceId: string, storeId: string | null): Promise<void> {
  const session = await auth();
  if (!session?.user?.id) throw codedError('UNAUTHORIZED');
  if (!(await resolveScope(session.user.id, { workspaceId, storeId }))) throw codedError('SCOPE_NOT_FOUND');
  await unstable_update({ scope: { workspaceId, storeId } } as never);
  revalidatePath('/', 'layout');
}
