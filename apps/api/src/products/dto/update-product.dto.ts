import { OmitType, PartialType } from '@nestjs/mapped-types';
import { CreateProductDto } from './create-product.dto';

/** A product never moves to another store. */
export class UpdateProductDto extends PartialType(OmitType(CreateProductDto, ['storeId'] as const)) {}
