import { ForbiddenException, HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { SecretCipherService } from '../common/crypto/secret-cipher.service';
import { matchTotp } from '../common/crypto/totp';
import type { AdminPass } from '../common/guards/platform-admin.guard';
import { PrismaService } from '../prisma/prisma.service';

const MAX_FAILURES = 5;
const LOCK_MS = 15 * 60_000;
const PASS_SECONDS = 12 * 3600;

@Injectable()
export class AdminCodeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly cipher: SecretCipherService,
  ) {}

  /** Trades an authenticator code for the pass that opens the console. */
  async verify(adminId: string, code: string): Promise<{ pass: string; expiresIn: number }> {
    // Returned rather than thrown inside: a throw would roll the failure count back.
    const result = await this.prisma.$transaction(async (tx) => {
      // Locked, so codes sent at the same moment are counted one by one and none is used twice.
      await tx.$queryRaw`SELECT 1 FROM "AdminTotp" WHERE "userId" = ${adminId} FOR UPDATE`;
      const totp = await tx.adminTotp.findUniqueOrThrow({ where: { userId: adminId } });
      if (totp.lockedUntil && totp.lockedUntil > new Date()) return 'locked';

      const step = matchTotp(Buffer.from(this.cipher.decrypt(totp.secret), 'hex'), code, totp.lastStep);
      if (step === null) {
        const locked = totp.failures + 1 >= MAX_FAILURES;
        await tx.adminTotp.update({
          where: { userId: adminId },
          data: locked
            ? { failures: 0, lockedUntil: new Date(Date.now() + LOCK_MS) }
            : { failures: { increment: 1 } },
        });
        return locked ? 'locked' : 'invalid';
      }
      await tx.adminTotp.update({
        where: { userId: adminId },
        data: { lastStep: step, failures: 0, lockedUntil: null },
      });
      return totp.enrolledAt;
    });

    if (result === 'locked')
      throw new HttpException({ code: 'ADMIN_CODE_LOCKED', message: 'Too many wrong codes' }, HttpStatus.TOO_MANY_REQUESTS);
    if (result === 'invalid') throw new ForbiddenException({ code: 'ADMIN_CODE_INVALID', message: 'Wrong or used code' });

    const claims: AdminPass = { purpose: 'admin-console', adminId, enrolledAt: result.getTime() };
    return { pass: await this.jwt.signAsync(claims, { expiresIn: PASS_SECONDS }), expiresIn: PASS_SECONDS };
  }
}
