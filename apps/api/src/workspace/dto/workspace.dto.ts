import { IsBoolean, IsEnum, IsOptional, IsString, Matches, MinLength } from 'class-validator';
import { StaffRole } from '@mnadhem/database';

const SLUG = /^[a-z0-9-]+$/;

export class UpdateWorkspaceDto {
  @IsOptional() @IsString() @MinLength(2) name?: string;
  @IsOptional() @IsString() @Matches(SLUG, { message: 'SLUG_INVALID_FORMAT' }) slug?: string;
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
