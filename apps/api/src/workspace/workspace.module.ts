import { Module } from '@nestjs/common';
import { StoresController, TeamController, WorkspaceController } from './workspace.controller';
import { WorkspaceService } from './workspace.service';
import { TeamService } from './team.service';

@Module({
  controllers: [WorkspaceController, StoresController, TeamController],
  providers: [WorkspaceService, TeamService],
})
export class WorkspaceModule {}
