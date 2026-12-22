import { Body, Controller, Delete, Get, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import { AllowExpired, JwtGuard } from '../common/guards/jwt.guard';
import { AdminId, PlatformAdminGuard, WithoutAdminPass } from '../common/guards/platform-admin.guard';
import { Scope } from '../common/decorators/user.decorator';
import type { RequestScope } from '../common/scope';
import { BillingService } from './billing.service';
import { AdminService } from './admin.service';
import { AdminCodeService } from './admin-code.service';
import { PricingService } from './pricing.service';
import {
  ChangePlanDto,
  CustomPriceDto,
  DeclarePaymentDto,
  ExtendDaysDto,
  ListAuditQueryDto,
  ListPaymentsQueryDto,
  ListSubscriptionsQueryDto,
  PriceListDraftDto,
  RecordCashDto,
  SaveNoteDto,
  ScheduleDto,
  VerifyCodeDto,
} from './billing.dto';

/** The workspace's own subscription. Open after expiry, so a read-only account can still pay. */
@Controller('billing')
@UseGuards(JwtGuard)
@AllowExpired()
export class BillingController {
  constructor(private readonly service: BillingService) {}

  @Get()
  get(@Scope() scope: RequestScope) {
    return this.service.get(scope);
  }

  @Post('payments')
  declare(@Scope() scope: RequestScope, @Body() dto: DeclarePaymentDto) {
    return this.service.declare(scope, dto);
  }
}

/** For the people running Mnadhem. Every change is written to the audit log. */
@Controller('admin')
@UseGuards(PlatformAdminGuard)
export class AdminBillingController {
  constructor(
    private readonly billing: BillingService,
    private readonly admin: AdminService,
    private readonly pricing: PricingService,
    private readonly codes: AdminCodeService,
  ) {}

  /** The second step of signing in: an authenticator code for a 12-hour pass. */
  @Post('verify-code')
  @WithoutAdminPass()
  verifyCode(@AdminId() adminId: string, @Body() dto: VerifyCodeDto) {
    return this.codes.verify(adminId, dto.code);
  }

  /** 200 for a platform admin, 403 for anyone else, with how many payments wait for review (the menu badge). */
  @Get('me')
  async me() {
    return { admin: true, pending: await this.admin.pendingCount() };
  }

  @Get('overview')
  overview() {
    return this.admin.overview();
  }

  // ── Payments ──

  @Get('payments')
  listPayments(@Query() query: ListPaymentsQueryDto) {
    return this.billing.listPayments(query.status);
  }

  @Post('payments/:id/confirm')
  confirm(@Param('id') id: string, @AdminId() adminId: string) {
    return this.billing.confirm(id, adminId);
  }

  @Post('payments/:id/reject')
  reject(@Param('id') id: string, @AdminId() adminId: string, @Body() body: { reason?: string }) {
    return this.billing.reject(id, adminId, typeof body?.reason === 'string' ? body.reason.slice(0, 300) : undefined);
  }

  // ── Subscriptions and workspaces ──

  @Get('subscriptions')
  subscriptions(@Query() query: ListSubscriptionsQueryDto) {
    return this.admin.subscriptions(query);
  }

  @Get('workspaces/:id')
  workspace(@Param('id') id: string) {
    return this.admin.workspace(id);
  }

  @Post('workspaces/:id/payments')
  async recordCash(@Param('id') id: string, @Body() dto: RecordCashDto, @AdminId() adminId: string) {
    await this.billing.recordCash(id, dto, adminId);
    return this.admin.workspace(id);
  }

  @Post('workspaces/:id/extend')
  extend(@Param('id') id: string, @Body() dto: ExtendDaysDto, @AdminId() adminId: string) {
    return this.admin.extendDays(id, dto, adminId);
  }

  @Post('workspaces/:id/plan')
  changePlan(@Param('id') id: string, @Body() dto: ChangePlanDto, @AdminId() adminId: string) {
    return this.admin.changePlan(id, dto, adminId);
  }

  @Post('workspaces/:id/custom-price')
  customPrice(@Param('id') id: string, @Body() dto: CustomPriceDto, @AdminId() adminId: string) {
    return this.admin.setCustomPrice(id, dto, adminId);
  }

  @Put('workspaces/:id/note')
  note(@Param('id') id: string, @Body() dto: SaveNoteDto, @AdminId() adminId: string) {
    return this.admin.saveNote(id, dto.note, adminId);
  }

  // ── Price lists ──

  @Get('pricing')
  pricingOverview() {
    return this.pricing.overview();
  }

  @Put('pricing/draft')
  saveDraft(@Body() dto: PriceListDraftDto, @AdminId() adminId: string) {
    return this.pricing.saveDraft(dto, adminId);
  }

  @Delete('pricing/draft')
  async discardDraft() {
    await this.pricing.discardDraft();
    return { ok: true };
  }

  @Post('pricing/draft/schedule')
  schedule(@Body() dto: ScheduleDto, @AdminId() adminId: string) {
    return this.pricing.schedule(new Date(dto.effectiveFrom), adminId, dto.reason);
  }

  @Post('pricing/:id/unschedule')
  unschedule(@Param('id') id: string, @AdminId() adminId: string) {
    return this.pricing.unschedule(id, adminId);
  }

  // ── Audit ──

  @Get('audit')
  auditLog(@Query() query: ListAuditQueryDto) {
    return this.admin.auditLog(query);
  }
}
