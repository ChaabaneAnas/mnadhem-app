/**
 * End-to-end run of the X-Delivery integration against an in-process stub shaped on
 * https://x-delivery.io/api-documentation. It proves we follow the docs, not that
 * X-Delivery behaves as documented: only a real key can.
 *
 *   X_DELIVERY_BASE_URL=http://127.0.0.1:4040 npm run dev --workspace apps/api
 *   npm run test:x-delivery
 */
import { createServer } from 'node:http';
import pkg from '@mnadhem/database';
import { AUTH_SECRET, api, check, createFixtureStore, eq, expectStock, finish, section, wipeTenant } from './e2e-lib.mjs';

const { prisma, OrderStatus } = pkg;

const SLUG = 'x-delivery-e2e';
const KEY = 'stub-x-delivery-key';
const SENDER = 'stub-sender-id';

// ── Stub ────────────────────────────────────────────────────────────────────

/** Parcels the stub created, by barcode: the body it received and its current state. */
const parcels = new Map();
let nextBarcode = 103123066000;
/** What `add-parcel` does next: null, 'hang up', 'stall', 'gateway' or 'no barcode'. */
let trouble = null;
/** While set, `add-parcel` answers only once this promise resolves. */
let gate = null;

const stub = createServer(async (req, res) => {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const body = raw ? JSON.parse(raw) : null;
  const reply = (status, json) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(json));

  // The live API's own words for a missing key.
  if (req.headers['x-api-key'] !== KEY) return reply(401, { message: 'Invalid API key', error: 'Unauthorized', statusCode: 401 });

  if (req.method === 'POST' && req.url === '/add-parcel') {
    if (body.uniqueIdentifier !== SENDER) return reply(400, { message: 'uniqueIdentifier invalide' });
    const code = String((nextBarcode += 1));
    parcels.set(code, { body, status: 'CREATED' });
    if (gate) await gate;
    const now = trouble;
    trouble = null;
    if (now === 'hang up') return req.socket.destroy();
    // Starts answering, then never finishes.
    if (now === 'stall') return res.writeHead(200, { 'Content-Type': 'application/json' }).write('{"barcode":');
    if (now === 'gateway') return res.writeHead(502).end('Bad Gateway');
    if (now === 'no barcode') return reply(200, {});
    return reply(200, { barcode: code });
  }
  if (req.method === 'POST' && req.url === '/parcels/status') {
    // The docs type a barcode as a string here and as a number in webhooks, so it answers with numbers.
    return reply(200, body.filter((c) => parcels.has(c)).map((c) => ({ barcode: Number(c), status: parcels.get(c).status, motif: '' })));
  }
  return reply(404, { message: 'Not found' });
});

// ── Run ─────────────────────────────────────────────────────────────────────

let tenant;
let product;
let n = 0;
const call = (method, path, body) => api(method, path, body, tenant.id);

const newVariant = () =>
  prisma.variant.create({
    data: { name: `V${(n += 1)}`, price: '60.00', stockPhysical: 100, stockAvailable: 100, productId: product.id },
  });

async function newOrder(variant, over = {}) {
  const res = await call('POST', '/orders/manual', {
    reference: `X-${(n += 1)}`,
    codAmount: 120.5,
    customerName: 'Client Test',
    customerPhone: '+216 20 000 000',
    wilaya: 'Manouba',
    commune: 'borj el amri',
    items: [{ variantId: variant.id, quantity: 2 }],
    ...over,
  });
  if (res.status !== 201) throw new Error(`Could not create an order: ${res.text}`);
  return res.body;
}

const orderOf = (id) => prisma.order.findUnique({ where: { id }, include: { shipment: true } });
const label = (...orders) => call('POST', '/orders/awb', { orderIds: orders.map((o) => o.id) });
const sync = async () => (await call('POST', '/orders/sync-status')).body;
const setState = async (order, status) => {
  parcels.get((await orderOf(order.id)).shipment.trackingNumber).status = status;
};

async function main() {
  if (!AUTH_SECRET) throw new Error('AUTH_SECRET is not set — run via `npm run test:x-delivery`');
  await new Promise((resolve, reject) => stub.once('error', reject).listen(4040, '127.0.0.1', resolve));

  tenant = await createFixtureStore(SLUG);
  product = await prisma.product.create({ data: { name: 'Produit', tenantId: tenant.id } });
  const connect = (body) => call('POST', '/couriers/X_DELIVERY/connect', body);
  const account = () => prisma.courierAccount.findFirst({ where: { workspaceId: tenant.workspaceId, courier: 'X_DELIVERY' } });

  section('Connecting');
  {
    eq('the identifier is required', (await connect({ apiKey: KEY })).body?.code, 'COURIER_CREDENTIAL_MISSING');
    eq('a wrong key fails the test', (await connect({ uniqueIdentifier: SENDER, apiKey: 'wrong' })).body?.ok, false);
    eq('and nothing is saved', await account(), null);
    eq('the right key passes', (await connect({ uniqueIdentifier: SENDER, apiKey: KEY })).body?.ok, true);
    eq('the test created no parcel', parcels.size, 0);
    const saved = await account();
    check('on, and the key encrypted at rest', saved.enabled && saved.apiTokenCipher.startsWith('v1:'));
    const catalog = await call('GET', '/couriers/catalog');
    check('key never returned', !catalog.text.includes(KEY) && !catalog.text.includes('v1:'));
    const card = catalog.body?.filter((c) => c.name === 'X-Delivery');
    eq('offered once', card?.length, 1);
    check('labels and pickups on its site', card?.[0]?.connection?.labelUrl && card[0].connection.pickupUrl);
    const areas = (await call('GET', '/couriers/areas?governorate=Manouba')).body;
    check('its areas are suggested', areas?.length === 8 && areas.includes('Borj El Amri'), String(areas));
  }

  section('Parcels');
  const variant = await newVariant();
  const good = await newOrder(variant);
  {
    const badPhone = await newOrder(variant, { customerPhone: '1234' });
    const badArea = await newOrder(variant, { commune: 'Nulle part' });
    const res = await label(good, badPhone, badArea);
    eq('one parcel', res.body?.succeeded, 1);
    const reasonOf = (o) => res.body?.skipped?.find((s) => s.orderId === o.id)?.reason;
    eq('bad phone skipped', reasonOf(badPhone), 'PHONE_NOT_8_DIGITS');
    eq('unknown area skipped', reasonOf(badArea), 'AREA_NOT_RECOGNISED');
    eq('the carrier saw only the good one', parcels.size, 1);

    const order = await orderOf(good.id);
    eq('ready for shipment', order.status, OrderStatus.READY_FOR_SHIPMENT);
    const sent = parcels.get(order.shipment.trackingNumber).body;
    eq('exact spelling of the area', `${sent.governorateName}/${sent.delegationName}`, 'Mannouba/Borj El Amri');
    eq('phone reduced to 8 digits', sent.customerPhone1, '20000000');
    eq('amount and pieces as text', `${typeof sent.price} ${sent.price} ${typeof sent.quantity} ${sent.quantity}`, 'string 120.5 string 2');
    eq('reference to find it by', sent.comment, `Ref ${good.reference}`);
    await expectStock('reserved at creation, not again', variant.id, 100, 6, 94);
  }

  section('An edited order gets its parcel');
  {
    const v = await newVariant();
    const order = await newOrder(v, { commune: 'Nulle part', customerPhone: '1234' });
    eq('refused at first', (await label(order)).body?.succeeded, 0);
    const edited = await call('PATCH', `/orders/${order.id}`, {
      // The refused attempt above is itself a newer version.
      updatedAt: (await orderOf(order.id)).updatedAt,
      customerName: 'Client Test',
      customerPhone: '+216 22 333 444',
      wilaya: 'Manouba',
      commune: 'Borj El Amri',
      items: [{ variantId: v.id, quantity: 3 }],
    });
    eq('edited', edited.status, 200);
    eq('then it gets its parcel', (await label(order)).body?.succeeded, 1);
    const sent = parcels.get((await orderOf(order.id)).shipment.trackingNumber).body;
    eq('with the new details', `${sent.customerPhone1} ${sent.quantity} ${sent.price}`, '22333444 3 180');
  }

  section('While a label is being created, the order holds still');
  {
    const v = await newVariant();
    const order = await newOrder(v);
    const seen = parcels.size;
    let open;
    gate = new Promise((resolve) => (open = resolve));
    const first = label(order);
    for (let i = 0; i < 100 && parcels.size === seen; i += 1) await new Promise((r) => setTimeout(r, 50));
    eq('the carrier has been asked', parcels.size, seen + 1);

    const edit = async () =>
      call('PATCH', `/orders/${order.id}`, {
        updatedAt: (await orderOf(order.id)).updatedAt, customerName: 'Autre', customerPhone: '20000000',
        wilaya: 'Manouba', commune: 'Borj El Amri', items: [{ variantId: v.id, quantity: 2 }],
      });
    const ship = async () =>
      call('POST', '/orders/ship', { courierAccountId: (await account()).id, orders: [{ orderId: order.id }] });
    eq('no edit', (await edit()).body?.code, 'LABEL_IN_PROGRESS');
    eq('no cancel', (await call('PATCH', `/orders/${order.id}/cancel`)).body?.code, 'LABEL_IN_PROGRESS');
    eq('no delete', (await call('DELETE', `/orders/${order.id}`)).body?.code, 'LABEL_IN_PROGRESS');
    eq('no shipping by hand', (await ship()).body?.skipped?.[0]?.reason, 'LABEL_IN_PROGRESS');
    eq('no second label', (await label(order)).body?.skipped?.[0]?.reason, 'LABEL_IN_PROGRESS');
    open();
    gate = null;
    eq('the label arrives', (await first).body?.succeeded, 1);
    eq('one parcel only', parcels.size, seen + 1);
    const done = await orderOf(order.id);
    eq('ready, and free again', `${done.status} ${done.labelStartedAt}`, 'READY_FOR_SHIPMENT null');
    eq('so it can be cancelled', (await call('PATCH', `/orders/${order.id}/cancel`)).status, 200);
    await expectStock('stock given back once', v.id, 100, 0, 100);

    const twice = await newOrder(await newVariant());
    const before = parcels.size;
    const both = await Promise.all([label(twice), label(twice)]);
    eq('two requests at once: one label', both.reduce((sum, r) => sum + r.body.succeeded, 0), 1);
    eq('and one parcel', parcels.size, before + 1);

    const failed = await newOrder(await newVariant(), { commune: 'Nulle part' });
    await label(failed);
    eq('a refused label frees the order', (await call('PATCH', `/orders/${failed.id}/cancel`)).status, 200);

    const stuck = await newOrder(await newVariant());
    const startedAgo = (minutes) =>
      prisma.order.update({ where: { id: stuck.id }, data: { labelStartedAt: new Date(Date.now() - minutes * 60_000) } });
    await startedAgo(4);
    eq('4 minutes on, still held', (await label(stuck)).body?.succeeded, 0);
    await startedAgo(6);
    eq('after a crash it frees itself', (await label(stuck)).body?.succeeded, 1);
  }

  section('An answer that outlives its claim changes nothing');
  /** Runs `change` while the carrier is slow and the claim has expired, then lets the answer in. */
  async function answeredLate(order, change) {
    const seen = parcels.size;
    let open;
    gate = new Promise((resolve) => (open = resolve));
    const late = label(order);
    for (let i = 0; i < 100 && parcels.size === seen; i += 1) await new Promise((r) => setTimeout(r, 50));
    const mark = (labelStartedAt) => prisma.order.update({ where: { id: order.id }, data: { labelStartedAt } });
    const { labelStartedAt: original } = await orderOf(order.id);
    await mark(new Date(Date.now() - 6 * 60_000));
    eq('expired, so it can change', (await change()).status, 200);
    // Only the clock was faked: a mark the change left behind is still the one the late answer holds.
    if ((await orderOf(order.id)).labelStartedAt) await mark(original);
    open();
    gate = null;
    eq('the merchant is told to check', (await late).body?.skipped?.[0]?.reason, 'AWB_NOT_RECORDED');
    return orderOf(order.id);
  }
  {
    const v = await newVariant();
    const cancelled = await newOrder(v);
    let after = await answeredLate(cancelled, () => call('PATCH', `/orders/${cancelled.id}/cancel`));
    eq('still cancelled, no shipment', `${after.status} ${after.shipment}`, 'CANCELLED null');

    const deleted = await newOrder(v);
    after = await answeredLate(deleted, () => call('DELETE', `/orders/${deleted.id}`));
    eq('still deleted, no shipment', `${after.status} ${after.shipment}`, 'PENDING_FULFILLMENT null');
    await expectStock('stock given back once each', v.id, 100, 0, 100);

    const edited = await newOrder(v);
    after = await answeredLate(edited, async () =>
      call('PATCH', `/orders/${edited.id}`, {
        updatedAt: (await orderOf(edited.id)).updatedAt, customerName: 'Autre', customerPhone: '20000000',
        wilaya: 'Manouba', commune: 'Borj El Amri', items: [{ variantId: v.id, quantity: 2 }],
      }),
    );
    eq('edited, still pending, no shipment', `${after.customerName} ${after.status} ${after.shipment}`, 'Autre PENDING_FULFILLMENT null');
  }

  section('Labels and pickups are on its site');
  {
    eq('print', (await call('POST', '/orders/labels/print', { orderIds: [good.id] })).body?.skipped?.[0]?.reason, 'LABEL_ON_CARRIER_SITE');
    eq('pickup', (await call('POST', '/orders/pickup', { orderIds: [good.id] })).body?.skipped?.[0]?.reason, 'PICKUP_ON_CARRIER_SITE');
    const listed = (await call('GET', '/orders')).body?.find((o) => o.id === good.id);
    check('the list links there for both', listed?.shipment.labelUrl && listed.shipment.pickupUrl);
  }

  section('No clear answer: the merchant is told to check before retrying');
  for (const kind of ['hang up', 'stall', 'gateway', 'no barcode']) {
    const order = await newOrder(await newVariant());
    trouble = kind;
    const asked = Date.now();
    eq(kind, (await label(order)).body?.skipped?.[0]?.reason, 'PARCEL_NOT_CONFIRMED');
    check(`${kind}: given up within the limit`, Date.now() - asked < 20_000);
    eq(`${kind}: nothing recorded`, (await orderOf(order.id)).shipment, null);
  }

  section('Polled states');
  {
    eq('just created: nothing changes', (await sync())?.updated, 0);
    await setState(good, 'PENDING');
    await sync();
    eq('pickup asked for on its site', (await orderOf(good.id)).status, OrderStatus.PICKUP_REQUESTED);
    await setState(good, 'OUT_FOR_DELIVERY');
    await sync();
    eq('on its way', (await orderOf(good.id)).status, OrderStatus.PROCESSING);
    await setState(good, 'DELIVERED');
    await sync();
    eq('delivered', (await orderOf(good.id)).status, OrderStatus.DELIVERED);
    await expectStock('after delivery', variant.id, 98, 4, 94);
    const event = await prisma.webhookEvent.findFirst({ where: { tenantId: tenant.id, eventType: 'DELIVERED' } });
    eq('audited under the right carrier', `${event?.courier} ${event?.payload?.source}`, 'X_DELIVERY x-delivery-poll');
  }

  section('Only goods back with the merchant return to stock');
  {
    const v = await newVariant();
    const order = await newOrder(v);
    await label(order);
    for (const status of ['COLLECTED', 'RETURNED_AT_DEPOT', 'RETURNED_TO_DEPOT_SENDER', 'PENDING_RETURNS']) {
      await setState(order, status);
      await sync();
    }
    eq('return under way changes nothing', (await orderOf(order.id)).status, OrderStatus.PROCESSING);
    await expectStock('still reserved', v.id, 100, 2, 98);
    await setState(order, 'RETURNED_TO_SENDER');
    await sync();
    eq('returned', (await orderOf(order.id)).status, OrderStatus.RETURNED);
    await expectStock('after the return', v.id, 100, 0, 100);
  }

  section('A wrong identifier is reported, not recorded');
  {
    // Only a real parcel can reveal it, so the connection test passes.
    eq('the test cannot see it', (await connect({ uniqueIdentifier: 'wrong' })).body?.ok, true);
    const order = await newOrder(await newVariant());
    eq('skipped as a carrier error', (await label(order)).body?.skipped?.[0]?.reason, 'COURIER_API_ERROR');
    eq('no shipment', (await orderOf(order.id)).shipment, null);
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    // Left behind, its fake parcels would be polled against the real X-Delivery.
    await wipeTenant(SLUG).catch(() => {});
    finish();
    stub.close();
    await prisma.$disconnect();
  });
