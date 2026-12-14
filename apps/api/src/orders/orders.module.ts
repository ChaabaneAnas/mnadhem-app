import { Module } from '@nestjs/common';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { OrderFulfillmentService } from './order-fulfillment.service';
import { ManualFulfillmentService } from './manual-fulfillment.service';
import { WebhooksModule } from '../webhooks/webhooks.module';
import { CouriersModule } from '../couriers/couriers.module';

@Module({
  // WebhooksModule for the inventory state machine (stock and status changes),
  // CouriersModule for the carrier registry the fulfillment actions call out through.
  imports: [WebhooksModule, CouriersModule],
  controllers: [OrdersController],
  providers: [OrdersService, OrderFulfillmentService, ManualFulfillmentService],
})
export class OrdersModule {}
