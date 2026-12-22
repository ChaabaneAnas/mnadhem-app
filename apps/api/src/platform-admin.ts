/**
 * Makes an account a platform admin, or stops it being one:
 *
 *   npm run platform-admin --workspace apps/api -- grant you@example.com
 *   npm run platform-admin --workspace apps/api -- revoke you@example.com
 *
 * Granting again issues a new authenticator key (lost phone) and ends open
 * console sessions. Runs the built file, so the API must have been built once.
 */
import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import { prisma } from '@mnadhem/database';
import { SecretCipherService } from './common/crypto/secret-cipher.service';
import { base32 } from './common/crypto/totp';

async function main() {
  const [action, rawEmail] = process.argv.slice(2);
  const email = rawEmail?.trim().toLowerCase();
  if ((action !== 'grant' && action !== 'revoke') || !email)
    throw new Error('Usage: platform-admin grant|revoke <email>');

  const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (!user) throw new Error(`No account uses ${email}. Nothing was changed.`);

  if (action === 'revoke') {
    await prisma.$transaction([
      prisma.user.update({ where: { id: user.id }, data: { isPlatformAdmin: false } }),
      prisma.adminTotp.deleteMany({ where: { userId: user.id } }),
    ]);
    console.log(`${email} is no longer an admin.`);
    return;
  }

  const secret = randomBytes(20);
  const totp = {
    secret: new SecretCipherService().encrypt(secret.toString('hex')),
    enrolledAt: new Date(),
    lastStep: null,
    failures: 0,
    lockedUntil: null,
  };
  await prisma.$transaction([
    prisma.user.update({ where: { id: user.id }, data: { isPlatformAdmin: true } }),
    prisma.adminTotp.upsert({ where: { userId: user.id }, create: { userId: user.id, ...totp }, update: totp }),
  ]);
  console.log(`${email} is now an admin.

In your authenticator app, choose "Enter a setup key" and type:

  Account: Mnadhem
  Key:     ${base32(secret).match(/.{4}/g)!.join(' ')}
  Type:    Time-based

This key is shown only once. Anyone who has it can make your codes, so do not save or share it.`);
}

main()
  .catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
