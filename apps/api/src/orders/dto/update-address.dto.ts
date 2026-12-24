import { IsOptional, IsString, MinLength } from 'class-validator';

export class UpdateAddressDto {
  @IsString() @MinLength(1) wilaya!: string;
  @IsOptional() @IsString() commune?: string;
  @IsOptional() @IsString() address?: string;
}
