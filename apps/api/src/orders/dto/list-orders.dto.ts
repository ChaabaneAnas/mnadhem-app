import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { OrderStatus } from '@mnadhem/database';

/**
 * active: the work queue (to prepare → in transit), returned whole: it stays
 * small however old the store is, and bulk actions need all of it.
 * finished: delivered, returned, cancelled; grows forever, so it is paged.
 * all: both, paged; for search and "latest N".
 */
export const ORDER_VIEWS = ['active', 'finished', 'all'] as const;
export type OrderView = (typeof ORDER_VIEWS)[number];

export class ListOrdersQueryDto {
  @IsOptional()
  @IsIn(ORDER_VIEWS)
  view?: OrderView;

  @IsOptional()
  @IsIn(Object.values(OrderStatus))
  status?: OrderStatus;

  /** One of the session's stores; ignored rows otherwise (an empty list). */
  @IsOptional()
  @IsString()
  storeId?: string;

  /** Words matched against reference, customer name, phone and tracking number. */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  /** The id of the last order already shown; the page continues after it. */
  @IsOptional()
  @IsString()
  cursor?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @IsOptional()
  @IsString()
  wilaya?: string;
}
