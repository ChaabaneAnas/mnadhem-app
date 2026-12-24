// Run: npx tsx src/couriers/providers/first-delivery.provider.spec.ts  (a plain assert script; the API has no test runner)
import assert from 'node:assert/strict';
import { areasIn, findLocality, firstDeliveryState, type Locality } from './first-delivery.provider';

const area = (locality_id: number, locality_name: string, delegation_name: string, governorate_name: string): Locality => ({
  locality_id, locality_name, delegation_name, governorate_name,
});
const list = [
  area(1, 'Sousse Médina', 'Sousse', 'Sousse'),
  area(2, 'Khezama', 'Sousse', 'Sousse'),
  area(3, 'Cité Nour', 'Msaken', 'Sousse'),
  area(4, 'Cité Nour', 'Kalaa Kebira', 'Sousse'),
  area(5, 'Dahmani', 'Dahmani', 'Le Kef'),
  area(6, 'Centre Denden', 'Denden', 'La Manouba'),
  area(8, 'Dahmani', 'Dahmani', 'Le Kef'),
  area(7, 'Khezama', 'Ailleurs', 'Tunis'),
];
const id = (governorate: string, commune: string | null) => findLocality(list, governorate, commune)?.locality_id ?? null;

assert.equal(id('Sousse', ' sousse  medina '), 1, 'accents, case and spaces do not matter');
assert.equal(id('Sousse', 'Khezama'), 2, 'only this governorate counts');
assert.equal(id('Sousse', 'Sousse'), null, 'a delegation with several areas is never guessed');
assert.equal(id('Sousse', 'Cité Nour'), null, 'two areas share the name');
assert.equal(id('Sousse', 'Cité Nour (Msaken)'), 3);
assert.equal(id('Kef', 'Dahmani (Dahmani)'), 5, 'listed twice is still one place');
assert.equal(id('Manouba', 'Denden'), 6, 'a delegation with one area is enough');
assert.equal(id('Sousse', null), null);
// Everything the form suggests must be accepted back.
for (const governorate of ['Sousse', 'Kef', 'Manouba', 'Tunis'])
  for (const { label, locality } of areasIn(list, governorate)) assert.equal(findLocality(list, governorate, label)?.locality_name, locality.locality_name, label);

const event = (state: string) => firstDeliveryState(state).event;
assert.equal(event('Enlevé'), 'IN_TRANSIT');
assert.equal(event('Livré'), 'DELIVERED');
assert.equal(event('Rtn définitif'), 'RETURNED');
for (const state of ['En attente', 'Retour Expéditeur', 'Retour reçu', 'Rtn dépôt', 'Echange', 'A vérifier', 'Retour enlevé', '???'])
  assert.equal(event(state), null, state);
assert.equal(firstDeliveryState('Demande d’enlèvement assignée').pickupStatus, 'PICKUP_REQUESTED');
assert.equal(firstDeliveryState('En attente').pickupStatus, null);
assert.equal(firstDeliveryState('Supprimé').deleted, true);
