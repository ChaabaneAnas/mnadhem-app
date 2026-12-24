// Run: npx tsx src/couriers/carrier-catalog.spec.ts  (a plain assert script; the API has no test runner)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AUTOMATIC_CARRIERS, BY_HAND, readFields, trackingUrlFor } from './carrier-catalog';

const automatic = Object.values(AUTOMATIC_CARRIERS);
const all = [...automatic, ...BY_HAND];

// The dashboard opens these links, so they must be https and carry the parcel's number.
assert.equal(new Set(all.map((c) => c.name.toLowerCase())).size, all.length, 'names are unique');
for (const c of all) if (c.trackingUrl) assert.match(c.trackingUrl, /^https:\/\/[^\s{}/?#]+[/?#]\S*\{number\}\S*$/, c.name);

for (const carrier of automatic) {
  for (const f of carrier.fields) {
    assert.equal(f.column.endsWith('Cipher'), f.secret === true, `${carrier.name}.${f.key}: a secret is stored encrypted`);
  }
  // Every text a carrier names exists in all three languages.
  for (const locale of ['en', 'fr', 'ar']) {
    const m = JSON.parse(readFileSync(`../web/messages/${locale}.json`, 'utf8'));
    const texts = [carrier.hint, carrier.advancedHint, ...carrier.fields.flatMap((f) => [f.label, f.hint])];
    for (const key of texts) if (key) assert.ok(m.settings[key], `${locale}: settings.${key}`);
    for (const f of carrier.fields) if (f.length) assert.ok(m.errors[f.length.error], `${locale}: errors.${f.length.error}`);
  }
}

const track = (courier: string, name: string, trackingUrlTemplate: string | null = null, trackingNumber: string | null = 'A 1') =>
  trackingUrlFor({ trackingNumber, courier: courier as never, courierAccount: { courier: courier as never, name, trackingUrlTemplate } });
assert.equal(track('ARAMEX', 'Aramex'), 'https://www.aramex.com/track/results?ShipmentNumber=A%201');
assert.equal(track('COLISSIMO', 'Colissimo'), null);
assert.equal(track('MANUAL', 'navex '), 'https://app.navex.tn/track.php?track=A%201', 'our link, whatever the case');
assert.equal(track('MANUAL', 'Navex', 'https://x.tn/{number}'), 'https://x.tn/A%201', "the merchant's link wins");
assert.equal(track('MANUAL', 'Someone else'), null);
assert.equal(track('MANUAL', 'Navex', null, null), null);

const { fields } = AUTOMATIC_CARRIERS.ARAMEX;
assert.deepEqual(readFields(fields, { username: ' a@b.tn ', password: '  ', testMode: false, enabled: true, workspaceId: 'x' }), {
  username: 'a@b.tn',
  testMode: false,
});
assert.throws(() => readFields(fields, { accountCountryCode: 'TUN' }));
assert.throws(() => readFields(fields, { username: { not: '' } }));
assert.throws(() => readFields(fields, { testMode: 'yes' }));
