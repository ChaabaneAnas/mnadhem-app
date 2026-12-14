/**
 * End-to-end run of the fulfillment pipeline against the local Aramex stub.
 *
 *   1) node scripts/aramex-stub.mjs
 *   2) ARAMEX_BASE_URL=http://127.0.0.1:4010 npm run dev --workspace apps/api
 *   3) npm run test:e2e
 *
 * Covers the path no test could reach before, because Aramex's sandbox refuses
 * TCP 443 from our network: save credentials -> test connection -> generate
 * AWBs -> print labels -> request pickup -> replay status webhooks -> assert the
 * stock movements.
 *
 * Everything belonging to the fixture tenant is wiped first, so the run is
 * repeatable and the expected stock numbers are absolute rather than relative.
 */
import { createHmac } from 'node:crypto';
import pkg from '@mnadhem/database';

// dist/index.js is CJS, so the named exports are only reachable off the default.
const { prisma, Courier, OrderStatus, ShipmentStatus, StoreType } = pkg;

const API = `http://localhost:${process.env.PORT ?? 3000}/api/v1`;
const AUTH_SECRET = process.env.AUTH_SECRET;
const TENANT_SLUG = 'aramex-e2e';
const WEBHOOK_SECRET = 'e2e-webhook-secret';

/** Must match scripts/aramex-stub.mjs, which rejects anything else with ERR01/ERR02. */
const STUB_ACCOUNT = {
  username: process.env.STUB_USERNAME ?? 'stub@mnadhem.local',
  password: process.env.STUB_PASSWORD ?? 'stub-password',
  accountNumber: process.env.STUB_ACCOUNT_NUMBER ?? '60000001',
  accountPin: process.env.STUB_ACCOUNT_PIN ?? '112233',
};

// Quantity is deliberately not 1: a delta that ignores quantity would otherwise
// produce the same numbers as a correct one.
const QTY = 2;
const START_PHYSICAL = 100;
const COD = '120.00';

const ORDERS = ['E2E-1', 'E2E-2', 'E2E-3'];

// ── Assertions ──────────────────────────────────────────────────────────────

let passed = 0;
const failures = [];

function check(name, condition, detail = '') {
  if (condition) {
    passed += 1;
    console.log(`  ok    ${name}`);
  } else {
    failures.push(name);
    console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

const eq = (name, actual, expected) =>
  check(name, Object.is(actual, expected), `expected ${expected}, got ${actual}`);

/**
 * `[].every(...)` is true, so a step that produced nothing would silently
 * "pass" every per-row assertion about it — which is exactly what happened the
 * first time this driver ran against a deliberately broken provider. An empty
 * collection is a failure here, never a pass.
 */
const all = (name, rows, predicate) =>
  check(
    name,
    Array.isArray(rows) && rows.length > 0 && rows.every(predicate),
    rows?.length ? '' : 'no rows to check',
  );

function section(title) {
  console.log(`\n${title}`);
}

// ── HTTP ────────────────────────────────────────────────────────────────────

const b64url = (input) =>
  Buffer.from(input).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/**
 * Mints the same HS256 token apps/web/lib/api.ts signs — the guard only reads
 * the `userId` and `activeTenantId` claims and never looks the user up, so no
 * User row is needed.
 */
function token(tenantId) {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const now = Math.floor(Date.now() / 1000);
  const payload = b64url(
    JSON.stringify({ userId: 'e2e-runner', activeTenantId: tenantId, iat: now, exp: now + 3600 }),
  );
  const signature = createHmac('sha256', AUTH_SECRET).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${signature}`;
}

async function api(method, path, body, tenantId) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token(tenantId)}`,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* non-JSON error page */
  }
  return { status: res.status, body: json, text };
}

async function webhook(body, apiKey) {
  const res = await fetch(`${API}/webhooks/${TENANT_SLUG}/aramex`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

// ── Fixtures ────────────────────────────────────────────────────────────────

async function seed() {
  const existing = await prisma.tenant.findUnique({ where: { slug: TENANT_SLUG } });
  if (existing) {
    // Explicit order rather than relying on cascade: WebhookEvent.tenant has no
    // onDelete rule, so it would block the tenant delete.
    await prisma.webhookEvent.deleteMany({ where: { tenantId: existing.id } });
    await prisma.shipment.deleteMany({ where: { order: { tenantId: existing.id } } });
    await prisma.orderItem.deleteMany({ where: { order: { tenantId: existing.id } } });
    await prisma.order.deleteMany({ where: { tenantId: existing.id } });
    await prisma.variant.deleteMany({ where: { product: { tenantId: existing.id } } });
    await prisma.product.deleteMany({ where: { tenantId: existing.id } });
    await prisma.courierAccount.deleteMany({ where: { tenantId: existing.id } });
  }

  const tenant = await prisma.tenant.upsert({
    where: { slug: TENANT_SLUG },
    update: {},
    create: { name: 'Aramex E2E Store', slug: TENANT_SLUG, storeType: StoreType.MANUAL },
  });

  // A manual order reserves its stock at creation, so the fixture starts in the
  // state the pipeline actually inherits — reserved, not free. The whole
  // PRE_TRANSIT_STATUSES guard depends on this being true.
  const reserved = QTY * ORDERS.length;
  const product = await prisma.product.create({
    data: {
      name: 'E2E Product',
      sku: 'E2E-SKU',
      tenantId: tenant.id,
      variants: {
        create: {
          name: 'Bleu / M',
          sku: 'E2E-SKU-BLEU-M',
          price: '60.00',
          stockPhysical: START_PHYSICAL,
          stockReserved: reserved,
          stockAvailable: START_PHYSICAL - reserved,
        },
      },
    },
    include: { variants: true },
  });
  const variant = product.variants[0];

  const orders = {};
  for (const reference of ORDERS) {
    orders[reference] = await prisma.order.create({
      data: {
        reference,
        codAmount: COD,
        customerName: 'Client Test',
        customerPhone: '20000000',
        wilaya: 'Sousse',
        commune: 'Kalaa Kebira',
        address: 'Avenue Habib Bourguiba',
        status: OrderStatus.PENDING_FULFILLMENT,
        tenantId: tenant.id,
        items: { create: { quantity: QTY, unitPrice: '60.00', variantId: variant.id } },
      },
    });
  }

  return { tenant, variant, orders };
}

const stockOf = async (variantId) => {
  const v = await prisma.variant.findUnique({ where: { id: variantId } });
  return { physical: v.stockPhysical, reserved: v.stockReserved, available: v.stockAvailable };
};

/**
 * Asserts the whole triple at once, plus the standing invariant
 * `available = physical - reserved`. Checking the invariant every time is what
 * turns a wrong delta into an immediate failure rather than a later mystery.
 */
async function expectStock(label, variantId, physical, reserved, available) {
  const s = await stockOf(variantId);
  check(
    `stock ${label}`,
    s.physical === physical && s.reserved === reserved && s.available === available,
    `expected ${physical}/${reserved}/${available}, got ${s.physical}/${s.reserved}/${s.available}`,
  );
  check(
    `invariant available = physical - reserved (${label})`,
    s.available === s.physical - s.reserved,
    `${s.available} != ${s.physical} - ${s.reserved}`,
  );
}

// ── Run ─────────────────────────────────────────────────────────────────────

async function main() {
  if (!AUTH_SECRET) {
    throw new Error('AUTH_SECRET is not set — run via `npm run test:e2e`, which loads apps/api/.env');
  }

  const { tenant, variant, orders } = await seed();
  const id = (ref) => orders[ref].id;
  const allIds = ORDERS.map(id);
  const reserved0 = QTY * ORDERS.length;

  console.log(`Tenant ${TENANT_SLUG} (${tenant.id})`);
  console.log(`Variant ${variant.id} @ ${START_PHYSICAL}/${reserved0}/${START_PHYSICAL - reserved0}`);

  // 1 ─ Credentials
  section('1. Save the Aramex account');
  const saved = await api(
    'PUT',
    '/couriers/aramex',
    {
      enabled: true,
      testMode: true, // irrelevant while ARAMEX_BASE_URL overrides the host
      ...STUB_ACCOUNT,
      accountEntity: 'TUN',
      accountCountryCode: 'TN',
      version: 'v1',
      productGroup: 'EXP',
      productType: 'PPX',
      codCurrency: 'TND',
      shipperCompany: 'Test Store',
      shipperContactName: 'Test Merchant',
      shipperPhone: '20000000',
      shipperCellPhone: '20000000',
      shipperEmail: 'shop@example.tn',
      shipperLine1: '12 Avenue Habib Bourguiba',
      shipperCity: 'Sousse',
      shipperPostCode: '4000',
      shipperCountryCode: 'TN',
      webhookSecret: WEBHOOK_SECRET,
    },
    tenant.id,
  );
  eq('PUT /couriers/aramex -> 200', saved.status, 200);
  check('account enabled', saved.body?.enabled === true);
  check('secrets reported as stored', saved.body?.hasPassword && saved.body?.hasAccountPin);
  check('password never echoed', !saved.text.includes(STUB_ACCOUNT.password));

  const stored = await prisma.courierAccount.findFirst({
    where: { tenantId: tenant.id, courier: Courier.ARAMEX },
  });
  check('password encrypted at rest', stored?.passwordCipher?.startsWith('v1:') === true);
  check(
    'plaintext absent from the column',
    !stored?.passwordCipher?.includes(STUB_ACCOUNT.password),
  );

  // 2 ─ Connection test
  section('2. Test connection (PrintLabel probe -> ERR40)');
  const tested = await api('POST', '/couriers/aramex/test', undefined, tenant.id);
  eq('POST /couriers/aramex/test -> 201', tested.status, 201);
  if (tested.body?.lastTestOk !== true && /aramex\.net/.test(tested.body?.lastTestError ?? '')) {
    throw new Error(
      'The API reached the real Aramex, not the stub. Restart it with ' +
        'ARAMEX_BASE_URL=http://127.0.0.1:4010 set.',
    );
  }
  check('lastTestOk', tested.body?.lastTestOk === true, tested.body?.lastTestError ?? '');

  // 3 ─ AWBs
  section('3. Generate AWBs');
  const awb = await api('POST', '/orders/awb', { orderIds: allIds }, tenant.id);
  eq('POST /orders/awb -> 201', awb.status, 201);
  eq('all three succeeded', awb.body?.succeeded, 3);
  eq('nothing skipped', awb.body?.skipped?.length, 0);

  const shipments = await prisma.shipment.findMany({
    where: { order: { tenantId: tenant.id } },
    include: { order: true },
    orderBy: { order: { reference: 'asc' } },
  });
  eq('three shipments recorded', shipments.length, 3);
  all('waybills look like Aramex numbers', shipments, (s) => /^\d{10}$/.test(s.trackingNumber));
  all('label bytes stored', shipments, (s) => s.labelPdf && s.labelPdf.length > 0);
  all('awbGeneratedAt set', shipments, (s) => s.awbGeneratedAt instanceof Date);
  all('courierAccount linked', shipments, (s) => s.courierAccountId === stored.id);
  all('courier is ARAMEX', shipments, (s) => s.courier === Courier.ARAMEX);
  all('orders advanced to READY_FOR_SHIPMENT', shipments, (s) => s.order.status === OrderStatus.READY_FOR_SHIPMENT);
  // The load-bearing one: booking a label must not touch inventory.
  await expectStock('unchanged by AWB', variant.id, START_PHYSICAL, reserved0, START_PHYSICAL - reserved0);

  section('4. Re-running AWB must not double-book');
  const again = await api('POST', '/orders/awb', { orderIds: allIds }, tenant.id);
  eq('succeeded 0', again.body?.succeeded, 0);
  check(
    'all skipped ORDER_ALREADY_HAS_AWB',
    again.body?.skipped?.length === 3 &&
      again.body.skipped.every((s) => s.reason === 'ORDER_ALREADY_HAS_AWB'),
    JSON.stringify(again.body?.skipped),
  );
  eq('still only three shipments', await prisma.shipment.count({ where: { order: { tenantId: tenant.id } } }), 3);

  // 5 ─ Labels
  section('5. Print labels');
  const printed = await api('POST', '/orders/labels/print', { orderIds: allIds }, tenant.id);
  eq('POST /orders/labels/print -> 201', printed.status, 201);
  eq('three labels merged', printed.body?.succeeded, 3);
  check('pdf returned', typeof printed.body?.pdfBase64 === 'string');
  if (printed.body?.pdfBase64) {
    const { PDFDocument } = await import('pdf-lib');
    const doc = await PDFDocument.load(Buffer.from(printed.body.pdfBase64, 'base64'));
    eq('merged pdf has one page per order', doc.getPageCount(), 3);
  }

  // 6 ─ Pickup
  section('6. Request pickup');
  const pickup = await api('POST', '/orders/pickup', { orderIds: allIds }, tenant.id);
  eq('POST /orders/pickup -> 201', pickup.status, 201);
  eq('three collected in one visit', pickup.body?.succeeded, 3);

  const afterPickup = await prisma.shipment.findMany({
    where: { order: { tenantId: tenant.id } },
    include: { order: true },
  });
  all('pickupReference stored', afterPickup, (s) => !!s.pickupReference);
  check('one shared pickup reference', new Set(afterPickup.map((s) => s.pickupReference)).size === 1);
  all('pickupScheduledAt set', afterPickup, (s) => s.pickupScheduledAt instanceof Date);
  all('orders advanced to PICKUP_REQUESTED', afterPickup, (s) => s.order.status === OrderStatus.PICKUP_REQUESTED);
  await expectStock('unchanged by pickup', variant.id, START_PHYSICAL, reserved0, START_PHYSICAL - reserved0);

  // 7 ─ Webhook authentication
  section('7. Webhook authentication');
  const tracking = Object.fromEntries(
    (await prisma.shipment.findMany({
      where: { order: { tenantId: tenant.id } },
      include: { order: true },
    })).map((s) => [s.order.reference, s.trackingNumber]),
  );

  const badKey = await webhook({ WaybillNumber: tracking['E2E-1'], Status: 'IN_TRANSIT' }, 'wrong-key');
  eq('wrong x-api-key -> 401', badKey.status, 401);
  await expectStock('untouched by rejected webhook', variant.id, START_PHYSICAL, reserved0, START_PHYSICAL - reserved0);

  section('8. Unknown tracking number is recorded, not applied');
  const unknown = await webhook({ WaybillNumber: 'NOPE-000', Status: 'DELIVERED' }, WEBHOOK_SECRET);
  eq('unknown tracking -> 200', unknown.status, 200);
  await expectStock('untouched by unmatched webhook', variant.id, START_PHYSICAL, reserved0, START_PHYSICAL - reserved0);
  const orphan = await prisma.webhookEvent.findFirst({
    where: { tenantId: tenant.id, shipmentId: null },
  });
  check('audit row written with no shipment', !!orphan);

  section("8b. Another store's parcel cannot be changed");
  // Borrow a real parcel by moving its order to a second store for one request.
  const other = await prisma.tenant.upsert({
    where: { slug: `${TENANT_SLUG}-other` },
    update: {},
    create: { name: 'Aramex E2E Other Store', slug: `${TENANT_SLUG}-other`, storeType: StoreType.MANUAL },
  });
  await prisma.order.update({ where: { id: id('E2E-3') }, data: { tenantId: other.id } });
  try {
    await webhook({ WaybillNumber: tracking['E2E-3'], Status: 'DELIVERED' }, WEBHOOK_SECRET);
    const foreign = await prisma.shipment.findFirst({ where: { trackingNumber: tracking['E2E-3'] } });
    eq('foreign shipment still PENDING', foreign.status, ShipmentStatus.PENDING);
    await expectStock('untouched by a foreign webhook', variant.id, START_PHYSICAL, reserved0, START_PHYSICAL - reserved0);
  } finally {
    await prisma.order.update({ where: { id: id('E2E-3') }, data: { tenantId: tenant.id } });
    await prisma.tenant.delete({ where: { id: other.id } });
  }

  section('8c. Order references are unique per store, not globally');
  const second = await prisma.tenant.create({
    data: {
      name: 'Aramex E2E Other Store',
      slug: `${TENANT_SLUG}-other`,
      storeType: StoreType.MANUAL,
      products: {
        create: {
          name: 'Other Product',
          variants: { create: { name: 'M', price: '60.00', stockPhysical: 5, stockAvailable: 5 } },
        },
      },
    },
    include: { products: { include: { variants: true } } },
  });
  try {
    const sameReference = {
      reference: 'E2E-1',
      codAmount: 60,
      customerName: 'Client Test',
      customerPhone: '20000000',
      wilaya: 'Sousse',
      items: [{ variantId: second.products[0].variants[0].id, quantity: 1 }],
    };
    const reused = await api('POST', '/orders/manual', sameReference, second.id);
    eq('another store can reuse the reference', reused.status, 201);
    const repeated = await api('POST', '/orders/manual', sameReference, second.id);
    eq('the same store cannot', repeated.status, 409);
    eq('reported as ORDER_REFERENCE_TAKEN', repeated.body?.code, 'ORDER_REFERENCE_TAKEN');
  } finally {
    await prisma.order.deleteMany({ where: { tenantId: second.id } });
    await prisma.tenant.delete({ where: { id: second.id } });
  }

  // 9 ─ The double-reservation guard
  section('9. IN_TRANSIT after pickup must NOT re-reserve stock');
  const inTransit = await webhook({ WaybillNumber: tracking['E2E-1'], Status: 'IN_TRANSIT' }, WEBHOOK_SECRET);
  eq('IN_TRANSIT -> 200', inTransit.status, 200);
  // Stock was reserved when the order was created; PRE_TRANSIT_STATUSES exists
  // precisely so this event advances status without moving units a second time.
  await expectStock('unmoved by IN_TRANSIT', variant.id, START_PHYSICAL, reserved0, START_PHYSICAL - reserved0);

  const s1 = await prisma.shipment.findFirst({
    where: { trackingNumber: tracking['E2E-1'] },
    include: { order: true },
  });
  eq('shipment IN_TRANSIT', s1.status, ShipmentStatus.IN_TRANSIT);
  eq('order PROCESSING', s1.order.status, OrderStatus.PROCESSING);
  const guarded = await prisma.webhookEvent.findFirst({
    where: { shipmentId: s1.id, eventType: 'IN_TRANSIT' },
  });
  check('no stockDelta recorded for the guarded event', !guarded?.stockDelta);

  // The order is PROCESSING by now, so PRE_TRANSIT_STATUSES no longer guards it.
  await webhook({ WaybillNumber: tracking['E2E-1'], Status: 'IN_TRANSIT' }, WEBHOOK_SECRET);
  await expectStock('unmoved by a repeated IN_TRANSIT', variant.id, START_PHYSICAL, reserved0, START_PHYSICAL - reserved0);

  // 10 ─ Delivery
  section('10. DELIVERED finalises the sale');
  // Sent three times at once: carriers retry, and only one copy may move stock.
  const burst = await Promise.all(
    [1, 2, 3].map(() =>
      webhook({ WaybillNumber: tracking['E2E-1'], Status: 'DELIVERED' }, WEBHOOK_SECRET),
    ),
  );
  all('every duplicate DELIVERED -> 200', burst, (r) => r.status === 200);
  // {-1,-1,0} per unit x2 units: physical and reserved both shrink, available holds.
  await expectStock('after delivery', variant.id, START_PHYSICAL - QTY, reserved0 - QTY, START_PHYSICAL - reserved0);

  const delivered = await prisma.shipment.findFirst({
    where: { trackingNumber: tracking['E2E-1'] },
    include: { order: true },
  });
  eq('shipment DELIVERED', delivered.status, ShipmentStatus.DELIVERED);
  eq('order DELIVERED', delivered.order.status, OrderStatus.DELIVERED);
  eq('collectedCash matches the COD', Number(delivered.collectedCash), Number(COD));
  check('remittance still outstanding', delivered.remittedAt === null);

  await webhook({ WaybillNumber: tracking['E2E-1'], Status: 'IN_TRANSIT' }, WEBHOOK_SECRET);
  await expectStock('unmoved by a late IN_TRANSIT', variant.id, START_PHYSICAL - QTY, reserved0 - QTY, START_PHYSICAL - reserved0);
  const settled = await prisma.order.findUnique({ where: { id: id('E2E-1') } });
  eq('late IN_TRANSIT does not reopen the order', settled.status, OrderStatus.DELIVERED);

  // 11 ─ Return
  section('11. RETURNED releases the reservation');
  await webhook({ WaybillNumber: tracking['E2E-2'], Status: 'IN_TRANSIT' }, WEBHOOK_SECRET);
  await expectStock('E2E-2 in transit', variant.id, START_PHYSICAL - QTY, reserved0 - QTY, START_PHYSICAL - reserved0);

  await webhook({ WaybillNumber: tracking['E2E-2'], Status: 'RETURNED' }, WEBHOOK_SECRET);
  // {0,-1,+1} per unit: the units come back to Ready to Sell, physical untouched.
  await expectStock(
    'after return',
    variant.id,
    START_PHYSICAL - QTY,
    reserved0 - QTY * 2,
    START_PHYSICAL - reserved0 + QTY,
  );

  await webhook({ WaybillNumber: tracking['E2E-2'], Status: 'RETURNED' }, WEBHOOK_SECRET);
  await expectStock(
    'unmoved by a repeated RETURNED',
    variant.id,
    START_PHYSICAL - QTY,
    reserved0 - QTY * 2,
    START_PHYSICAL - reserved0 + QTY,
  );

  const returned = await prisma.shipment.findFirst({
    where: { trackingNumber: tracking['E2E-2'] },
    include: { order: true },
  });
  eq('shipment RETURNED', returned.status, ShipmentStatus.RETURNED);
  eq('order RETURNED', returned.order.status, OrderStatus.RETURNED);
  check('no cash collected on a return', returned.collectedCash === null);

  // 12 ─ Audit trail
  section('12. Audit trail');
  const events = await prisma.webhookEvent.count({ where: { tenantId: tenant.id } });
  eq('one row per accepted webhook, duplicates included (the 401 writes none)', events, 11);
  all(
    'every event is ARAMEX',
    await prisma.webhookEvent.findMany({ where: { tenantId: tenant.id } }),
    (e) => e.courier === Courier.ARAMEX,
  );

  // E2E-3 is deliberately left mid-flight, holding the last reservation.
  section('13. Untouched order keeps its reservation');
  const third = await prisma.order.findUnique({ where: { id: id('E2E-3') } });
  eq('E2E-3 still PICKUP_REQUESTED', third.status, OrderStatus.PICKUP_REQUESTED);

  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length > 0) {
    console.log(failures.map((f) => `  - ${f}`).join('\n'));
    process.exitCode = 1;
  }
}

main()
  .catch((err) => {
    console.error(`\n${err.message}`);
    if (err.cause) console.error(err.cause);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
