'use server';

import bcrypt from 'bcryptjs';
import { prisma } from '@mnadhem/database';
import { signIn } from '@/auth';

/** `null` never actually reaches the client on success — the redirect does. */
export type SignUpResult = { error: 'missing_fields' | 'email_taken' } | null;

/**
 * Returns the failure instead of redirecting to `?error=`, so the form can show
 * it in place rather than round-tripping through the URL.
 *
 * The store itself is created during onboarding, once we know the customer type.
 */
export async function signUpWithCredentials(values: {
  name: string;
  email: string;
  password: string;
  locale: string;
  /** Where to land after sign-up, e.g. back on an invite link. Same-site paths only. */
  callbackUrl?: string;
}): Promise<SignUpResult> {
  const name = values.name.trim();
  const email = values.email.toLowerCase().trim();
  const { password, locale } = values;

  // The form checks the same rules; this is the boundary a direct POST reaches.
  // Name limits match updateAccountName; bcrypt ignores bytes past 72, so cap the input.
  const valid =
    name.length >= 2 && name.length <= 80 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254 &&
    password.length >= 8 && password.length <= 128;
  if (!valid) return { error: 'missing_fields' };

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) return { error: 'email_taken' };

  const passwordHash = await bcrypt.hash(password, 12);
  try {
    await prisma.user.create({ data: { name, email, passwordHash, locale } });
  } catch (err) {
    // Two sign-ups with one e-mail at the same moment: the unique index decides.
    if ((err as { code?: string }).code === 'P2002') return { error: 'email_taken' };
    throw err;
  }

  // Throws Next's redirect on success, which propagates to the caller.
  const back = values.callbackUrl?.startsWith('/') && !values.callbackUrl.startsWith('//') ? values.callbackUrl : null;
  await signIn('credentials', { email, password, redirectTo: back ?? `/${locale}/onboarding` });

  return null;
}
