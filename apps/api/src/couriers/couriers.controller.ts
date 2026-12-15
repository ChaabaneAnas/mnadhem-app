import { Body, Controller, Get, Param, Patch, Post, Put, UseGuards } from '@nestjs/common';
import { StaffRole } from '@mnadhem/database';
import { JwtGuard } from '../common/guards/jwt.guard';
import { StaffRoles, StaffRolesGuard } from '../common/guards/staff-roles.guard';
import { WorkspaceId } from '../common/decorators/user.decorator';
import { CouriersService } from './couriers.service';
import { UpdateAramexAccountDto, UpdateColissimoAccountDto } from './dto/courier-account.dto';
import { CreateManualCarrierDto, UpdateManualCarrierDto } from './dto/manual-carrier.dto';

/**
 * The carriers a workspace ships with, for all its stores. It has at most one account per automatic
 * carrier, so those routes carry no id; manual carriers are many, so theirs do.
 * Any staff can read them (to ship); only OWNER/ADMIN change them (spec 5).
 */
@Controller('couriers')
@UseGuards(JwtGuard, StaffRolesGuard)
export class CouriersController {
  constructor(private readonly service: CouriersService) {}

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

  /** Current Aramex settings, with secrets reduced to "configured or not". */
  @Get('aramex')
  get(@WorkspaceId() workspaceId: string) {
    return this.service.get(workspaceId);
  }

  @StaffRoles(StaffRole.OWNER, StaffRole.ADMIN)
  @Put('aramex')
  save(@Body() dto: UpdateAramexAccountDto, @WorkspaceId() workspaceId: string) {
    return this.service.save(dto, workspaceId);
  }

  /** Verifies the saved credentials against Aramex and records the result. */
  @StaffRoles(StaffRole.OWNER, StaffRole.ADMIN)
  @Post('aramex/test')
  test(@WorkspaceId() workspaceId: string) {
    return this.service.test(workspaceId);
  }

  @Get('colissimo')
  getColissimo(@WorkspaceId() workspaceId: string) {
    return this.service.getColissimo(workspaceId);
  }

  @StaffRoles(StaffRole.OWNER, StaffRole.ADMIN)
  @Put('colissimo')
  saveColissimo(@Body() dto: UpdateColissimoAccountDto, @WorkspaceId() workspaceId: string) {
    return this.service.saveColissimo(dto, workspaceId);
  }

  /** Checks the tracking token against Colissimo; the add token can only be checked by a real parcel. */
  @StaffRoles(StaffRole.OWNER, StaffRole.ADMIN)
  @Post('colissimo/test')
  testColissimo(@WorkspaceId() workspaceId: string) {
    return this.service.testColissimo(workspaceId);
  }
}
