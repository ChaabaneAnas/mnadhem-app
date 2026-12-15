'use server';

import { getLocale } from 'next-intl/server';
import { acceptInvite, prisma } from '@mnadhem/database';
import { auth, unstable_update } from '@/auth';
import { redirect } from '@/i18n/navigation';

/** Joins the invite's workspace and opens it. Errors come back as a query code. */
export async function joinWorkspace(token: string): Promise<void> {
  const [session, locale] = await Promise.all([auth(), getLocale()]);
  if (!session?.user?.id) {
    redirect({ href: { pathname: '/sign-in', query: { callbackUrl: `/${locale}/invite/${token}` } }, locale });
    return;
  }
  const result = await acceptInvite(prisma, token, session.user.id);
  if ('error' in result) {
    redirect({ href: { pathname: `/invite/${token}`, query: { error: result.error } }, locale });
    return;
  }
  await unstable_update({ scope: { workspaceId: result.workspaceId, storeId: null } } as never);
  redirect({ href: '/orders', locale });
}
