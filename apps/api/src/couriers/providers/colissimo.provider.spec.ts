// Run: npx tsx src/couriers/providers/colissimo.provider.spec.ts  (a plain assert script; the API has no test runner)
import assert from 'node:assert/strict';
import { colissimoEvent, colissimoPickupStatus } from './colissimo.provider';

assert.equal(colissimoPickupStatus('En attente'), 'READY_FOR_SHIPMENT');
assert.equal(colissimoPickupStatus('A enlever'), 'PICKUP_REQUESTED');
assert.equal(colissimoPickupStatus(' À  enlever '), 'PICKUP_REQUESTED');

// "Enleve" is collected, not waiting: it must move the parcel on, never back.
assert.equal(colissimoPickupStatus('Enlevé'), null);
assert.equal(colissimoEvent('Enlevé'), 'IN_TRANSIT');
assert.equal(colissimoEvent('A enlever'), null);
assert.equal(colissimoPickupStatus('Supprime'), null);
