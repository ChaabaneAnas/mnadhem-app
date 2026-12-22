'use server';

import { cookies } from 'next/headers';
import { getLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { ADMIN_PASS_COOKIE, adminRequest } from '@/lib/api';

/** Returns the failure's code; success redirects to the console. */
export async function submitAdminCode(_previous: string | null, form: FormData): Promise<string | null> {
  // Authenticator apps show "123 456".
  const code = String(form.get('code') ?? '').replace(/\s/g, '');
  let result: { pass: string; expiresIn: number };
  try {
    result = await adminRequest('/admin/verify-code', { method: 'POST', body: JSON.stringify({ code }) });
  } catch (err) {
    const { digest } = err as { digest?: string };
    if (!digest) throw err;
    return digest;
  }
  (await cookies()).set(ADMIN_PASS_COOKIE, result.pass, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: result.expiresIn,
  });
  redirect({ href: '/admin', locale: await getLocale() });
  return null;
}
