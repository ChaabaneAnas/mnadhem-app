// Run: npx tsx src/billing/dates.spec.ts  (a plain assert script; the API has no test runner)
import assert from 'node:assert/strict';
import { addMonths, monthStart } from '@mnadhem/database';

const plus = (iso: string, n: number) => addMonths(new Date(iso), n).toISOString();
assert.equal(plus('2027-01-31T10:00:00.000Z', 1), '2027-02-28T10:00:00.000Z');
assert.equal(plus('2028-01-31T10:00:00.000Z', 1), '2028-02-29T10:00:00.000Z');
assert.equal(plus('2026-12-22T10:00:00.000Z', 3), '2027-03-22T10:00:00.000Z');

// Midnight in Tunisia is 23:00 UTC the day before.
assert.equal(monthStart(new Date('2026-12-31T22:59:00Z')).toISOString(), '2026-11-30T23:00:00.000Z');
assert.equal(monthStart(new Date('2026-12-31T23:30:00Z')).toISOString(), '2026-12-31T23:00:00.000Z');
console.log('dates ok');
