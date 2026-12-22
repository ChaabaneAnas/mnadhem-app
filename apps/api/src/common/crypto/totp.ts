import { createHmac, timingSafeEqual } from 'node:crypto';

/** Authenticator-app codes (RFC 6238) with what every app assumes: SHA-1, 6 digits, 30 seconds. */
const STEP_MS = 30_000;

export function totpCode(secret: Buffer, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', secret).update(counter).digest();
  const offset = mac[mac.length - 1]! & 0xf;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/**
 * The step a code belongs to, or null when it is wrong or not newer than
 * `lastStep`. One step either side is accepted, for a phone clock slightly off.
 */
export function matchTotp(secret: Buffer, code: string, lastStep: number | null, now = Date.now()): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const current = Math.floor(now / STEP_MS);
  for (const step of [current - 1, current, current + 1])
    if ((lastStep === null || step > lastStep) && timingSafeEqual(Buffer.from(totpCode(secret, step)), Buffer.from(code)))
      return step;
  return null;
}

/** Base32, the form authenticator apps take a key in. */
export function base32(bytes: Buffer): string {
  const bits = [...bytes].map((b) => b.toString(2).padStart(8, '0')).join('');
  return (bits.match(/.{1,5}/g) ?? [])
    .map((chunk) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[parseInt(chunk.padEnd(5, '0'), 2)])
    .join('');
}
