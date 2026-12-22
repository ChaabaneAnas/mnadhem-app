import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { JwtGuard } from './guards/jwt.guard';
import { StaffRolesGuard } from './guards/staff-roles.guard';
import { SecretCipherService } from './crypto/secret-cipher.service';
import { PricingService } from '../billing/pricing.service';

@Global()
@Module({
  imports: [
    JwtModule.register({
      secret: process.env['AUTH_SECRET'] ?? 'changeme-set-auth-secret-in-env',
      signOptions: { expiresIn: '7d' },
    }),
  ],
  // PricingService is here because JwtGuard reads the grace period from the live price list.
  providers: [JwtGuard, StaffRolesGuard, SecretCipherService, PricingService],
  exports: [JwtModule, JwtGuard, StaffRolesGuard, SecretCipherService, PricingService],
})
export class CommonModule {}
