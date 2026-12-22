import { Module } from '@nestjs/common';
import { PlatformAdminGuard } from '../common/guards/platform-admin.guard';
import { AdminBillingController, BillingController } from './billing.controller';
import { BillingService } from './billing.service';
import { AdminService } from './admin.service';
import { AdminCodeService } from './admin-code.service';

@Module({
  controllers: [BillingController, AdminBillingController],
  providers: [BillingService, AdminService, AdminCodeService, PlatformAdminGuard],
})
export class BillingModule {}
