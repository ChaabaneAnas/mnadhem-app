'use client';

import { useCallback } from 'react';
import { useTranslations } from 'next-intl';

/**
 * Error carrying a stable backend error code (e.g. `ORDER_NOT_FOUND`).
 * Server-side errors carry the code in `digest` too (see `codedError`), because
 * production builds redact `message`; `useErrorMessage` maps it to a
 * translated string. Unknown codes fall back to `errors.unknown`.
 */
export class ApiError extends Error {
  constructor(public readonly code: string) {
    super(code);
    this.name = 'ApiError';
  }
}

/** Extracts the error code from a thrown value, or takes a bare code such as a bulk skip reason. */
export function errorCode(err: unknown): string {
  if (typeof err === 'string') return err || 'unknown';
  if (err instanceof ApiError) return err.code;
  if (err instanceof Error) {
    return (err as Error & { digest?: string }).digest || err.message || 'unknown';
  }
  return 'unknown';
}

/**
 * Hook returning a translator for thrown API errors. Maps a backend code to
 * its localized message, falling back to a generic message for unknown codes.
 *
 * Memoized so the returned function keeps a stable identity across renders.
 * Without this it is a new closure every render, and any caller that lists it
 * in a `useCallback`/`useEffect` dependency array re-runs that effect on every
 * render — which is an infinite request loop when the effect fetches.
 */
export function useErrorMessage() {
  const t = useTranslations('errors');
  return useCallback(
    (err: unknown): string => {
      const code = errorCode(err);
      return t.has(code) ? t(code) : t('unknown');
    },
    [t],
  );
}
