/**
 * End-to-end run of manual carriers: orders moved by buttons, without any
 * carrier API, and the stock rules they share with webhooks.
 *
 *   npm run dev --workspace api
 *   npm run test:manual
 *
 * Needs no stub: nothing here calls a carrier. Each section uses its own variant
 * of 100 units, so the expected stock is absolute and sections are independent.
 */
import pkg from '@mnadhem/database';
import { API, AUTH_SECRET, api, check, eq, expectStock, finish, section, wipeTenant } from './e2e-lib.mjs';

const { prisma, Courier, OrderStatus, StoreType } = pkg;

const SLUG = 'manual-e2e';
const WEBHOOK_SECRET = 'manual-e2e-secret';
const COD = 120;

let tenant;
let product;
let n = 0;

const call = (method, path, body, tenantId = tenant.id) => api(method, path, body, tenantId);

async function createStore(slug) {
  await wipeTenant(slug);
  return prisma.tenant.upsert({
    where: { slug },
    update: {},
    create: { name: slug, slug, storeType: StoreType.MANUAL },
  });
}

const newVariant = () =>
  prisma.variant.create({
    data: { name: `V${(n += 1)}`, price: '60.00', stockPhysical: 100, stockAvailable: 100, productId: product.id },
  });

/** Two units through the real endpoint, so the stock is reserved the real way. */
async function newOrder(variant) {
  const res = await call('POST', '/orders/manual', {
    reference: `M-${(n += 1)}`,
    codAmount: COD,
    customerName: 'Client Test',
    customerPhone: '20000000',
    wilaya: 'Sousse',
    items: [{ variantId: variant.id, quantity: 2 }],
  });
  if (res.status !== 201) throw new Error(`Could not create an order: ${res.text}`);
  return res.body;
}

const orderOf = (id) => prisma.order.findUnique({ where: { id }, include: { shipment: true } });

/** An order whose Aramex label already exists, without calling Aramex. */
async function newLabelledOrder(variant, trackingNumber) {
  const order = await newOrder(variant);
  await prisma.order.update({
    where: { id: order.id },
    data: {
      status: OrderStatus.READY_FOR_SHIPMENT,
      shipment: {
        create: { trackingNumber, courier: Courier.ARAMEX, courierAccountId: aramex.id, awbGeneratedAt: new Date() },
      },
    },
  });
  return order;
}

const webhook = (trackingNumber, status) =>
  fetch(`${API}/webhooks/${SLUG}/aramex`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': WEBHOOK_SECRET },
    body: JSON.stringify({ WaybillNumber: trackingNumber, Status: status }),
  });

let aramex;

async function main() {
  if (!AUTH_SECRET) {
    throw new Error('AUTH_SECRET is not set — run via `npm run test:manual`, which loads apps/api/.env');
  }

  tenant = await createStore(SLUG);
  product = await prisma.product.create({ data: { name: 'Produit', tenantId: tenant.id } });
  // Only the webhook secret: these tests never call Aramex.
  await call('PUT', '/couriers/aramex', { webhookSecret: WEBHOOK_SECRET });
  aramex = await prisma.courierAccount.findFirst({ where: { tenantId: tenant.id, courier: Courier.ARAMEX } });

  section('Cancelling an order several times at once releases its stock once');
  {
    const variant = await newVariant();
    const order = await newOrder(variant);
    await expectStock('reserved', variant.id, 100, 2, 98);
    const results = await Promise.all(
      Array.from({ length: 5 }, () => call('PATCH', `/orders/${order.id}/cancel`)),
    );
    eq('one cancel succeeds', results.filter((r) => r.status === 200).length, 1);
    await expectStock('after five cancels', variant.id, 100, 0, 100);
  }

  section('Deleting an order several times at once releases its stock once');
  {
    const variant = await newVariant();
    const order = await newOrder(variant);
    await Promise.all(Array.from({ length: 5 }, () => call('DELETE', `/orders/${order.id}`)));
    await expectStock('after five deletes', variant.id, 100, 0, 100);
  }

  section('A late webhook on a cancelled order changes nothing');
  {
    const variant = await newVariant();
    const order = await newLabelledOrder(variant, 'LATE-1');
    eq('cancelled', (await call('PATCH', `/orders/${order.id}/cancel`)).status, 200);
    await webhook('LATE-1', 'DELIVERED');
    await expectStock('after the late webhook', variant.id, 100, 0, 100);
    const after = await orderOf(order.id);
    eq('still cancelled', after.status, OrderStatus.CANCELLED);
    eq('no cash recorded', after.shipment.collectedCash, null);
    eq(
      'the webhook is still recorded',
      await prisma.webhookEvent.count({ where: { shipmentId: after.shipment.id } }),
      1,
    );
  }

  section('An order in transit cannot be deleted');
  {
    const variant = await newVariant();
    const order = await newLabelledOrder(variant, 'MOVING-1');
    await webhook('MOVING-1', 'IN_TRANSIT');
    const res = await call('DELETE', `/orders/${order.id}`);
    eq('refused', res.status, 400);
    eq('reported as ORDER_IN_TRANSIT', res.body?.code, 'ORDER_IN_TRANSIT');
    await expectStock('still reserved', variant.id, 100, 2, 98);
  }

  section('Manual carriers can be added, edited and turned off');
  const other = await createStore(`${SLUG}-other`);
  {
    const add = (body) => call('POST', '/couriers/manual', body);
    const navex = await add({ name: ' Navex ' });
    eq('added', navex.status, 201);
    eq('name trimmed', navex.body?.name, 'Navex');
    eq('on from the start', navex.body?.enabled, true);

    const again = await add({ name: 'Navex' });
    eq('same name refused', again.status, 409);
    eq('reported as CARRIER_NAME_TAKEN', again.body?.code, 'CARRIER_NAME_TAKEN');
    eq('another store can use the name', (await api('POST', '/couriers/manual', { name: 'Navex' }, other.id)).status, 201);

    for (const name of ['   ', 'x'.repeat(61), 5]) {
      const res = await add({ name });
      eq(`name ${JSON.stringify(name).slice(0, 8)} refused`, res.body?.code, 'CARRIER_NAME_INVALID');
    }
    for (const trackingUrlTemplate of ['http://x.tn/{number}', 'https://x.tn/', 'javascript:alert(1)//{number}', 'https://{number}']) {
      const res = await add({ name: 'Bad link', trackingUrlTemplate });
      eq(`link ${trackingUrlTemplate} refused`, res.body?.code, 'TRACKING_URL_INVALID');
    }

    const path = `/couriers/manual/${navex.body?.id}`;
    const linked = await call('PATCH', path, { trackingUrlTemplate: 'https://t.tn/?n={number}' });
    eq('link saved', linked.body?.trackingUrlTemplate, 'https://t.tn/?n={number}');
    const off = await call('PATCH', path, { enabled: false });
    eq('turned off', off.body?.enabled, false);
    eq('link kept when not sent', off.body?.trackingUrlTemplate, 'https://t.tn/?n={number}');
    eq('link cleared', (await call('PATCH', path, { trackingUrlTemplate: '' })).body?.trackingUrlTemplate, null);
    eq('null name refused', (await call('PATCH', path, { name: null })).body?.code, 'CARRIER_NAME_INVALID');

    await add({ name: 'Intigo' });
    eq('renaming onto another carrier refused', (await call('PATCH', path, { name: 'Intigo' })).body?.code, 'CARRIER_NAME_TAKEN');
    eq('another store cannot edit it', (await api('PATCH', path, { enabled: true }, other.id)).body?.code, 'CARRIER_NOT_FOUND');
    eq('an automatic carrier is not editable here', (await call('PATCH', `/couriers/manual/${aramex.id}`, { name: 'x' })).body?.code, 'CARRIER_NOT_FOUND');

    const list = await call('GET', '/couriers');
    eq('listed by name', list.body?.map?.((c) => c.name).join(), 'Aramex,Intigo,Navex');
    check('no secrets in the list', !/Cipher|secret/i.test(list.text));
  }

  const ship = (orders, courierAccountId) => call('POST', '/orders/ship', { courierAccountId, orders });
  const settle = (event, ...orderIds) => call('POST', '/orders/status', { event, orderIds });
  const carrierNamed = async (name, trackingUrlTemplate) =>
    (await call('POST', '/couriers/manual', { name, trackingUrlTemplate })).body;
  const reasons = (res) => res.body?.skipped?.map((s) => s.reason).join();
  const trackingLink = async (id) => (await call('GET', `/orders/${id}/tracking`)).body?.url;

  const first = await carrierNamed('Carrier A', 'https://t.tn/?n={number}');
  const second = await carrierNamed('Carrier B');

  section('Shipping by hand');
  {
    const variant = await newVariant();
    const [a, b, c, d] = [await newOrder(variant), await newOrder(variant), await newOrder(variant), await newOrder(variant)];

    const sent = await ship([{ orderId: a.id, trackingNumber: ' TN/1 & 2 ' }], first.id);
    eq('accepted', sent.status, 201);
    eq('one shipped', sent.body?.succeeded, 1);
    const shipped = await orderOf(a.id);
    eq('order is in transit', shipped.status, OrderStatus.PROCESSING);
    eq('number trimmed', shipped.shipment?.trackingNumber, 'TN/1 & 2');
    eq('linked to the carrier', shipped.shipment?.courierAccountId, first.id);
    eq('tracking link encoded', await trackingLink(a.id), 'https://t.tn/?n=TN%2F1%20%26%202');
    await expectStock('not reserved twice', variant.id, 100, 8, 92);
    const audit = await prisma.webhookEvent.findFirst({ where: { shipmentId: shipped.shipment?.id ?? '-' } });
    eq('audit names the user', JSON.stringify(audit?.payload), JSON.stringify({ source: 'manual', userId: 'e2e-runner' }));

    eq('shipping it again is skipped', reasons(await ship([{ orderId: a.id }], first.id)), 'ORDER_NOT_SHIPPABLE');

    const batch = await ship(
      [
        { orderId: b.id, trackingNumber: 'SAME' },
        { orderId: c.id, trackingNumber: 'SAME' },
        { orderId: d.id, trackingNumber: '  ' },
      ],
      first.id,
    );
    eq('a repeated number does not block the others', batch.body?.succeeded, 2);
    eq('it is reported', reasons(batch), 'TRACKING_NUMBER_TAKEN');
    eq('the skipped order is still pending', (await orderOf(c.id)).status, OrderStatus.PENDING_FULFILLMENT);
    eq('a blank number is stored as none', (await orderOf(d.id)).shipment?.trackingNumber, null);
    eq('and has no tracking link', await trackingLink(d.id), null);
    eq('the same number works with another carrier', (await ship([{ orderId: c.id, trackingNumber: 'SAME' }], second.id)).body?.succeeded, 1);

    const listed = (await call('GET', '/orders')).body?.find((o) => o.id === c.id);
    eq('the order list names the carrier', listed?.shipment?.courierAccount?.name, 'Carrier B');
    eq('and says there is no label', listed?.shipment?.awbGeneratedAt, null);
  }

  section('Shipping needs a usable carrier');
  {
    const variant = await newVariant();
    const order = await newOrder(variant);
    eq('none chosen', reasons(await ship([{ orderId: order.id }])), 'CARRIER_REQUIRED');

    const foreign = (await api('POST', '/couriers/manual', { name: 'Theirs' }, other.id)).body;
    const stolen = await ship([{ orderId: order.id }], foreign.id);
    eq("another store's carrier refused", stolen.status, 400);
    eq('reported as CARRIER_NOT_FOUND', stolen.body?.code, 'CARRIER_NOT_FOUND');

    const off = await carrierNamed('Off');
    await call('PATCH', `/couriers/manual/${off.id}`, { enabled: false });
    const disabled = await ship([{ orderId: order.id }], off.id);
    eq('a carrier turned off is refused', disabled.status, 400);
    eq('reported as COURIER_DISABLED', disabled.body?.code, 'COURIER_DISABLED');

    const theirs = await api('POST', '/orders/ship', { courierAccountId: foreign.id, orders: [{ orderId: order.id }] }, other.id);
    eq("another store's order is not found", reasons(theirs), 'ORDER_NOT_FOUND');

    const after = await orderOf(order.id);
    eq('nothing changed', after.status, OrderStatus.PENDING_FULFILLMENT);
    eq('no shipment created', after.shipment, null);

    const tooMany = await ship(Array.from({ length: 201 }, () => ({ orderId: 'x' })), first.id);
    eq('more than 200 orders refused', tooMany.body?.code, 'TOO_MANY_ORDERS_SELECTED');
    const tooManyIds = await settle('DELIVERED', ...Array.from({ length: 201 }, () => 'x'));
    eq('also when settling', tooManyIds.body?.code, 'TOO_MANY_ORDERS_SELECTED');
    eq('only delivered or returned can be set', (await settle('IN_TRANSIT', order.id)).status, 400);
  }

  section('An order with a label keeps its carrier and number');
  {
    const variant = await newVariant();
    const order = await newLabelledOrder(variant, 'AWB-1');
    eq('shipped without choosing a carrier', (await ship([{ orderId: order.id, trackingNumber: 'OTHER' }])).body?.succeeded, 1);
    const after = await orderOf(order.id);
    eq('same number', after.shipment.trackingNumber, 'AWB-1');
    eq('same carrier', after.shipment.courierAccountId, aramex.id);
  }

  section('Delivering by hand');
  {
    const variant = await newVariant();
    const order = await newOrder(variant);
    eq('not before it ships', reasons(await settle('DELIVERED', order.id)), 'ORDER_NOT_IN_TRANSIT');
    await ship([{ orderId: order.id, trackingNumber: 'D-1' }], first.id);

    const clicks = await Promise.all(Array.from({ length: 5 }, () => settle('DELIVERED', order.id)));
    eq('five clicks deliver once', clicks.reduce((sum, r) => sum + (r.body?.succeeded ?? 0), 0), 1);
    await expectStock('sold once', variant.id, 98, 0, 98);
    const after = await orderOf(order.id);
    eq('delivered', after.status, OrderStatus.DELIVERED);
    eq('cash recorded', Number(after.shipment?.collectedCash), COD);

    const owed = (await call('GET', '/shipments/awaiting-remittance')).body?.find((s) => s.trackingNumber === 'D-1');
    eq('listed as owed, with the carrier', owed?.courierAccount?.name, 'Carrier A');
    check('labels are not sent with the list', !!owed && !('labelPdf' in owed));
    eq('cannot then be returned', reasons(await settle('RETURNED', order.id)), 'ORDER_NOT_IN_TRANSIT');
  }

  section('A button and a webhook arriving together move stock once');
  {
    const variant = await newVariant();
    const order = await newLabelledOrder(variant, 'BOTH-1');
    await ship([{ orderId: order.id }]);
    await Promise.all([
      settle('DELIVERED', order.id), webhook('BOTH-1', 'DELIVERED'),
      settle('DELIVERED', order.id), webhook('BOTH-1', 'RETURNED'),
    ]);
    const { status } = await orderOf(order.id);
    if (status === OrderStatus.DELIVERED) await expectStock('delivered once', variant.id, 98, 0, 98);
    else await expectStock('returned once', variant.id, 100, 0, 100);
  }

  section('Returning by hand');
  {
    const variant = await newVariant();
    const order = await newOrder(variant);
    await ship([{ orderId: order.id }], second.id);
    eq('returned', (await settle('RETURNED', order.id)).body?.succeeded, 1);
    await expectStock('ready to sell again', variant.id, 100, 0, 100);
    const after = await orderOf(order.id);
    eq('order is returned', after.status, OrderStatus.RETURNED);
    eq('no cash recorded', after.shipment?.collectedCash, null);
  }

  finish();
}

main()
  .catch((err) => {
    console.error(`\n${err.message}`);
    if (err.cause) console.error(err.cause);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
