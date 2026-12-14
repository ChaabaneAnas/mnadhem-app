import 'server-only';
import { SignJWT } from 'jose';
import { auth } from '@/auth';

const secret = new TextEncoder().encode(process.env.AUTH_SECRET!);
const API_URL = process.env.API_URL ?? 'http://localhost:3000';

async function getToken(userId: string, tenantId: string): Promise<string> {
  return new SignJWT({ userId, activeTenantId: tenantId })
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
  if (!session?.user?.id || !session.user.activeTenantId) {
    throw new Error('Not authenticated or no active tenant');
  }

  const token = await getToken(session.user.id, session.user.activeTenantId);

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
