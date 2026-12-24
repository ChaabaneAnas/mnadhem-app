import { Module } from '@nestjs/common';
import { CouriersController } from './couriers.controller';
import { CouriersService } from './couriers.service';
import { CourierRegistryService } from './courier-registry.service';
import { AramexProvider } from './providers/aramex.provider';
import { ColissimoProvider } from './providers/colissimo.provider';
import { FirstDeliveryProvider } from './providers/first-delivery.provider';
import { XDeliveryProvider } from './providers/x-delivery.provider';

/**
 * Outbound carrier integrations (Aramex, Colissimo, First Delivery, X-Delivery) and the per-tenant credentials behind them.
 *
 * The inbound direction lives in WebhooksModule. They share `CourierAccount` —
 * one carrier, two credentials, configured together — but nothing else.
 */
@Module({
  controllers: [CouriersController],
  providers: [CouriersService, CourierRegistryService, AramexProvider, ColissimoProvider, FirstDeliveryProvider, XDeliveryProvider],
  exports: [CourierRegistryService],
})
export class CouriersModule {}
