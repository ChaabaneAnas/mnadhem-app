import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { StaffRole } from '@mnadhem/database';
import { JwtGuard } from '../common/guards/jwt.guard';
import { StaffRoles, StaffRolesGuard } from '../common/guards/staff-roles.guard';
import { WorkspaceId } from '../common/decorators/user.decorator';
import { CouriersService } from './couriers.service';
import { CourierRegistryService } from './courier-registry.service';
import { AreasQueryDto } from './dto/areas-query.dto';
import { CreateManualCarrierDto, UpdateManualCarrierDto } from './dto/manual-carrier.dto';

/**
 * The carriers a workspace ships with, for all its stores. It has at most one account per automatic
 * carrier, so those routes carry no id; manual carriers are many, so theirs do.
 * Any staff can read them (to ship); only OWNER/ADMIN change them (spec 5).
 */
@Controller('couriers')
@UseGuards(JwtGuard, StaffRolesGuard)
export class CouriersController {
  constructor(
    private readonly service: CouriersService,
    private readonly registry: CourierRegistryService,
  ) {}

  @Get()
  list(@WorkspaceId() workspaceId: string) {
    return this.service.list(workspaceId);
  }

  @StaffRoles(StaffRole.OWNER, StaffRole.ADMIN)
  @Post('manual')
  createManual(@Body() dto: CreateManualCarrierDto, @WorkspaceId() workspaceId: string) {
    return this.service.createManual(dto, workspaceId);
  }

  @StaffRoles(StaffRole.OWNER, StaffRole.ADMIN)
  @Patch('manual/:id')
  updateManual(
    @Param('id') id: string,
    @Body() dto: UpdateManualCarrierDto,
    @WorkspaceId() workspaceId: string,
  ) {
    return this.service.updateManual(id, dto, workspaceId);
  }

  /** The ready-made carriers, with secrets reduced to "saved or not". */
  @Get('catalog')
  catalog(@WorkspaceId() workspaceId: string) {
    return this.service.catalog(workspaceId);
  }

  /** Area names to suggest in the order form; empty when no carrier needs an exact one. */
  @Get('areas')
  areas(@Query() { governorate }: AreasQueryDto, @WorkspaceId() workspaceId: string) {
    return this.registry.areas(workspaceId, governorate);
  }

  /** `body` is checked against the carrier's own fields in the catalog, not a DTO. */
  @StaffRoles(StaffRole.OWNER, StaffRole.ADMIN)
  @Post(':courier/connect')
  @HttpCode(200)
  connect(
    @Param('courier') courier: string,
    @Body() body: Record<string, unknown>,
    @WorkspaceId() workspaceId: string,
  ) {
    return this.service.connect(courier, body, workspaceId);
  }

  @StaffRoles(StaffRole.OWNER, StaffRole.ADMIN)
  @Post(':courier/turn-off')
  @HttpCode(200)
  turnOff(@Param('courier') courier: string, @WorkspaceId() workspaceId: string) {
    return this.service.turnOff(courier, workspaceId);
  }
}
