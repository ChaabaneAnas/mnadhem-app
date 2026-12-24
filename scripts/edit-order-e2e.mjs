/**
 * End-to-end run of editing an order: what may change, the stock it holds and
 * the amount to collect. Needs only the API, no carrier.
 *
 *   npm run test:edit-order
 */
import pkg from '@mnadhem/database';
import { AUTH_SECRET, api, createFixtureStore, eq, expectStock, finish, section, wipeTenant } from './e2e-lib.mjs';

const { prisma } = pkg;
const SLUG = 'edit-order-e2e';

let tenant;
let product;
let n = 0;

const newVariant = (stock = 10, price = '20.00') =>
  prisma.variant.create({
    data: { name: `V${(n += 1)}`, price, stockPhysical: stock, stockAvailable: stock, productId: product.id },
  });
const line = (variant, quantity) => ({ variantId: variant.id, quantity });
const create = (items, over = {}) =>
  api('POST', '/orders/manual', {
    reference: `E-${(n += 1)}`, codAmount: 47, customerName: 'Client', customerPhone: '20000000',
    wilaya: 'Tunis', commune: 'La Marsa', address: 'Rue 1', items, ...over,
  }, tenant.id);
const read = (id) => prisma.order.findUnique({ where: { id }, include: { items: true } });
/** Saves the order as it stands, with `over` on top. */
async function edit(id, over = {}, tenantId = tenant.id) {
  const o = await read(id);
  return api('PATCH', `/orders/${id}`, {
    updatedAt: o.updatedAt, customerName: o.customerName, customerPhone: o.customerPhone, wilaya: o.wilaya,
    commune: o.commune ?? undefined, address: o.address ?? undefined,
    items: o.items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })), ...over,
  }, tenantId);
}

async function main() {
  if (!AUTH_SECRET) throw new Error('AUTH_SECRET is not set — run via `npm run test:edit-order`');
  tenant = await createFixtureStore(SLUG);
  product = await prisma.product.create({ data: { name: 'Produit', tenantId: tenant.id } });

  section('Customer details');
  {
    const v = await newVariant();
    const { id } = (await create([line(v, 2)])).body;
    const res = await edit(id, { customerName: 'Autre', customerPhone: '+216 22 333 444', wilaya: 'Sfax', commune: '', address: undefined });
    eq('saved', res.status, 200);
    const o = await read(id);
    eq('new details', `${o.customerName} ${o.wilaya} ${o.commune} ${o.address}`, 'Autre Sfax null null');
    eq('customer history follows the phone', o.customerPhoneKey, '22333444');
    eq('an agreed amount is left alone', Number(o.codAmount), 47);
    await expectStock('stock untouched', v.id, 10, 2, 8);
    eq('a phone is required', (await edit(id, { customerPhone: '' })).status, 400);
    eq('a governorate is required', (await edit(id, { wilaya: '' })).status, 400);
  }

  section('Products, stock and amount');
  {
    const [a, b, c] = [await newVariant(), await newVariant(), await newVariant(10, '5.50')];
    const { id } = (await create([line(a, 2), line(b, 3)])).body;
    await prisma.variant.updateMany({ where: { id: { in: [a.id, b.id] } }, data: { price: '99.00' } });
    eq('more of one, one removed, one added', (await edit(id, { items: [line(a, 4), line(c, 2)] })).status, 200);
    await expectStock('raised', a.id, 10, 4, 6);
    await expectStock('removed', b.id, 10, 0, 10);
    await expectStock('added', c.id, 10, 2, 8);
    eq('sold price kept, new line at today\'s', Number((await read(id)).codAmount), 4 * 20 + 2 * 5.5);

    eq('all the stock can be used', (await edit(id, { items: [line(a, 10)] })).status, 200);
    const tooMany = await edit(id, { customerName: 'Non', items: [line(a, 11), line(b, 1)] });
    eq('not one more', tooMany.body?.code, 'NOT_ENOUGH_STOCK');
    eq('and nothing is saved', (await read(id)).customerName, 'Client');
    await expectStock('nor reserved', b.id, 10, 0, 10);

    await prisma.variant.update({ where: { id: a.id }, data: { deletedAt: new Date() } });
    eq('fewer of an archived product', (await edit(id, { items: [line(a, 3)] })).status, 200);
    await expectStock('given back', a.id, 10, 3, 7);
    eq('but not more', (await edit(id, { items: [line(a, 4)] })).body?.code, 'INVALID_VARIANTS');
    eq('an order needs a product', (await edit(id, { items: [] })).status, 400);
    eq('nor the same one twice', (await edit(id, { items: [line(b, 1), line(b, 1)] })).body?.code, 'INVALID_VARIANTS');
    eq('nor none of it', (await edit(id, { items: [line(b, 0)] })).status, 400);

    await api('PATCH', `/orders/${id}/cancel`, undefined, tenant.id);
    await expectStock('cancelling gives back the edited quantity', a.id, 10, 0, 10);
    eq('a cancelled order is closed', (await edit(id)).body?.code, 'ORDER_NOT_EDITABLE');
  }

  section('Other stores');
  {
    const v = await newVariant();
    const { id } = (await create([line(v, 1)])).body;
    const other = await createFixtureStore(`${SLUG}-other`);
    const theirs = await prisma.product.create({
      data: { name: 'P', tenantId: other.id, variants: { create: { name: 'X', price: '1.00', stockPhysical: 5, stockAvailable: 5 } } },
      include: { variants: true },
    });
    eq('their order cannot be edited', (await edit(id, {}, other.id)).status, 404);
    eq('nor their product added', (await edit(id, { items: [line(theirs.variants[0], 1)] })).body?.code, 'INVALID_VARIANTS');
  }

  section('At the same moment');
  {
    const v = await newVariant();
    const { id } = (await create([line(v, 1)])).body;
    const both = await Promise.all([edit(id, { items: [line(v, 4)] }), edit(id, { items: [line(v, 6)] })]);
    eq('two saves of one version: one wins', both.map((r) => r.status).sort().join(), '200,409');
    eq('the other is told', both.find((r) => r.status === 409)?.body?.code, 'ORDER_CHANGED');
    const kept = (await read(id)).items[0].quantity;
    await expectStock('stock matches the winner', v.id, 10, kept, 10 - kept);

    const last = await newVariant(3);
    const orders = await Promise.all(Array.from({ length: 8 }, () => create([line(last, 1)])));
    eq('3 units, 8 buyers: 3 orders', orders.filter((r) => r.status === 201).length, 3);
    eq('the rest are told why', orders.filter((r) => r.body?.code === 'NOT_ENOUGH_STOCK').length, 5);
    await expectStock('never oversold', last.id, 3, 3, 0);
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await wipeTenant(SLUG).catch(() => {});
    await wipeTenant(`${SLUG}-other`).catch(() => {});
    finish();
    await prisma.$disconnect();
  });
