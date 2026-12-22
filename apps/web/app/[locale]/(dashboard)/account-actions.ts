'use server';

import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { prisma } from '@mnadhem/database';
import { auth, signOut, unstable_update } from '@/auth';
import { ADMIN_PASS_COOKIE, codedError } from '@/lib/api';

export async function signOutAction(): Promise<void> {
  (await cookies()).delete(ADMIN_PASS_COOKIE);
  await signOut({ redirectTo: '/sign-in' });
}

/** The signed-in person's own name. Their email is their login and stays as it is. */
export async function updateAccountName(name: string): Promise<void> {
  const session = await auth();
  if (!session?.user?.id) throw codedError('UNAUTHORIZED');
  const trimmed = name.trim();
  if (trimmed.length < 2 || trimmed.length > 80) throw codedError('NAME_INVALID');
  await prisma.user.update({ where: { id: session.user.id }, data: { name: trimmed } });
  // The rail shows the name from the session, so the token takes the new one too.
  await unstable_update({ name: trimmed } as never);
  revalidatePath('/', 'layout');
}
