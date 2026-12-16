import { IsBoolean, IsEmail, IsEnum, IsOptional, IsString, Length, Matches, MinLength } from 'class-validator';
import { Transform } from 'class-transformer';
import { StaffRole } from '@mnadhem/database';

const SLUG = /^[a-z0-9-]+$/;

export class UpdateWorkspaceDto {
  @IsOptional() @IsString() @MinLength(2) name?: string;
  @IsOptional() @IsString() @Matches(SLUG, { message: 'SLUG_INVALID_FORMAT' }) slug?: string;
}

/** Trimmed; a blank field is saved as empty (null), so it can be cleared. */
const BlankAsNull = (): PropertyDecorator =>
  Transform(({ value }: { value: unknown }) => {
    if (typeof value !== 'string') return value;
    const trimmed = value.trim();
    return trimmed === '' ? null : trimmed;
  });

/** The workspace's pickup address. Omitted fields keep their value. */
export class UpdatePickupDto {
  @IsOptional() @BlankAsNull() @IsString() pickupCompany?: string | null;
  @IsOptional() @BlankAsNull() @IsString() pickupContactName?: string | null;
  @IsOptional() @BlankAsNull() @IsString() pickupPhone?: string | null;
  @IsOptional() @BlankAsNull() @IsString() pickupCellPhone?: string | null;
  // Aramex refuses a shipment without a usable email (REQ24): catch a bad one here.
  @IsOptional() @BlankAsNull() @IsEmail({}, { message: 'EMAIL_INVALID' }) pickupEmail?: string | null;
  @IsOptional() @BlankAsNull() @IsString() pickupLine1?: string | null;
  @IsOptional() @BlankAsNull() @IsString() pickupCity?: string | null;
  @IsOptional() @BlankAsNull() @IsString() pickupStateCode?: string | null;
  @IsOptional() @BlankAsNull() @IsString() pickupPostCode?: string | null;
  @IsOptional() @BlankAsNull() @Length(2, 2, { message: 'ARAMEX_COUNTRY_INVALID' }) pickupCountryCode?: string | null;
}

export class CreateStoreDto {
  @IsString() @MinLength(2) name!: string;
  @IsString() @Matches(SLUG, { message: 'SLUG_INVALID_FORMAT' }) slug!: string;
}

export class UpdateStoreDto {
  @IsOptional() @IsString() @MinLength(2) name?: string;
  @IsOptional() @IsString() @Matches(SLUG, { message: 'SLUG_INVALID_FORMAT' }) slug?: string;
  /** true archives the store, false brings it back. */
  @IsOptional() @IsBoolean() archived?: boolean;
}

export class CreateInviteDto {
  @IsEnum(StaffRole) role!: StaffRole;
}

export class UpdateMemberDto {
  @IsEnum(StaffRole) role!: StaffRole;
}
