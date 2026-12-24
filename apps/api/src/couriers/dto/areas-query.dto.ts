import { IsString, MaxLength, MinLength } from 'class-validator';

export class AreasQueryDto {
  @IsString() @MinLength(1) @MaxLength(100) governorate!: string;
}
