import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { StaffRole } from '@mnadhem/database';
import { JwtGuard } from '../common/guards/jwt.guard';
import { StaffRoles, StaffRolesGuard } from '../common/guards/staff-roles.guard';
import { Scope } from '../common/decorators/user.decorator';
import type { RequestScope } from '../common/scope';
import { WorkspaceService } from './workspace.service';
import { TeamService } from './team.service';
import { CreateInviteDto, CreateStoreDto, UpdateMemberDto, UpdateStoreDto, UpdateWorkspaceDto } from './dto/workspace.dto';

const MANAGERS = [StaffRole.OWNER, StaffRole.ADMIN];

@Controller('workspace')
@UseGuards(JwtGuard, StaffRolesGuard)
export class WorkspaceController {
  constructor(private readonly service: WorkspaceService) {}

  @Get()
  get(@Scope() scope: RequestScope) {
    return this.service.get(scope);
  }

  @StaffRoles(...MANAGERS)
  @Patch()
  update(@Scope() scope: RequestScope, @Body() dto: UpdateWorkspaceDto) {
    return this.service.update(scope, dto);
  }
}

@Controller('stores')
@UseGuards(JwtGuard, StaffRolesGuard)
export class StoresController {
  constructor(private readonly service: WorkspaceService) {}

  @Get()
  list(@Scope() scope: RequestScope) {
    return this.service.listStores(scope);
  }

  @StaffRoles(...MANAGERS)
  @Post()
  create(@Scope() scope: RequestScope, @Body() dto: CreateStoreDto) {
    return this.service.createStore(scope, dto);
  }

  @StaffRoles(...MANAGERS)
  @Patch(':id')
  update(@Scope() scope: RequestScope, @Param('id') id: string, @Body() dto: UpdateStoreDto) {
    return this.service.updateStore(scope, id, dto);
  }
}

@Controller('team')
@UseGuards(JwtGuard, StaffRolesGuard)
@StaffRoles(...MANAGERS)
export class TeamController {
  constructor(private readonly service: TeamService) {}

  @Get()
  list(@Scope() scope: RequestScope) {
    return this.service.list(scope);
  }

  @Post('invites')
  invite(@Scope() scope: RequestScope, @Body() dto: CreateInviteDto) {
    return this.service.invite(scope, dto.role);
  }

  @Delete('invites/:id')
  revoke(@Scope() scope: RequestScope, @Param('id') id: string) {
    return this.service.revokeInvite(scope, id);
  }

  @Patch('members/:id')
  changeRole(@Scope() scope: RequestScope, @Param('id') id: string, @Body() dto: UpdateMemberDto) {
    return this.service.changeRole(scope, id, dto.role);
  }

  @Delete('members/:id')
  remove(@Scope() scope: RequestScope, @Param('id') id: string) {
    return this.service.remove(scope, id);
  }
}
