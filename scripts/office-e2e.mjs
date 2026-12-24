/**
 * End-to-end run of a fulfillment office: one workspace, several client
 * stores, staff working on one store or "All stores". Needs a running API
 * (no carrier is called).
 *
 *   npm run test:office
 */
import pkg from '@mnadhem/database';
import {
  AUTH_SECRET, api, check, createFixtureOffice, createFixtureStore, ensureUser, eq, finish, section,
  wipeOffice, wipeTenant,
} from './e2e-lib.mjs';

const { prisma, StaffRole, acceptInvite } = pkg;

const OFFICE = 'office-e2e';
const S1 = 'office-e2e-s1';
const S2 = 'office-e2e-s2';
const OTHER = 'office-e2e-other';
const OUTSIDER = 'e2e-outsider';
const S3 = 'office-e2e-s3';
const NEWCOMER = 'e2e-newcomer';
const DEPUTY = 'e2e-deputy';
const CLERK = 'e2e-clerk';

let ws;
const all = () => ({ workspaceId: ws.id, storeId: null });
const only = (store) => ({ workspaceId: ws.id, storeId: store.id });
const ids = (res) => (Array.isArray(res.body) ? res.body.map((r) => r.id) : []);

async function stockedProduct(store) {
  return prisma.product.create({
    data: {
      name: `Produit ${store.slug}`,
      tenantId: store.id,
      variants: { create: { name: 'M', price: '50.00', stockPhysical: 20, stockAvailable: 20 } },
    },
    include: { variants: true },
  });
}

let n = 0;
const orderBody = (variantId, storeId) => ({
  reference: `OF-${Date.now()}-${(n += 1)}`,
  codAmount: 50,
  customerName: 'Client Test',
  customerPhone: '20000000',
  wilaya: 'Sousse',
  items: [{ variantId, quantity: 1 }],
  ...(storeId && { storeId }),
});

async function main() {
  if (!AUTH_SECRET) throw new Error('AUTH_SECRET is not set — run via `npm run test:office`');
  const office = await createFixtureOffice(OFFICE, [S1, S2]);
  ws = office.workspace;
  const [s1, s2] = office.stores;
  const other = await createFixtureStore(OTHER);
  await ensureUser(OUTSIDER);
  await ensureUser(CLERK);
  await prisma.workspaceMember.create({ data: { workspaceId: ws.id, userId: CLERK, role: StaffRole.STAFF } });

  const p1 = await stockedProduct(s1);
  const p2 = await stockedProduct(s2);
  const o1 = (await api('POST', '/orders/manual', orderBody(p1.variants[0].id), only(s1))).body;
  const o2 = (await api('POST', '/orders/manual', orderBody(p2.variants[0].id), only(s2))).body;

  section('Scope: one store or all stores');
  const listAll = await api('GET', '/orders', undefined, all());
  eq('all stores answered', listAll.status, 200);
  eq('all stores lists both orders', [o1?.id, o2?.id].every((id) => ids(listAll).includes(id)), true);
  eq('rows name their store', listAll.body?.find?.((o) => o.id === o2?.id)?.tenant?.name, S2);
  const listS1 = await api('GET', '/orders', undefined, only(s1));
  eq('one store lists only its orders', ids(listS1).includes(o1?.id) && !ids(listS1).includes(o2?.id), true);
  const productsAll = await api('GET', '/products', undefined, all());
  eq('all stores lists both products', [p1.id, p2.id].every((id) => ids(productsAll).includes(id)), true);

  section('Creating under All stores needs a store');
  eq('no store → STORE_REQUIRED', (await api('POST', '/orders/manual', orderBody(p2.variants[0].id), all())).body?.code, 'STORE_REQUIRED');
  const inS2 = await api('POST', '/orders/manual', orderBody(p2.variants[0].id, s2.id), all());
  eq('named store → created', inS2.status, 201);
  eq('…in that store', inS2.body?.tenantId, s2.id);
  eq('foreign store → STORE_NOT_IN_SCOPE', (await api('POST', '/orders/manual', orderBody(p2.variants[0].id, other.id), all())).body?.code, 'STORE_NOT_IN_SCOPE');
  eq('product without store → STORE_REQUIRED', (await api('POST', '/products', { name: 'X' }, all())).body?.code, 'STORE_REQUIRED');
  eq('product with store → created', (await api('POST', '/products', { name: 'X', storeId: s1.id }, all())).body?.tenantId, s1.id);

  section("One store's session cannot touch another store's orders");
  eq('cancel refused', (await api('PATCH', `/orders/${o2.id}/cancel`, undefined, only(s1))).status, 404);
  const manual = await api('POST', '/couriers/manual', { name: 'Office Express' }, all());
  const shipS1 = await api('POST', '/orders/ship', { courierAccountId: manual.body?.id, orders: [{ orderId: o2.id }] }, only(s1));
  eq('ship skipped as not found', shipS1.body?.skipped?.[0]?.reason, 'ORDER_NOT_FOUND');

  section('All stores acts on several stores at once');
  const shipAll = await api('POST', '/orders/ship', { courierAccountId: manual.body?.id, orders: [{ orderId: o1.id }, { orderId: o2.id }] }, all());
  eq('both shipped in one call', shipAll.body?.succeeded, 2);
  const summary = await api('GET', '/stats/summary', undefined, all());
  eq('dashboard answers across stores', summary.status, 200);

  section('Membership and store are checked');
  eq('non-member → 401', (await api('GET', '/orders', undefined, all(), OUTSIDER)).status, 401);
  eq('store of another workspace → 401', (await api('GET', '/orders', undefined, { workspaceId: ws.id, storeId: other.id })).status, 401);
  eq('pre-workspace token still accepted', (await api('GET', '/orders', undefined, s1.id)).status, 200);

  section('STAFF role cannot change carriers');
  eq('STAFF reads orders', (await api('GET', '/orders', undefined, all(), CLERK)).status, 200);
  eq('STAFF lists carriers', (await api('GET', '/couriers', undefined, all(), CLERK)).status, 200);
  eq('STAFF cannot connect Aramex', (await api('POST', '/couriers/ARAMEX/connect', {}, all(), CLERK)).status, 403);
  eq('STAFF cannot turn Aramex off', (await api('POST', '/couriers/ARAMEX/turn-off', undefined, all(), CLERK)).status, 403);
  eq('STAFF cannot add a carrier', (await api('POST', '/couriers/manual', { name: 'Nope' }, all(), CLERK)).body?.code, 'INSUFFICIENT_PERMISSIONS');

  section('Stores of an office');
  const created = await api('POST', '/stores', { name: 'Store Three', slug: S3 }, all());
  eq('store created', created.status, 201);
  const listed = await api('GET', '/stores', undefined, all());
  eq('listed with the others', ids(listed).includes(created.body?.id) && listed.body.length === 3, true);
  eq('new store is in All stores at once', (await api('POST', '/products', { name: 'Y', storeId: created.body?.id }, all())).status, 201);
  eq('slug of another store refused', (await api('POST', '/stores', { name: 'Dup', slug: S1 }, all())).body?.code, 'SLUG_TAKEN');
  eq('slug of a workspace refused', (await api('POST', '/stores', { name: 'Dup', slug: OTHER }, all())).body?.code, 'SLUG_TAKEN');
  eq('STAFF cannot add a store', (await api('POST', '/stores', { name: 'Nope', slug: 'office-e2e-nope' }, all(), CLERK)).status, 403);
  eq('a merchant cannot add a store', (await api('POST', '/stores', { name: 'Nope', slug: 'office-e2e-nope' }, other.id)).body?.code, 'NOT_AN_OFFICE');

  const openOrder = (await api('POST', '/orders/manual', orderBody(p1.variants[0].id, s1.id), all())).body;
  eq('archive with an open order refused', (await api('PATCH', `/stores/${s1.id}`, { archived: true }, all())).body?.code, 'STORE_HAS_OPEN_ORDERS');
  eq('ship-in-progress orders count as open too', (await api('PATCH', `/stores/${s2.id}`, { archived: true }, all())).body?.code, 'STORE_HAS_OPEN_ORDERS');
  await api('PATCH', `/orders/${openOrder.id}/cancel`, undefined, all());
  const archived = await api('PATCH', `/stores/${created.body?.id}`, { archived: true }, all());
  eq('store with no open orders archived', Boolean(archived.body?.archivedAt), true);
  eq('archived store still readable', (await api('GET', '/orders', undefined, { workspaceId: ws.id, storeId: created.body?.id })).status, 200);
  eq('unarchived', (await api('PATCH', `/stores/${created.body?.id}`, { archived: false }, all())).body?.archivedAt, null);
  eq('renamed', (await api('PATCH', `/stores/${created.body?.id}`, { name: 'Store 3' }, all())).body?.name, 'Store 3');

  section('Workspace settings');
  const renamedWs = await api('PATCH', '/workspace', { name: 'Office E2E', slug: `${OFFICE}-renamed` }, all());
  eq('workspace renamed', renamedWs.body?.slug, `${OFFICE}-renamed`);
  eq('webhook path follows', (await api('GET', '/couriers/catalog', undefined, all())).body?.find((c) => c.courier === 'ARAMEX')?.connection.webhookPath, `/api/v1/webhooks/${OFFICE}-renamed/aramex`);
  await api('PATCH', '/workspace', { slug: OFFICE }, all());
  const merchantWs = await api('PATCH', '/workspace', { name: 'Other Renamed' }, other.id);
  const otherNow = await prisma.tenant.findUnique({ where: { id: other.id } });
  eq("a merchant's store follows its workspace name", otherNow.name, 'Other Renamed');
  eq('…and the workspace too', merchantWs.body?.name, 'Other Renamed');
  eq('STAFF cannot rename', (await api('PATCH', '/workspace', { name: 'Nope' }, all(), CLERK)).status, 403);

  section('Staff invites');
  await ensureUser(NEWCOMER);
  await ensureUser(DEPUTY);
  await prisma.workspaceMember.deleteMany({ where: { userId: { in: [NEWCOMER, DEPUTY] } } });
  const inv = await api('POST', '/team/invites', { role: 'STAFF' }, all());
  eq('invite created', inv.status, 201);
  check('token returned once', typeof inv.body?.token === 'string' && inv.body.token.length > 30);
  const stored = await prisma.invite.findUnique({ where: { id: inv.body?.id } });
  check('only a hash is stored', stored && stored.tokenHash !== inv.body?.token);
  eq('pending invite listed without token', (await api('GET', '/team', undefined, all())).body?.invites?.find?.((i) => i.id === inv.body?.id)?.token, undefined);
  eq('accepted', (await acceptInvite(prisma, inv.body.token, NEWCOMER)).workspaceId, ws.id);
  eq('newcomer is STAFF', (await prisma.workspaceMember.findFirst({ where: { workspaceId: ws.id, userId: NEWCOMER } }))?.role, 'STAFF');
  eq('newcomer can work', (await api('GET', '/orders', undefined, all(), NEWCOMER)).status, 200);
  eq('second use refused', (await acceptInvite(prisma, inv.body.token, DEPUTY)).error, 'INVITE_USED');
  eq('unknown link refused', (await acceptInvite(prisma, 'not-a-real-token', DEPUTY)).error, 'INVITE_INVALID');
  const late = await api('POST', '/team/invites', { role: 'ADMIN' }, all());
  await prisma.invite.update({ where: { id: late.body.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
  eq('expired link refused', (await acceptInvite(prisma, late.body.token, DEPUTY)).error, 'INVITE_EXPIRED');
  check('…and no membership created', !(await prisma.workspaceMember.findFirst({ where: { workspaceId: ws.id, userId: DEPUTY } })));
  eq('STAFF cannot invite', (await api('POST', '/team/invites', { role: 'STAFF' }, all(), CLERK)).status, 403);

  const adminInv = await api('POST', '/team/invites', { role: 'ADMIN' }, all());
  await acceptInvite(prisma, adminInv.body.token, DEPUTY);
  eq('ADMIN cannot invite an ADMIN', (await api('POST', '/team/invites', { role: 'ADMIN' }, all(), DEPUTY)).status, 403);
  eq('ADMIN can invite STAFF', (await api('POST', '/team/invites', { role: 'STAFF' }, all(), DEPUTY)).status, 201);
  const team = (await api('GET', '/team', undefined, all())).body;
  const memberOf = (u) => team?.members?.find?.((m) => m.userId === u)?.id;
  eq('ADMIN cannot remove the OWNER', (await api('DELETE', `/team/members/${memberOf('e2e-runner')}`, undefined, all(), DEPUTY)).body?.code, 'CANNOT_CHANGE_OWNER');
  eq('OWNER cannot be demoted', (await api('PATCH', `/team/members/${memberOf('e2e-runner')}`, { role: 'STAFF' }, all())).body?.code, 'CANNOT_CHANGE_OWNER');
  eq('nobody can grant OWNER', (await api('PATCH', `/team/members/${memberOf(CLERK)}`, { role: 'OWNER' }, all())).status, 403);
  eq('ADMIN promotes STAFF? no, only to STAFF', (await api('PATCH', `/team/members/${memberOf(CLERK)}`, { role: 'ADMIN' }, all(), DEPUTY)).status, 403);
  eq('OWNER demotes the ADMIN', (await api('PATCH', `/team/members/${memberOf(DEPUTY)}`, { role: 'STAFF' }, all())).body?.role, 'STAFF');
  eq('removed', (await api('DELETE', `/team/members/${memberOf(NEWCOMER)}`, undefined, all())).body?.removed, true);
  eq('removed member rejected on the next request', (await api('GET', '/orders', undefined, all(), NEWCOMER)).status, 401);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await wipeOffice(OFFICE).catch((e) => console.error(e));
    await wipeTenant(OTHER).catch(() => {});
    finish();
    await prisma.$disconnect();
  });
