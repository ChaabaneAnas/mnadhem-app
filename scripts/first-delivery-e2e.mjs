/**
 * End-to-end run of the First Delivery integration against an in-process stub shaped on
 * https://www.firstdeliverygroup.com/api/v2/documentation. It proves we follow the docs,
 * not that First Delivery behaves as documented: only a real token can.
 *
 *   FIRST_DELIVERY_BASE_URL=http://127.0.0.1:4030 npm run dev --workspace apps/api
 *   npm run test:first-delivery
 */
import { createServer } from 'node:http';
import pkg from '@mnadhem/database';
import { AUTH_SECRET, api, check, createFixtureStore, eq, expectStock, finish, section, wipeTenant } from './e2e-lib.mjs';

const { prisma, OrderStatus } = pkg;

const SLUG = 'first-delivery-e2e';
const TOKEN = 'stub-first-delivery-token';
const LOCALITIES = [
  [1, 'Sousse Medina', 'Sousse', 'Sousse'],
  [2, 'Khezama', 'Sousse', 'Sousse'],
  [3, 'Cité Nour', 'Msaken', 'Sousse'],
  [4, 'Cité Nour', 'Kalaa Kebira', 'Sousse'],
  [5, 'Dahmani', 'Dahmani', 'Le Kef'],
].map(([locality_id, locality_name, delegation_name, governorate_name]) => ({
  locality_id, locality_name, delegation_name, governorate_name,
}));

// ── Stub ────────────────────────────────────────────────────────────────────

/** Parcels the stub created, by barcode: the body it received and its current state. */
const parcels = new Map();
const pickups = [];
let nextBarcode = 683375045000;
let lastStateCall = 0;
let tooFast = 0;
/** What `/create` does next: null, 'hang up', 'gateway' or 'no result'. */
let trouble = null;

const stub = createServer(async (req, res) => {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const body = raw ? JSON.parse(raw) : null;
  const reply = (status, message, result = null) =>
    res.writeHead(status, { 'Content-Type': 'application/json' })
      .end(JSON.stringify({ status, isError: status >= 400, message, result }));

  if (req.headers.authorization !== `Bearer ${TOKEN}`) return reply(401, 'Unauthorized');

  switch (`${req.method} ${req.url}`) {
    case 'GET /localities':
      return reply(200, 'Localities retrieved successfully', LOCALITIES);
    case 'POST /create': {
      const code = String((nextBarcode += 1));
      if (!LOCALITIES.some((l) => l.locality_id === body.Client.locality_id)) return reply(400, 'locality_id invalide');
      parcels.set(code, { body, state: 'En attente' });
      const now = trouble;
      trouble = null;
      if (now === 'hang up') return req.socket.destroy();
      if (now === 'gateway') return res.writeHead(504).end('Gateway Timeout');
      if (now === 'no result') return reply(201, 'Produit ajouté avec succès');
      return reply(201, 'Produit ajouté avec succès', { barCode: code, link: `https://127.0.0.1:1/print?q=${code}` });
    }
    case 'POST /pickup':
      pickups.push(body.barCodes);
      return reply(201, 'Produit ajouté avec succès', { pickup: '683375045049', link: 'https://127.0.0.1:1/print-pickup' });
    case 'POST /etat': {
      if (Date.now() - lastStateCall < 1000) {
        tooFast += 1;
        return reply(429, 'Trop de requêtes');
      }
      lastStateCall = Date.now();
      const parcel = parcels.get(body.barCode);
      return parcel ? reply(200, 'Etat récupéré', { state: parcel.state, barCode: body.barCode }) : reply(404, 'Introuvable');
    }
    default:
      return reply(404, 'Not found');
  }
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
    reference: `F-${(n += 1)}`,
    codAmount: 120.5,
    customerName: 'Client Test',
    customerPhone: '+216 20 000 000',
    wilaya: 'Sousse',
    commune: 'Khezama',
    items: [{ variantId: variant.id, quantity: 2 }],
    ...over,
  });
  if (res.status !== 201) throw new Error(`Could not create an order: ${res.text}`);
  return res.body;
}

const orderOf = (id) => prisma.order.findUnique({ where: { id }, include: { shipment: true } });
const label = (...orders) => call('POST', '/orders/awb', { orderIds: orders.map((o) => o.id) });
const sync = async () => (await call('POST', '/orders/sync-status')).body;
const setState = async (order, state) => {
  parcels.get((await orderOf(order.id)).shipment.trackingNumber).state = state;
};

async function main() {
  if (!AUTH_SECRET) throw new Error('AUTH_SECRET is not set — run via `npm run test:first-delivery`');
  await new Promise((resolve, reject) => stub.once('error', reject).listen(4030, '127.0.0.1', resolve));

  tenant = await createFixtureStore(SLUG);
  product = await prisma.product.create({ data: { name: 'Produit', tenantId: tenant.id } });
  const connect = (body) => call('POST', '/couriers/FIRST_DELIVERY/connect', body);
  const account = () => prisma.courierAccount.findFirst({ where: { workspaceId: tenant.workspaceId, courier: 'FIRST_DELIVERY' } });

  section('Connecting');
  {
    const byHand = await call('POST', '/couriers/manual', { name: 'First Delivery' });
    eq('a store may already have it by hand', byHand.status, 201);
    eq('no areas before it is connected', (await call('GET', '/couriers/areas?governorate=Sousse')).body?.length, 0);
    eq('a missing token is refused', (await connect({})).body?.code, 'COURIER_CREDENTIAL_MISSING');
    eq('a wrong token fails the test', (await connect({ token: 'wrong' })).body?.ok, false);
    eq('and nothing is saved', await account(), null);
    eq('the right token passes', (await connect({ token: TOKEN })).body?.ok, true);
    const saved = await account();
    check('on, and encrypted at rest', saved.enabled && saved.apiTokenCipher.startsWith('v1:'));
    // The areas are cached by now, so this proves the test does not trust the copy.
    eq('a wrong token still fails later', (await connect({ token: 'wrong' })).body?.ok, false);
    const catalog = await call('GET', '/couriers/catalog');
    check('token never returned', !catalog.text.includes(TOKEN) && !catalog.text.includes('v1:'));
    eq('offered once', catalog.body?.filter((c) => c.name === 'First Delivery').length, 1);
    eq('the one by hand is kept', (await prisma.courierAccount.findUnique({ where: { id: byHand.body.id } }))?.enabled, true);
  }

  section('Suggested areas');
  {
    const areas = async (g) => (await call('GET', `/couriers/areas?governorate=${g}`)).body;
    eq('names, told apart when two are alike', (await areas('Sousse'))?.join(', '),
      'Cité Nour (Kalaa Kebira), Cité Nour (Msaken), Khezama, Sousse Medina');
    eq('our "Kef" is their "Le Kef"', (await areas('Kef'))?.join(), 'Dahmani');
    eq('a governorate is required', (await call('GET', '/couriers/areas')).status, 400);
  }

  section('Labels');
  const variant = await newVariant();
  const good = await newOrder(variant);
  {
    const bad = {
      PHONE_NOT_8_DIGITS: await newOrder(variant, { customerPhone: '1234' }),
      COD_ABOVE_CARRIER_LIMIT: await newOrder(variant, { codAmount: 999.5 }),
      AREA_NOT_RECOGNISED: await newOrder(variant, { commune: 'Cité Nour' }),
    };
    const noArea = await newOrder(variant, { commune: undefined });
    const res = await label(good, ...Object.values(bad), noArea);
    eq('one label', res.body?.succeeded, 1);
    const reasonOf = (o) => res.body?.skipped?.find((s) => s.orderId === o.id)?.reason;
    for (const [reason, order] of Object.entries(bad)) eq(`skipped: ${reason}`, reasonOf(order), reason);
    eq('no area at all is skipped too', reasonOf(noArea), 'AREA_NOT_RECOGNISED');
    eq('the carrier saw only the good one', parcels.size, 1);

    const order = await orderOf(good.id);
    eq('ready for shipment', order.status, OrderStatus.READY_FOR_SHIPMENT);
    const { Client, Produit } = parcels.get(order.shipment.trackingNumber).body;
    eq('exact area', Client.locality_id, 2);
    eq('phone reduced to 8 digits', Client.telephone, '20000000');
    eq('amount sent as a number', Produit.prix, 120.5);
    eq('pieces', Produit.nombreArticle, 2);
    eq('reference to find it by', Produit.commentaire, `Ref ${good.reference}`);
    const print = await call('POST', '/orders/labels/print', { orderIds: [good.id] });
    eq('label offered as a link', print.body?.labelLinks?.[0]?.url, order.shipment.labelPdfUrl);
    await expectStock('reserved at creation, not again', variant.id, 100, 10, 90);
  }

  section('No clear answer: the merchant is told to check before retrying');
  for (const kind of ['hang up', 'gateway', 'no result']) {
    const order = await newOrder(await newVariant());
    trouble = kind;
    eq(kind, (await label(order)).body?.skipped?.[0]?.reason, 'PARCEL_NOT_CONFIRMED');
    eq(`${kind}: nothing recorded`, (await orderOf(order.id)).shipment, null);
  }

  section('Pickup');
  const second = await newOrder(await newVariant());
  {
    await label(second);
    const codes = [(await orderOf(good.id)).shipment.trackingNumber, (await orderOf(second.id)).shipment.trackingNumber];
    eq('both accepted', (await call('POST', '/orders/pickup', { orderIds: [good.id, second.id] })).body?.succeeded, 2);
    eq('one visit', pickups.length, 1);
    eq('with both barcodes', pickups[0]?.toSorted().join(), codes.toSorted().join());
    const order = await orderOf(good.id);
    eq('order says so', order.status, OrderStatus.PICKUP_REQUESTED);
    eq('pickup number kept', order.shipment.pickupReference, '683375045049');
  }

  section('Polled states');
  {
    eq('still "En attente": not sent back to ready', (await sync())?.updated, 0);
    eq('pickup still requested', (await orderOf(good.id)).status, OrderStatus.PICKUP_REQUESTED);
    await setState(second, "Demande d'enlèvement annulé");
    await setState(good, 'Enlevé');
    const both = await sync();
    eq('two read, two updated', `${both?.checked}/${both?.updated}`, '2/2');
    eq('cancelled pickup: ready again', (await orderOf(second.id)).status, OrderStatus.READY_FOR_SHIPMENT);
    eq('collected: processing', (await orderOf(good.id)).status, OrderStatus.PROCESSING);
    await setState(good, 'Livré');
    await setState(second, 'Supprimé');
    await sync();
    eq('delivered', (await orderOf(good.id)).status, OrderStatus.DELIVERED);
    await expectStock('after delivery', variant.id, 98, 8, 90);
    const dropped = await orderOf(second.id);
    check('deleted there: pending again, label gone', dropped.status === OrderStatus.PENDING_FULFILLMENT && !dropped.shipment);
    const audit = await prisma.webhookEvent.findFirst({ where: { tenantId: tenant.id, eventType: 'PARCEL_DELETED' } });
    eq('audited under the right carrier', `${audit?.courier} ${audit?.payload?.source}`, 'FIRST_DELIVERY first-delivery-poll');
  }

  section('Only a final return gives the stock back');
  {
    const v = await newVariant();
    const order = await newOrder(v, { wilaya: 'Kef', commune: 'dahmani' });
    await label(order);
    for (const state of ['En cours', 'Rtn dépôt', 'Retour reçu']) {
      await setState(order, state);
      await sync();
    }
    eq('return under way changes nothing', (await orderOf(order.id)).status, OrderStatus.PROCESSING);
    await expectStock('still reserved', v.id, 100, 2, 98);
    await setState(order, 'Rtn définitif');
    await sync();
    eq('returned', (await orderOf(order.id)).status, OrderStatus.RETURNED);
    await expectStock('after the return', v.id, 100, 0, 100);
  }

  eq('never faster than one state a second', tooFast, 0);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    // Left behind, its fake parcels would be polled against the real First Delivery.
    await wipeTenant(SLUG).catch(() => {});
    finish();
    stub.close();
    await prisma.$disconnect();
  });
