import 'server-only';
import { cookies } from 'next/headers';
import { getLocale } from 'next-intl/server';
import { SignJWT } from 'jose';
import { auth } from '@/auth';
import { redirect } from '@/i18n/navigation';

const secret = new TextEncoder().encode(process.env.AUTH_SECRET!);
const API_URL = process.env.API_URL ?? 'http://localhost:3000';

/** Holds the pass an authenticator code was traded for; see AdminCodeService in apps/api. */
export const ADMIN_PASS_COOKIE = 'admin-pass';

async function getToken(claims: { userId: string; activeWorkspaceId?: string; activeStoreId?: string | null }): Promise<string> {
  return new SignJWT(claims)
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(secret);
}

/**
 * Next strips error messages from production builds but passes `digest`
 * through, so the code travels in both. `useErrorMessage` translates it.
 */
export function codedError(code: string): Error {
  return Object.assign(new Error(code), { digest: code });
}

export async function apiRequest<T = unknown>(
  path: string,
  options?: RequestInit,
): Promise<T> {
  const session = await auth();
  if (!session?.user?.id || !session.user.activeWorkspaceId) {
    throw new Error('Not authenticated or no active workspace');
  }

  const { id: userId, activeWorkspaceId, activeStoreId } = session.user;
  return send<T>(path, await getToken({ userId, activeWorkspaceId, activeStoreId }), options);
}

/**
 * For /admin routes: needs no workspace, and carries the console pass. Without
 * a valid pass (first visit, or 12 hours on) the admin is sent to enter a code.
 */
export async function adminRequest<T = unknown>(path: string, options?: RequestInit): Promise<T> {
  const session = await auth();
  if (!session?.user?.id) throw codedError('UNAUTHORIZED');

  const pass = (await cookies()).get(ADMIN_PASS_COOKIE)?.value;
  try {
    return await send<T>(path, await getToken({ userId: session.user.id }), {
      ...options,
      headers: pass ? { 'x-admin-pass': pass } : undefined,
    });
  } catch (err) {
    if ((err as { digest?: string }).digest === 'ADMIN_CODE_REQUIRED')
      redirect({ href: '/admin-code', locale: await getLocale() });
    throw err;
  }
}

async function send<T>(path: string, token: string, options?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}/api/v1${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...options?.headers,
      },
    });
  } catch (err) {
    console.error('API unreachable', err);
    throw codedError('network');
  }

  if (!res.ok) {
    const body = await res.text();
    // The backend returns a stable `code` (e.g. ORDER_NOT_FOUND) that the
    // client maps to a translated message via `useErrorMessage`.
    let code = 'unknown';
    try {
      const json = JSON.parse(body) as { code?: string };
      if (json.code) code = json.code;
    } catch {
      // Non-JSON body — leave as generic 'unknown'.
    }
    throw codedError(code);
  }

  return res.json() as Promise<T>;
}
