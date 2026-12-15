import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { JwtGuard } from '../common/guards/jwt.guard';
import { Scope } from '../common/decorators/user.decorator';
import type { RequestScope } from '../common/scope';
import { VariantsService } from './variants.service';
import { CreateVariantDto } from './dto/create-variant.dto';
import { UpdateVariantDto } from './dto/update-variant.dto';
import { StockAdjustmentDto } from './dto/stock-adjustment.dto';

@Controller()
@UseGuards(JwtGuard)
export class VariantsController {
  constructor(private readonly service: VariantsService) {}

  @Post('products/:productId/variants')
  create(
    @Param('productId') productId: string,
    @Body() dto: CreateVariantDto,
    @Scope() scope: RequestScope,
  ) {
    return this.service.create(productId, dto, scope.storeIds);
  }

  @Get('products/:productId/variants')
  findAll(@Param('productId') productId: string, @Scope() scope: RequestScope) {
    return this.service.findAll(productId, scope.storeIds);
  }

  @Get('variants/:id')
  findOne(@Param('id') id: string, @Scope() scope: RequestScope) {
    return this.service.findOne(id, scope.storeIds);
  }

  @Patch('variants/:id')
  update(
    @Param('id') id: string,
    @Body() dto: UpdateVariantDto,
    @Scope() scope: RequestScope,
  ) {
    return this.service.update(id, dto, scope.storeIds);
  }

  @Patch('variants/:id/stock')
  adjustStock(
    @Param('id') id: string,
    @Body() dto: StockAdjustmentDto,
    @Scope() scope: RequestScope,
  ) {
    return this.service.adjustStock(id, dto, scope.storeIds);
  }

  @Delete('variants/:id')
  remove(@Param('id') id: string, @Scope() scope: RequestScope) {
    return this.service.remove(id, scope.storeIds);
  }
}
