// Run: npx tsx src/common/crypto/totp.spec.ts  (a plain assert script; the API has no test runner)
import assert from 'node:assert/strict';
import { base32, matchTotp, totpCode } from './totp';

// RFC 6238 appendix B, SHA-1, cut to 6 digits.
const secret = Buffer.from('12345678901234567890');
for (const [seconds, code] of [
  [59, '287082'],
  [1111111109, '081804'],
  [1111111111, '050471'],
  [1234567890, '005924'],
  [2000000000, '279037'],
  [20000000000, '353130'],
] as const)
  assert.equal(totpCode(secret, Math.floor(seconds / 30)), code);

const now = 1111111111_000;
const step = Math.floor(now / 30_000);
assert.equal(matchTotp(secret, '050471', null, now), step);
assert.equal(matchTotp(secret, '050471', step - 1, now), step);
assert.equal(matchTotp(secret, '050471', step, now), null, 'used once already');
assert.equal(matchTotp(secret, '050471', null, now + 30_000), step, 'one step late');
assert.equal(matchTotp(secret, '050471', null, now + 60_000), null, 'two steps late');
assert.equal(matchTotp(secret, '050472', null, now), null);
assert.equal(matchTotp(secret, '٠٥٠٤٧١', null, now), null);

// RFC 4648 section 10.
assert.equal(base32(Buffer.from('foobar')), 'MZXW6YTBOI');
assert.equal(base32(Buffer.from('foob')), 'MZXW6YQ');
console.log('totp ok');
