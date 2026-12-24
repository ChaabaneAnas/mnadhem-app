/**
 * End-to-end run of the workspace layer: requests are checked against the
 * store's workspace, carriers belong to the workspace, and webhooks are matched
 * within it. Needs a running API (no carrier is called).
 *
 *   npm run test:workspace
 */
import pkg from '@mnadhem/database';
import { API, AUTH_SECRET, api, check, createFixtureStore, ensureUser, eq, finish, section, wipeTenant } from './e2e-lib.mjs';

const { prisma, Courier, OrderStatus, ShipmentStatus } = pkg;

const A = 'workspace-e2e-a';
const B = 'workspace-e2e-b';
const OUTSIDER = 'e2e-outsider';
let slugA = A;

async function newOrder(store) {
  const product = await prisma.product.create({
    data: {
      name: 'Produit',
      tenantId: store.id,
      variants: { create: { name: 'M', price: '50.00', stockPhysical: 5, stockAvailable: 5 } },
    },
    include: { variants: true },
  });
  const res = await api('POST', '/orders/manual', {
    reference: `WS-${Date.now()}`,
    codAmount: 50,
    customerName: 'Client Test',
    customerPhone: '20000000',
    wilaya: 'Sousse',
    items: [{ variantId: product.variants[0].id, quantity: 1 }],
  }, store.id);
  if (res.status !== 201) throw new Error(`Could not create an order: ${res.text}`);
  return res.body;
}

const hook = (slug, secret, trackingNumber, status) =>
  fetch(`${API}/webhooks/${slug}/aramex`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': secret },
    body: JSON.stringify({ WaybillNumber: trackingNumber, Status: status }),
  });

const shipmentOf = (orderId) => prisma.shipment.findUnique({ where: { orderId } });

async function main() {
  if (!AUTH_SECRET) throw new Error('AUTH_SECRET is not set — run via `npm run test:workspace`');
  const a = await createFixtureStore(A);
  const b = await createFixtureStore(B);
  await ensureUser(OUTSIDER);

  section('Requests are checked against the workspace');
  eq('existing fixture token still accepted', (await api('GET', '/couriers', undefined, a.id)).status, 200);
  eq('non-member rejected', (await api('GET', '/couriers', undefined, a.id, OUTSIDER)).status, 401);
  eq('unknown store rejected', (await api('GET', '/couriers', undefined, 'no-such-store')).status, 401);

  section("Another workspace's carrier cannot be used");
  const bCarrier = (await api('POST', '/couriers/manual', { name: 'B Express' }, b.id)).body;
  const order = await newOrder(a);
  const res = await api('POST', '/orders/ship', { courierAccountId: bCarrier?.id, orders: [{ orderId: order.id }] }, a.id);
  eq('refused', res.body?.code, 'CARRIER_NOT_FOUND');
  const listed = (await api('GET', '/couriers', undefined, a.id)).body;
  eq('A lists only its carriers', Array.isArray(listed) && !listed.some((c) => c.id === bCarrier?.id), true);

  section('Webhooks are matched within the workspace');
  for (const [store, secret] of [[a, 'secret-a'], [b, 'secret-b']])
    await prisma.courierAccount.create({
      data: { workspaceId: store.workspaceId, courier: Courier.ARAMEX, name: 'Aramex', webhookSecretCipher: secret },
    });
  const aramexA = await prisma.courierAccount.findFirst({ where: { workspaceId: a.workspaceId, courier: Courier.ARAMEX } });
  const labelled = await newOrder(a);
  const tracking = `WS-${Date.now()}`;
  await prisma.order.update({
    where: { id: labelled.id },
    data: {
      status: OrderStatus.READY_FOR_SHIPMENT,
      shipment: { create: { tenantId: labelled.tenantId, trackingNumber: tracking, courier: Courier.ARAMEX, courierAccountId: aramexA.id, awbGeneratedAt: new Date() } },
    },
  });
  eq('other workspace answered', (await hook(B, 'secret-b', tracking, 'DELIVERED')).status, 200);
  eq('other workspace cannot move it', (await shipmentOf(labelled.id)).status, ShipmentStatus.PENDING);
  eq('own workspace answered', (await hook(A, 'secret-a', tracking, 'IN_TRANSIT')).status, 200);
  eq('own workspace moves it', (await shipmentOf(labelled.id)).status, ShipmentStatus.IN_TRANSIT);

  section('Changing the store slug moves the webhook path');
  const renamed = await api('PATCH', `/tenants/${a.id}`, { slug: `${A}-new` }, a.id);
  eq('slug changed', renamed.status, 200);
  if (renamed.status === 200) slugA = `${A}-new`;
  eq('path follows', (await api('GET', '/couriers/catalog', undefined, a.id)).body?.find((c) => c.courier === 'ARAMEX')?.connection.webhookPath, `/api/v1/webhooks/${A}-new/aramex`);
  eq('old path refused', (await hook(A, 'secret-a', tracking, 'DELIVERED')).status, 404);
  eq('new path accepted', (await hook(`${A}-new`, 'secret-a', tracking, 'DELIVERED')).status, 200);
  eq("a store slug held by another workspace is refused", (await api('PATCH', `/tenants/${a.id}`, { slug: B }, a.id)).body?.code, 'SLUG_TAKEN');

  section('Removed staff lose access on the next request');
  await prisma.workspaceMember.deleteMany({ where: { workspaceId: a.workspaceId } });
  eq('removed member rejected', (await api('GET', '/orders', undefined, a.id)).status, 401);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await wipeTenant(slugA).catch(() => {});
    await wipeTenant(B).catch(() => {});
    finish();
    await prisma.$disconnect();
  });
