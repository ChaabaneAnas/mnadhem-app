import { Module } from '@nestjs/common';
import { CouriersController } from './couriers.controller';
import { CouriersService } from './couriers.service';
import { CourierRegistryService } from './courier-registry.service';
import { AramexProvider } from './providers/aramex.provider';
import { ColissimoProvider } from './providers/colissimo.provider';

/**
 * Outbound carrier integrations (Aramex, Colissimo) and the per-tenant credentials behind them.
 *
 * The inbound direction lives in WebhooksModule. They share `CourierAccount` —
 * one carrier, two credentials, configured together — but nothing else.
 */
@Module({
  controllers: [CouriersController],
  providers: [CouriersService, CourierRegistryService, AramexProvider, ColissimoProvider],
  exports: [CourierRegistryService],
})
export class CouriersModule {}
