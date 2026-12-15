import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { JwtGuard } from '../common/guards/jwt.guard';
import { Scope } from '../common/decorators/user.decorator';
import type { RequestScope } from '../common/scope';
import { ShipmentsService } from './shipments.service';
import { RemitBulkDto, SetRemittedDto } from './dto/remit.dto';

@Controller('shipments')
@UseGuards(JwtGuard)
export class ShipmentsController {
  constructor(private readonly service: ShipmentsService) {}

  /**
   * Delivered parcels the courier still owes cash on.
   *
   * Declared before `GET :id` — Nest matches routes in declaration order, so the
   * other way round this path is swallowed as an id and 404s.
   */
  @Get('awaiting-remittance')
  awaitingRemittance(@Scope() scope: RequestScope) {
    return this.service.listAwaitingRemittance(scope.storeIds);
  }

  /** Records one courier settlement covering many parcels. */
  @Post('remit')
  remitBulk(@Body() dto: RemitBulkDto, @Scope() scope: RequestScope) {
    return this.service.remitBulk(dto.shipmentIds, scope.storeIds);
  }

  /** Marks a single parcel paid or, with `remitted: false`, undoes that. */
  @Patch(':id/remit')
  setRemitted(
    @Param('id') id: string,
    @Body() dto: SetRemittedDto,
    @Scope() scope: RequestScope,
  ) {
    return this.service.setRemitted(id, dto.remitted, scope.storeIds);
  }

  @Get(':id')
  findOne(@Param('id') id: string, @Scope() scope: RequestScope) {
    return this.service.findOne(id, scope.storeIds);
  }
}
