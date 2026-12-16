import { Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { JwtGuard } from '../common/guards/jwt.guard';
import { Scope } from '../common/decorators/user.decorator';
import type { RequestScope } from '../common/scope';
import { StatsService } from './stats.service';
import { StatsSnapshotService } from './stats-snapshot.service';

@Controller('stats')
@UseGuards(JwtGuard)
export class StatsController {
  constructor(
    private readonly service: StatsService,
    private readonly snapshots: StatsSnapshotService,
  ) {}

  /** Current KPIs (floating capital, low stock, to-pack) plus the order trend. */
  @Get('summary')
  summary(@Scope() scope: RequestScope) {
    return this.service.summary(scope.storeIds);
  }

  /** Counts shown beside the navigation items. */
  @Get('nav-counts')
  navCounts(@Scope() scope: RequestScope) {
    return this.service.navCounts(scope.storeIds);
  }

  /** Daily order volume + COD value for the last `days` days (default 7). */
  @Get('timeseries')
  timeseries(@Scope() scope: RequestScope, @Query('days') days?: string) {
    return this.service.timeseries(scope.storeIds, days ? parseInt(days, 10) : 7);
  }

  /** Historical snapshot metrics for the last `days` days (default 7). */
  @Get('snapshots')
  snapshotHistory(@Scope() scope: RequestScope, @Query('days') days?: string) {
    return this.service.snapshots(scope.storeIds, days ? parseInt(days, 10) : 7);
  }

  /** Manually capture today's snapshot for each store in scope (testing / backfill). */
  @Post('snapshot/run')
  async runSnapshot(@Scope() scope: RequestScope) {
    for (const id of scope.storeIds) await this.snapshots.captureForTenant(id);
    return { captured: scope.storeIds.length };
  }
}
