/** Self-check for the Colissimo phone and state mapping. Run after `npm run build -w apps/api`. */
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const { colissimoEvent } = require('../apps/api/dist/couriers/providers/colissimo.provider.js');
const { tunisianPhone } = require('../apps/api/dist/couriers/parcel-text.js');

assert.equal(tunisianPhone('55 445 544'), '55445544');
assert.equal(tunisianPhone('+216 55-445-544'), '55445544');
assert.equal(tunisianPhone('0021655445544'), '55445544');
assert.equal(tunisianPhone('5544554'), null);
assert.equal(tunisianPhone('216554455'), null);

assert.equal(colissimoEvent('En attente'), null);
assert.equal(colissimoEvent('Enleve'), 'IN_TRANSIT');
assert.equal(colissimoEvent('Au depot'), 'IN_TRANSIT');
assert.equal(colissimoEvent('Livré'), 'DELIVERED');
assert.equal(colissimoEvent(' livre  paye '), 'DELIVERED');
assert.equal(colissimoEvent('Retour Expediteur'), null);
assert.equal(colissimoEvent('Retour definitif'), 'RETURNED');
assert.equal(colissimoEvent('Supprime'), null);

console.log('colissimo mapping: all checks passed');
