import { Body, Controller, Get, Param, Patch, Post, Put, UseGuards } from '@nestjs/common';
import { JwtGuard } from '../common/guards/jwt.guard';
import { TenantId } from '../common/decorators/user.decorator';
import { CouriersService } from './couriers.service';
import { UpdateAramexAccountDto } from './dto/courier-account.dto';
import { CreateManualCarrierDto, UpdateManualCarrierDto } from './dto/manual-carrier.dto';

/**
 * The carriers a tenant ships with. A tenant has one Aramex account, so its routes
 * carry no id; manual carriers are many, so theirs do.
 */
@Controller('couriers')
@UseGuards(JwtGuard)
export class CouriersController {
  constructor(private readonly service: CouriersService) {}

  @Get()
  list(@TenantId() tenantId: string) {
    return this.service.list(tenantId);
  }

  @Post('manual')
  createManual(@Body() dto: CreateManualCarrierDto, @TenantId() tenantId: string) {
    return this.service.createManual(dto, tenantId);
  }

  @Patch('manual/:id')
  updateManual(
    @Param('id') id: string,
    @Body() dto: UpdateManualCarrierDto,
    @TenantId() tenantId: string,
  ) {
    return this.service.updateManual(id, dto, tenantId);
  }

  /** Current Aramex settings, with secrets reduced to "configured or not". */
  @Get('aramex')
  get(@TenantId() tenantId: string) {
    return this.service.get(tenantId);
  }

  @Put('aramex')
  save(@Body() dto: UpdateAramexAccountDto, @TenantId() tenantId: string) {
    return this.service.save(dto, tenantId);
  }

  /** Verifies the saved credentials against Aramex and records the result. */
  @Post('aramex/test')
  test(@TenantId() tenantId: string) {
    return this.service.test(tenantId);
  }
}
