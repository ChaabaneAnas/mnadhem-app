import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { BulkOrderIdsDto } from './fulfillment.dto';

export class ShipOrderDto {
  @IsString()
  orderId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  trackingNumber?: string;
}

export class ShipOrdersDto {
  /** Needed only for orders that have no label yet; the others keep their carrier. */
  @IsOptional()
  @IsString()
  courierAccountId?: string;

  @IsArray()
  @ArrayNotEmpty({ message: 'NO_ORDERS_SELECTED' })
  @ArrayMaxSize(200, { message: 'TOO_MANY_ORDERS_SELECTED' })
  @ValidateNested({ each: true })
  @Type(() => ShipOrderDto)
  orders!: ShipOrderDto[];
}

export class SetOrderStatusDto extends BulkOrderIdsDto {
  @IsIn(['DELIVERED', 'RETURNED'])
  event!: 'DELIVERED' | 'RETURNED';
}
