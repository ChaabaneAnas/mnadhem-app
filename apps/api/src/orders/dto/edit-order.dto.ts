import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsISO8601, IsOptional, IsString, MinLength, ValidateNested } from 'class-validator';
import { OrderItemDto } from './create-order.dto';

export class EditOrderDto {
  /** The version being edited, so one person's save cannot silently undo another's. */
  @IsISO8601() updatedAt!: string;

  @IsString() @MinLength(1) customerName!: string;
  @IsString() @MinLength(1) customerPhone!: string;
  @IsString() @MinLength(1) wilaya!: string;
  @IsOptional() @IsString() commune?: string;
  @IsOptional() @IsString() address?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => OrderItemDto)
  items!: OrderItemDto[];
}
