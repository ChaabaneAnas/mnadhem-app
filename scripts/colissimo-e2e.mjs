/**
 * End-to-end run of the Colissimo integration against an in-process stub of
 * colissimodelivery.tn/api/v1, shaped on docs/documentation.pdf and on what the
 * live API answered to a wrong token.
 *
 *   COLISSIMO_BASE_URL=http://127.0.0.1:4020 npm run dev --workspace apps/api
 *   npm run test:colissimo
 *
 * Covers: token test -> labels (phone and governorate rules) -> label links ->
 * pickup on the carrier's site -> polled states moving stock -> carrier choice.
 */
import { createServer } from 'node:http';
import pkg from '@mnadhem/database';
import {
  AUTH_SECRET, api, check, createFixtureOffice, createFixtureStore, eq, expectStock, finish, section, wipeOffice, wipeTenant,
} from './e2e-lib.mjs';

const { prisma, OrderStatus } = pkg;

const SLUG = 'colissimo-e2e';
const ADD_TOKEN = 'stub-add-token';
const TRACKING_TOKEN = 'stub-tracking-token';
const OFFICE = 'colissimo-e2e-office';
const GOVERNORATES = new Set(['Ariana', 'Beja', 'Ben Arous', 'Bizerte', 'Gabes', 'Gafsa', 'Jendouba', 'Kairouan', 'Kasserine', 'Kebili', 'LE Kef', 'Mahdia', 'Mannouba', 'Medenine', 'Monastir', 'Nabeul', 'Sfax', 'Sidi Bouzid', 'Siliana', 'Sousse', 'Tataouine', 'Tozeur', 'Tunis', 'Zaghouan']);

// ── Stub ────────────────────────────────────────────────────────────────────

/** Parcels the stub created, by barcode: the form it received and its current state. */
const parcels = new Map();
let nextBarcode = 471420000000;

const stub = createServer(async (req, res) => {
  const form = await new Response(req, { headers: { 'content-type': req.headers['content-type'] ?? '' } })
    .formData()
    .catch(() => new FormData());
  const field = (key) => String(form.get(key) ?? '');
  const json = (body) => res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));

  if (req.url.endsWith('/post.php')) {
    // The live API answers a wrong add token with an empty 200.
    if (field('token') !== ADD_TOKEN) return res.writeHead(200).end();
    if (!/^\d{8}$/.test(field('tel'))) return json({ status: 0, status_message: 'Téléphone invalide' });
    if (!GOVERNORATES.has(field('gouvernerat'))) return json({ status: 0, status_message: 'Gouvernorat invalide' });
    const code = String((nextBarcode += 1));
    parcels.set(code, { form: Object.fromEntries(form), etat: 'En attente' });
    return json({
      status: 1,
      lien: `https://colissimo.stub/print/imprimer.php?id=1&code=${code}`,
      lien_zebra: `https://colissimo.stub/print/zebra.php?id=1&code=${code}`,
      status_message: code,
    });
  }

  if (req.url.endsWith('/etat.php')) {
    if (field('token') !== TRACKING_TOKEN)
      return json({ status: 0, status_message: 'Authentification échouée, token invalide.' });
    const parcel = parcels.get(field('code'));
    if (!parcel) return json({ status: 0, status_message: 'Colis introuvable' });
    return json({ status: 1, etat: parcel.etat, motif: '', pre_etat: '', pre_motif: '', status_message: field('code') });
  }

  res.writeHead(404).end();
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

async function newOrder(variant, { phone = '+216 20 000 000', wilaya = 'Kef' } = {}) {
  const res = await call('POST', '/orders/manual', {
    reference: `C-${(n += 1)}`,
    codAmount: 120,
    customerName: 'Client Test',
    customerPhone: phone,
    wilaya,
    commune: 'Centre',
    items: [{ variantId: variant.id, quantity: 2 }],
  });
  if (res.status !== 201) throw new Error(`Could not create an order: ${res.text}`);
  return res.body;
}

const orderOf = (id) => prisma.order.findUnique({ where: { id }, include: { shipment: true } });
const setState = (order, etat) => (parcels.get(order.shipment.trackingNumber).etat = etat);

async function main() {
  if (!AUTH_SECRET) throw new Error('AUTH_SECRET is not set — run via `npm run test:colissimo`');
  await new Promise((resolve) => stub.listen(4020, '127.0.0.1', resolve));

  tenant = await createFixtureStore(SLUG);
  product = await prisma.product.create({ data: { name: 'Produit', tenantId: tenant.id } });

  section('Settings and connection test');
  {
    const account = () => prisma.courierAccount.findFirst({ where: { workspaceId: tenant.workspaceId, courier: 'COLISSIMO' } });
    const connect = (body) => call('POST', '/couriers/COLISSIMO/connect', body);
    eq('a missing token is refused', (await connect({ addToken: ADD_TOKEN })).body?.code, 'COURIER_CREDENTIAL_MISSING');
    eq('wrong tracking token fails the test', (await connect({ addToken: ADD_TOKEN, trackingToken: 'wrong' })).body?.ok, false);
    eq('and nothing is saved', await account(), null);
    eq('right tracking token passes', (await connect({ addToken: ADD_TOKEN, trackingToken: TRACKING_TOKEN })).body?.ok, true);
    const saved = await account();
    eq('turned on', saved.enabled, true);
    check('tokens encrypted at rest', saved.apiTokenCipher.startsWith('v1:') && saved.trackingTokenCipher.startsWith('v1:'));
    const catalog = await call('GET', '/couriers/catalog');
    check('tokens never returned', !catalog.text.includes(ADD_TOKEN) && !catalog.text.includes('v1:'));

    eq('a later wrong token fails', (await connect({ trackingToken: 'wrong' })).body?.ok, false);
    const kept = await account();
    check('and leaves the working one on', kept.enabled && kept.lastTestOk && kept.trackingTokenCipher === saved.trackingTokenCipher);
    eq('blank tokens keep the saved ones', (await connect({ addToken: '', trackingToken: ' ' })).body?.ok, true);

    eq('turn off', (await call('POST', '/couriers/COLISSIMO/turn-off')).status, 200);
    eq('it is off', (await account()).enabled, false);
    eq('back on with what was saved', (await connect({})).body?.ok, true);

    // Credentials the carrier has since revoked: the card must say so.
    await prisma.courierAccount.update({ where: { id: saved.id }, data: { trackingTokenCipher: 'revoked' } });
    eq('saved token no longer works', (await connect({})).body?.ok, false);
    const broken = await account();
    check('recorded as failing, still on', broken.enabled && broken.lastTestOk === false);
    await connect({ trackingToken: TRACKING_TOKEN });
    eq('a carrier without an API cannot be connected', (await call('POST', '/couriers/MANUAL/connect', {})).status, 404);
  }

  section('Labels');
  const variant = await newVariant();
  const good = await newOrder(variant);
  const badPhone = await newOrder(variant, { phone: '1234' });
  {
    const res = await call('POST', '/orders/awb', { orderIds: [good.id, badPhone.id] });
    eq('one label', res.body?.succeeded, 1);
    eq('bad phone skipped', res.body?.skipped?.[0]?.reason, 'PHONE_NOT_8_DIGITS');

    const order = await orderOf(good.id);
    eq('ready for shipment', order.status, OrderStatus.READY_FOR_SHIPMENT);
    const sent = parcels.get(order.shipment.trackingNumber)?.form;
    eq('governorate aliased', sent?.gouvernerat, 'LE Kef');
    eq('phone reduced to 8 digits', sent?.tel, '20000000');
    eq('reference on the delivery note', sent?.msg, `Ref ${good.reference}`);
    eq('amount sent', sent?.prix, '120');
    eq("a merchant's own parcel lists only the items", sent?.designation, `2x ${variant.name}`);
    await expectStock('reserved at creation, not again', variant.id, 100, 4, 96);

    const print = await call('POST', '/orders/labels/print', { orderIds: [good.id] });
    eq('no PDF', print.body?.pdfBase64, null);
    eq('label offered as a link', print.body?.labelLinks?.[0]?.url, order.shipment.labelPdfUrl);
    eq('counted as printed', print.body?.succeeded, 1);
  }

  section("An office's parcel names the merchant on the delivery note");
  {
    const { workspace, stores } = await createFixtureOffice(OFFICE, [`${OFFICE}-bijoux`]);
    const all = { workspaceId: workspace.id, storeId: null };
    await api('POST', '/couriers/COLISSIMO/connect', { addToken: ADD_TOKEN, trackingToken: TRACKING_TOKEN }, all);
    const item = await prisma.variant.create({
      data: {
        name: 'Bracelet',
        price: '60.00',
        stockPhysical: 5,
        stockAvailable: 5,
        product: { create: { name: 'Bijou', tenantId: stores[0].id } },
      },
    });
    const placed = await api('POST', '/orders/manual', {
      reference: 'OFF-1', codAmount: 60, customerName: 'Client Test', customerPhone: '20000000', wilaya: 'Sousse',
      items: [{ variantId: item.id, quantity: 1 }], storeId: stores[0].id,
    }, all);
    eq('label booked from All stores', (await api('POST', '/orders/awb', { orderIds: [placed.body?.id] }, all)).body?.succeeded, 1);
    const sentByOffice = parcels.get((await orderOf(placed.body.id)).shipment.trackingNumber)?.form;
    eq('designation starts with the store name', sentByOffice?.designation, `${OFFICE}-bijoux · 1x Bracelet`);
  }

  section('Pickup is requested on the carrier site');
  {
    const res = await call('POST', '/orders/pickup', { orderIds: [good.id] });
    eq('sent to its site', res.body?.skipped?.[0]?.reason, 'PICKUP_ON_CARRIER_SITE');
    const listed = (await call('GET', '/orders')).body?.find((o) => o.id === good.id);
    check('the list links there', listed?.shipment.pickupUrl?.startsWith('https://colissimodelivery.tn/'));
    eq('no tracking page to link to', listed?.shipment.trackingUrl, null);
  }

  section('Polled states');
  {
    const sync = async () => (await call('POST', '/orders/sync-status')).body;
    let order = await orderOf(good.id);
    const events = () => prisma.webhookEvent.count({ where: { shipmentId: order.shipment.id } });

    eq('pending changes nothing', (await sync())?.updated, 0);
    setState(order, 'Enleve');
    eq('picked up applies', (await sync())?.updated, 1);
    order = await orderOf(good.id);
    eq('order processing', order.status, OrderStatus.PROCESSING);
    await expectStock('still reserved once', variant.id, 100, 4, 96);

    const before = await events();
    setState(order, 'En cours');
    await sync();
    eq('a repeated in-transit state is not recorded', await events(), before);

    setState(order, 'Livré');
    eq('delivered applies', (await sync())?.updated, 1);
    eq('order delivered', (await orderOf(good.id)).status, OrderStatus.DELIVERED);
    await expectStock('after delivery', variant.id, 98, 2, 96);
  }

  section('A finished return gives the stock back');
  {
    const returnVariant = await newVariant();
    const returning = await newOrder(returnVariant, { wilaya: 'Manouba' });
    await call('POST', '/orders/awb', { orderIds: [returning.id] });
    const order = await orderOf(returning.id);
    eq('Manouba aliased', parcels.get(order.shipment.trackingNumber)?.form.gouvernerat, 'Mannouba');
    setState(order, 'Retour Expediteur');
    eq('return under way changes nothing', (await call('POST', '/orders/sync-status')).body?.updated, 0);
    setState(order, 'Retour definitif');
    await call('POST', '/orders/sync-status');
    eq('order returned', (await orderOf(returning.id)).status, OrderStatus.RETURNED);
    await expectStock('after the return', returnVariant.id, 100, 0, 100);
  }

  section('A parcel deleted in Colissimo before pickup goes back to pending');
  {
    const deletedVariant = await newVariant();
    const deleted = await newOrder(deletedVariant);
    await call('POST', '/orders/awb', { orderIds: [deleted.id] });
    await call('POST', '/orders/pickup', { orderIds: [deleted.id] });
    const before = await orderOf(deleted.id);
    setState(before, 'Supprime');
    eq('counted as updated', (await call('POST', '/orders/sync-status')).body?.updated, 1);
    const after = await orderOf(deleted.id);
    eq('order pending again', after.status, OrderStatus.PENDING_FULFILLMENT);
    eq('dead label removed', after.shipment, null);
    await expectStock('still reserved by the order', deletedVariant.id, 100, 2, 98);
    const audit = await prisma.webhookEvent.findFirst({ where: { tenantId: tenant.id, eventType: 'PARCEL_DELETED' } });
    eq('barcode kept in the history', audit?.payload?.trackingNumber, before.shipment.trackingNumber);
    eq('a new label can be generated', (await call('POST', '/orders/awb', { orderIds: [deleted.id] })).body?.succeeded, 1);
  }

  section('Choosing between two automatic carriers');
  {
    await prisma.courierAccount.create({
      data: { workspaceId: tenant.workspaceId, courier: 'ARAMEX', name: 'Aramex', enabled: true },
    });
    const order = await newOrder(await newVariant());
    const res = await call('POST', '/orders/awb', { orderIds: [order.id] });
    eq('asks which carrier', res.body?.code, 'CARRIER_REQUIRED');
    const colissimo = await prisma.courierAccount.findFirst({ where: { workspaceId: tenant.workspaceId, courier: 'COLISSIMO' } });
    const chosen = await call('POST', '/orders/awb', { orderIds: [order.id], courierAccountId: colissimo.id });
    eq('the chosen carrier is used', chosen.body?.succeeded, 1);
  }

  section('A wrong add token is reported, not recorded');
  {
    // Only a real parcel can reveal it, so the connection test passes.
    await call('POST', '/couriers/COLISSIMO/connect', { addToken: 'wrong' });
    const order = await newOrder(await newVariant());
    const colissimo = await prisma.courierAccount.findFirst({ where: { workspaceId: tenant.workspaceId, courier: 'COLISSIMO' } });
    const res = await call('POST', '/orders/awb', { orderIds: [order.id], courierAccountId: colissimo.id });
    eq('skipped as a carrier error', res.body?.skipped?.[0]?.reason, 'COURIER_API_ERROR');
    eq('no shipment', (await orderOf(order.id)).shipment, null);
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    // Left behind, its fake parcels would be polled against the real Colissimo.
    await wipeTenant(SLUG).catch(() => {});
    await wipeOffice(OFFICE).catch(() => {});
    finish();
    stub.close();
    await prisma.$disconnect();
  });
