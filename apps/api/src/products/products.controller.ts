import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { JwtGuard } from '../common/guards/jwt.guard';
import { Scope } from '../common/decorators/user.decorator';
import { targetStore, type RequestScope } from '../common/scope';
import { ProductsService } from './products.service';
import { BulkCreateDto } from './dto/bulk-create.dto';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';

@Controller('products')
@UseGuards(JwtGuard)
export class ProductsController {
  constructor(private readonly service: ProductsService) {}

  /** Bulk-create products from CSV-parsed rows. Skips rows with existing SKUs (idempotent). */
  @Post('bulk-create')
  bulkCreate(@Body() dto: BulkCreateDto, @Scope() scope: RequestScope) {
    return this.service.bulkCreate(dto, targetStore(scope, dto.storeId));
  }

  @Post()
  create(@Body() dto: CreateProductDto, @Scope() scope: RequestScope) {
    return this.service.create(dto, targetStore(scope, dto.storeId));
  }

  @Get()
  findAll(@Scope() scope: RequestScope) {
    return this.service.findAll(scope.storeIds);
  }

  @Get(':id')
  findOne(@Param('id') id: string, @Scope() scope: RequestScope) {
    return this.service.findOne(id, scope.storeIds);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() dto: UpdateProductDto,
    @Scope() scope: RequestScope,
  ) {
    return this.service.update(id, dto, scope.storeIds);
  }

  @Delete(':id')
  remove(@Param('id') id: string, @Scope() scope: RequestScope) {
    return this.service.remove(id, scope.storeIds);
  }
}
