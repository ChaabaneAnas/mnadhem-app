// Run: npx tsx src/couriers/providers/x-delivery.provider.spec.ts  (a plain assert script; the API has no test runner)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { foldText, governorateKey } from '../parcel-text';
import { X_DELIVERY_AREAS } from './x-delivery-areas';
import { xDeliveryArea, xDeliveryState } from './x-delivery.provider';

assert.deepEqual(xDeliveryArea('Manouba', ' borj el AMRI'), { governorate: 'Mannouba', delegation: 'Borj El Amri' });
assert.equal(xDeliveryArea('Sousse', 'Borj El Amri'), null, 'only this governorate counts');
assert.equal(xDeliveryArea('Sousse', null), null);

// Every governorate the order form offers must be one of theirs, and only one.
const form = readFileSync('../web/app/[locale]/(dashboard)/orders/_components/create-order-sheet.tsx', 'utf8');
const ours = [...form.match(/const WILAYAS = \[([^\]]+)\]/)![1]!.matchAll(/'([^']+)'/g)].map((m) => m[1]!);
assert.equal(ours.length, 24);
for (const wilaya of ours)
  assert.equal(Object.keys(X_DELIVERY_AREAS).filter((g) => governorateKey(g) === governorateKey(wilaya)).length, 1, wilaya);
for (const [governorate, list] of Object.entries(X_DELIVERY_AREAS))
  assert.equal(new Set(list.map(foldText)).size, list.length, `${governorate}: no two areas read the same`);

assert.equal(xDeliveryState('OUT_FOR_DELIVERY').event, 'IN_TRANSIT');
assert.equal(xDeliveryState('DELIVERED_PAID').event, 'DELIVERED');
assert.equal(xDeliveryState('RETURNED_TO_SENDER').event, 'RETURNED');
for (const status of ['CREATED', 'PENDING', 'RETURNED_AT_DEPOT', 'RETURNED_TO_DEPOT_CLIENT', 'RETURNED_TO_DEPOT_SENDER', 'PENDING_RETURNS', '?'])
  assert.equal(xDeliveryState(status).event, null, status);
assert.equal(xDeliveryState('PENDING').pickupStatus, 'PICKUP_REQUESTED');
