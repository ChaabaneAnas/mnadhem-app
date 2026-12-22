import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  NotEquals,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { PaymentMethod, PaymentStatus, Plan, WorkspaceKind } from '@mnadhem/database';

const trim = () => Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value));
const toInt = () => Transform(({ value }: { value: unknown }) => (typeof value === 'string' && value !== '' ? Number(value) : value));

/** A transfer or D17 payment the merchant says they made; waits for review. */
export class DeclarePaymentDto {
  @IsEnum(Plan) plan!: Plan;
  @IsInt({ message: 'PERIOD_INVALID' }) months!: number;
  @IsIn([PaymentMethod.BANK_TRANSFER, PaymentMethod.D17], { message: 'PAYMENT_METHOD_INVALID' }) method!: PaymentMethod;
  @trim() @IsString() @MinLength(3, { message: 'PAYMENT_REFERENCE_REQUIRED' }) @MaxLength(120) reference!: string;
  /** The total the merchant was shown. */
  @IsInt() amountMillimes!: number;
}

/** Cash handed to us, recorded by a platform admin and confirmed at once. Any length: admins are not bound to the offer. */
export class RecordCashDto {
  @IsEnum(Plan) plan!: Plan;
  @IsInt({ message: 'PERIOD_INVALID' }) @Min(1, { message: 'PERIOD_INVALID' }) @Max(36, { message: 'PERIOD_INVALID' }) months!: number;
  @IsOptional() @trim() @IsString() @MaxLength(120) reference?: string;
}

export class ListPaymentsQueryDto {
  @IsOptional() @IsEnum(PaymentStatus) status?: PaymentStatus;
}

// ── Price lists ─────────────────────────────────────────────────────────────

export class PlanPriceDto {
  @IsEnum(Plan) plan!: Plan;
  @trim() @IsString() @MinLength(1) @MaxLength(40) name!: string;
  @IsInt() @Min(0) @Max(100_000_000) monthlyMillimes!: number;
  @ValidateIf((_, v) => v !== null) @IsInt() @Min(1) orders!: number | null;
  @IsBoolean() visible!: boolean;
}

export class PeriodOptionDto {
  @IsInt() @Min(1) @Max(36) months!: number;
  @IsInt() @Min(0) @Max(90) discountPct!: number;
  @IsBoolean() offered!: boolean;
}

export class PriceListDraftDto {
  @IsArray() @ValidateNested({ each: true }) @Type(() => PlanPriceDto) plans!: PlanPriceDto[];
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(12) @ValidateNested({ each: true }) @Type(() => PeriodOptionDto) periods!: PeriodOptionDto[];
  @IsInt() @Min(0) @Max(90) trialDays!: number;
  @IsInt() @Min(0) @Max(60) graceDays!: number;
  @IsInt() @Min(0) @Max(60) warnDays!: number;
}

export class ScheduleDto {
  @IsDateString() effectiveFrom!: string;
  @IsOptional() @trim() @IsString() @MaxLength(300) reason?: string;
}

// ── Subscriptions and workspaces ────────────────────────────────────────────

export const SUBSCRIPTION_VIEWS = ['all', 'paying', 'trial', 'ending', 'grace', 'readonly', 'overlimit'] as const;
export type SubscriptionView = (typeof SUBSCRIPTION_VIEWS)[number];

export class ListSubscriptionsQueryDto {
  @IsOptional() @IsIn(SUBSCRIPTION_VIEWS) view?: SubscriptionView;
  @IsOptional() @IsEnum(Plan) plan?: Plan;
  @IsOptional() @IsEnum(WorkspaceKind) kind?: WorkspaceKind;
  @IsOptional() @trim() @IsString() @MaxLength(80) q?: string;
  @IsOptional() @toInt() @IsInt() @Min(1) page?: number;
  /** Every matching row, for the CSV export. */
  @IsOptional() @IsIn(['1']) all?: '1';
}

/** A reason is required for every change made without a payment. */
class Reasoned {
  @trim() @IsString() @MinLength(3, { message: 'REASON_REQUIRED' }) @MaxLength(300) reason!: string;
}

export class ExtendDaysDto extends Reasoned {
  /** Negative takes days away. */
  @IsInt() @Min(-366) @Max(366) @NotEquals(0) days!: number;
}

export class ChangePlanDto extends Reasoned {
  @IsEnum(Plan) plan!: Plan;
}

export class CustomPriceDto extends Reasoned {
  /** Null takes the custom price away. */
  @ValidateIf((_, v) => v !== null) @IsInt() @Min(0) @Max(100_000_000) monthlyMillimes!: number | null;
}

export class SaveNoteDto {
  @IsString() @MaxLength(4000) note!: string;
}

export class VerifyCodeDto {
  /** Wrong shapes are counted as wrong codes, not refused here. */
  @IsString() @MaxLength(20) code!: string;
}

export class ListAuditQueryDto {
  @IsOptional() @IsString() workspaceId?: string;
  @IsOptional() @IsString() action?: string;
  /** Entries older than this one (its createdAt, ISO). */
  @IsOptional() @IsDateString() before?: string;
}
