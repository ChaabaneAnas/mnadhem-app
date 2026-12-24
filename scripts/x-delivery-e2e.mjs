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
/** What `add-parcel` does next: null, 'hang up', 'gateway' or 'no barcode'. */
let trouble = null;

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
    const now = trouble;
    trouble = null;
    if (now === 'hang up') return req.socket.destroy();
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

  section('Fixing a phone and address');
  {
    const order = await newOrder(await newVariant(), { commune: 'Nulle part', customerPhone: '1234' });
    const fix = (o, body, tenantId = tenant.id) => api('PATCH', `/orders/${o.id}/address`, body, tenantId);
    const right = { customerPhone: '+216 22 333 444', wilaya: 'Manouba', commune: 'Borj El Amri', address: '' };
    eq('refused at first', (await label(order)).body?.succeeded, 0);
    eq('a phone is required', (await fix(order, { ...right, customerPhone: '' })).status, 400);
    eq('a governorate is required', (await fix(order, { ...right, wilaya: '' })).status, 400);
    const other = await createFixtureStore(`${SLUG}-other`);
    eq("another store's order is not found", (await fix(order, right, other.id)).status, 404);
    eq('fixed', (await fix(order, right)).status, 200);
    eq('an emptied street is no street', (await orderOf(order.id)).address, null);
    eq('customer history follows the new phone', (await orderOf(order.id)).customerPhoneKey, '22333444');
    eq('then it gets its parcel', (await label(order)).body?.succeeded, 1);
    eq('with the new phone', parcels.get((await orderOf(order.id)).shipment.trackingNumber).body.customerPhone1, '22333444');
    const late = await fix(order, { ...right, commune: 'Oued Ellil' });
    eq('refused once it has a label', late.body?.code, 'ORDER_ADDRESS_LOCKED');
    eq('and unchanged', (await orderOf(order.id)).commune, 'Borj El Amri');
  }

  section('Labels and pickups are on its site');
  {
    eq('print', (await call('POST', '/orders/labels/print', { orderIds: [good.id] })).body?.skipped?.[0]?.reason, 'LABEL_ON_CARRIER_SITE');
    eq('pickup', (await call('POST', '/orders/pickup', { orderIds: [good.id] })).body?.skipped?.[0]?.reason, 'PICKUP_ON_CARRIER_SITE');
    const listed = (await call('GET', '/orders')).body?.find((o) => o.id === good.id);
    check('the list links there for both', listed?.shipment.labelUrl && listed.shipment.pickupUrl);
  }

  section('No clear answer: the merchant is told to check before retrying');
  for (const kind of ['hang up', 'gateway', 'no barcode']) {
    const order = await newOrder(await newVariant());
    trouble = kind;
    eq(kind, (await label(order)).body?.skipped?.[0]?.reason, 'PARCEL_NOT_CONFIRMED');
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
    await wipeTenant(`${SLUG}-other`).catch(() => {});
    finish();
    stub.close();
    await prisma.$disconnect();
  });
