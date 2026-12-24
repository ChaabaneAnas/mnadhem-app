import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { JwtGuard } from '../common/guards/jwt.guard';
import { Scope } from '../common/decorators/user.decorator';
import { targetStore, type RequestScope } from '../common/scope';
import { OrdersService } from './orders.service';
import { OrderFulfillmentService } from './order-fulfillment.service';
import { ManualFulfillmentService } from './manual-fulfillment.service';
import { CreateOrderDto } from './dto/create-order.dto';
import { UpdateAddressDto } from './dto/update-address.dto';
import { BulkOrderIdsDto, GenerateAwbsDto } from './dto/fulfillment.dto';
import { SetOrderStatusDto, ShipOrdersDto } from './dto/manual-fulfillment.dto';
import { ListOrdersQueryDto } from './dto/list-orders.dto';

@Controller('orders')
@UseGuards(JwtGuard)
export class OrdersController {
  constructor(
    private readonly service: OrdersService,
    private readonly fulfillment: OrderFulfillmentService,
    private readonly manual: ManualFulfillmentService,
  ) {}

  /** Manual order creation with immediate stock reservation — primary path for User B merchants. */
  @Post('manual')
  createManual(@Body() dto: CreateOrderDto, @Scope() scope: RequestScope) {
    return this.service.createManual(dto, targetStore(scope, dto.storeId));
  }

  /** Generic order creation without stock reservation — reserved for future storefront webhook ingestion. */
  @Post()
  create(@Body() dto: CreateOrderDto, @Scope() scope: RequestScope) {
    return this.service.create(dto, targetStore(scope, dto.storeId));
  }

  @Get()
  findAll(@Scope() scope: RequestScope, @Query() query: ListOrdersQueryDto) {
    return this.service.findAll(scope.storeIds, query);
  }

  /** Orders per store and status, for the tabs: the lists themselves are paged. */
  @Get('counts')
  counts(@Scope() scope: RequestScope) {
    return this.service.counts(scope.storeIds);
  }

  // ── Fulfillment actions ──────────────────────────────────────────────────
  //
  // All of them take a list and report `{ succeeded, skipped }` rather than
  // failing on the first ineligible order, so the merchant can select a whole
  // filtered page. Declared before `GET :id` and `POST :id/...` would collide —
  // Nest matches in declaration order, so literal paths come first.

  /** Books labels for the selected PENDING orders with the chosen, or only, automatic carrier. */
  @Post('awb')
  generateAwbs(
    @Body() dto: GenerateAwbsDto,
    @Scope() scope: RequestScope,
  ) {
    return this.fulfillment.generateAwbs(dto.orderIds, scope.storeIds, scope.workspaceId, dto.courierAccountId);
  }

  /** Reads the carrier's state for this store's open parcels now, instead of waiting for the next poll. */
  @Post('sync-status')
  syncStatuses(@Scope() scope: RequestScope) {
    return this.fulfillment.syncStatuses(scope.storeIds);
  }

  /** Requests courier collection for the selected READY_FOR_SHIPMENT orders. */
  @Post('pickup')
  requestPickups(
    @Body() dto: BulkOrderIdsDto,
    @Scope() scope: RequestScope,
  ) {
    return this.fulfillment.requestPickups(dto.orderIds, scope.storeIds, scope.workspaceId);
  }

  /**
   * Merges the selected orders' labels into one PDF, returned base64 in JSON
   * rather than streamed: the caller is a Next.js server action, which cannot
   * forward a binary stream, and this keeps the skipped-order reporting
   * identical to the other two bulk actions.
   */
  @Post('labels/print')
  printLabels(@Body() dto: BulkOrderIdsDto, @Scope() scope: RequestScope) {
    return this.fulfillment.printLabels(dto.orderIds, scope.storeIds);
  }

  /** The merchant handed these parcels to a carrier, with or without a label. */
  @Post('ship')
  ship(
    @Body() dto: ShipOrdersDto,
    @Scope() scope: RequestScope,
  ) {
    return this.manual.ship(dto, scope.storeIds, scope.workspaceId, scope.userId);
  }

  /** Records the outcome of parcels in transit: delivered or returned. */
  @Post('status')
  setStatus(
    @Body() dto: SetOrderStatusDto,
    @Scope() scope: RequestScope,
  ) {
    return this.manual.setStatus(dto, scope.storeIds, scope.userId);
  }

  @Get(':id')
  findOne(@Param('id') id: string, @Scope() scope: RequestScope) {
    return this.service.findOne(id, scope.storeIds);
  }

  /** Single-order AWB. The bulk endpoint above handles a selection. */
  @Post(':id/awb')
  generateAwb(
    @Param('id') id: string,
    @Scope() scope: RequestScope,
  ) {
    return this.fulfillment.generateAwbs([id], scope.storeIds, scope.workspaceId);
  }

  /** Public tracking page for this order's parcel, or null. */
  @Get(':id/tracking')
  tracking(@Param('id') id: string, @Scope() scope: RequestScope) {
    return this.fulfillment.trackingUrl(id, scope.storeIds);
  }

  @Patch(':id/address')
  updateAddress(@Param('id') id: string, @Body() dto: UpdateAddressDto, @Scope() scope: RequestScope) {
    return this.service.updateAddress(id, dto, scope.storeIds);
  }

  /** Cancels a PENDING_FULFILLMENT order and releases its stock reservation. */
  @Patch(':id/cancel')
  cancel(@Param('id') id: string, @Scope() scope: RequestScope) {
    return this.service.cancel(id, scope.storeIds);
  }

  /** Soft-deletes an order. Releases stock reservation if still PENDING_FULFILLMENT. */
  @Delete(':id')
  remove(@Param('id') id: string, @Scope() scope: RequestScope) {
    return this.service.remove(id, scope.storeIds);
  }
}
