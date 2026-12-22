/**
 * Builds two demos under one login, with realistic orders in every status:
 * "Boutique Démo", a solo merchant, and "Bureau Démo", a fulfillment office
 * with three client stores. The workspace switcher moves between them.
 *
 *   npm run seed:demo      then sign in with the credentials it prints
 *
 * Re-running wipes and rebuilds those two workspaces only: it is also the reset.
 *
 * A non-local database (production, to show reviewers) needs an explicit opt-in
 * and a password of your own, never the built-in one:
 *
 *   SEED_ALLOW_REMOTE=1 SEED_PASSWORD='…' [SEED_EMAIL=demo@example.com] \
 *     DATABASE_URL='<public url>' node scripts/seed-demo.mjs
 */
import bcrypt from 'bcryptjs';
import { PDFDocument } from 'pdf-lib';
import pkg from '@mnadhem/database';

const { prisma, Courier, OrderStatus: O, ShipmentStatus: S, StoreType, createMerchantWorkspace, createFulfillmentWorkspace } =
  pkg;

const host = new URL(process.env.DATABASE_URL).hostname;
const remote = !['localhost', '127.0.0.1'].includes(host);
if (remote && process.env.SEED_ALLOW_REMOTE !== '1')
  throw new Error(`Refusing to seed "${host}": set SEED_ALLOW_REMOTE=1 to seed a non-local database.`);
if (remote && (process.env.SEED_PASSWORD ?? '').length < 12)
  throw new Error('A non-local database needs SEED_PASSWORD, at least 12 characters: the default is public.');

const SLUG = 'demo-store';
const OFFICE_SLUG = 'demo-office';
// [name, slug, products from CATALOG by index, orders per status as a share of MIX]
const OFFICE_CLIENTS = [
  ['Mode Lina', 'demo-office-mode', [0, 1, 6], 0.8],
  ['Beauté Jasmin', 'demo-office-beaute', [4, 5], 0.6],
  ['Urban Steps', 'demo-office-steps', [2, 3], 0.5],
];
/** Orders written at once: enough to hide the network's latency, within the connection pool. */
const PARALLEL = 8;
const EMAIL = process.env.SEED_EMAIL || 'demo@mnadhem.local';
const PASSWORD = process.env.SEED_PASSWORD || 'demo-password';

// Fixed seed, so every run gives the same screens to compare.
let seed = 42;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const int = (min, max) => min + Math.floor(rand() * (max - min + 1));
const pick = (list) => list[int(0, list.length - 1)];

// [product, sku, [[variant, colour, size, price, units ready to sell], ...]]
const CATALOG = [
  ['T-shirt coton', 'TSH', [['Blanc / M', 'Blanc', 'M', 39, 42], ['Blanc / L', 'Blanc', 'L', 39, 18], ['Noir / M', 'Noir', 'M', 39, 4], ['Noir / XL', 'Noir', 'XL', 42, 0]]],
  ['Robe longue brodée à manches évasées', 'ROB', [['Bordeaux / 38', 'Bordeaux', '38', 129.9, 7], ['Bordeaux / 40', 'Bordeaux', '40', 129.9, 2], ['Émeraude / 42', 'Émeraude', '42', 134.5, 11]]],
  ['Baskets urbaines', 'BSK', [['Blanc / 41', 'Blanc', '41', 159, 15], ['Blanc / 43', 'Blanc', '43', 159, 5], ['Noir / 42', 'Noir', '42', 165, 23]]],
  ['Sac à main cuir', 'SAC', [['Camel', 'Camel', null, 219, 3], ['Noir', 'Noir', null, 219, 9]]],
  ['Huile d’olive extra vierge 1 L', 'HUI', [['Bouteille', null, null, 28.5, 120]]],
  ['Coffret parfum', 'PRF', [['Oud 50 ml', null, '50 ml', 89.75, 31], ['Jasmin 50 ml', null, '50 ml', 84, 0]]],
  ['عباية كلاسيكية', 'ABY', [['أسود / L', 'أسود', 'L', 189, 14], ['كحلي / M', 'كحلي', 'M', 189, 6]]],
  ['Casquette', null, []],
];
// Each customer keeps one phone, so their history shows across orders. The 10 …
// range is not allocated in Tunisia: a reviewer tapping "call" reaches nobody.
const CUSTOMERS = ['Amira Trabelsi', 'Mohamed Ali Ben Romdhane', 'Sana Gharbi', 'Youssef Jlassi', 'محمد الهادي بن سالم', 'Ines Mejri', 'Khaled Bouazizi', 'Fatma Ezzahra Ben Abdallah El Kefi', 'Hatem Saidi', 'نور الهدى العياري', 'Rim Chebbi', 'Walid Hammami', 'Mariem Ayari', 'Sami Dridi', 'Olfa Mansouri'];
const PLACES = [['Tunis', 'La Marsa', 'Avenue Habib Bourguiba'], ['Sfax', 'Sakiet Ezzit', 'Route de Tunis km 5'], ['Sousse', 'Kalaa Kebira', 'Rue de la République'], ['Ariana', 'Ennasr', 'Avenue Hédi Nouira, imm. Les Jasmins, 3e étage'], ['Nabeul', 'Hammamet', 'Rue des Orangers'], ['Sidi Bouzid', 'Meknassy', null], ['Bizerte', 'Menzel Bourguiba', 'Rue Ibn Khaldoun'], ['Gabes', 'Mareth', null], ['Monastir', 'Ksar Hellal', 'Avenue de la Liberté'], ['Ben Arous', 'Ezzahra', 'Rue de Carthage']];

// [status, how many, youngest and oldest age in days]
const MIX = [
  [O.PENDING_FULFILLMENT, 11, 0, 1],
  [O.READY_FOR_SHIPMENT, 7, 0, 2],
  [O.PICKUP_REQUESTED, 5, 1, 3],
  [O.PROCESSING, 10, 2, 7],
  [O.DELIVERED, 22, 4, 29],
  [O.RETURNED, 8, 6, 28],
  [O.CANCELLED, 4, 1, 20],
];
const SHIPMENT_STATUS = {
  [O.READY_FOR_SHIPMENT]: S.PENDING,
  [O.PICKUP_REQUESTED]: S.PENDING,
  [O.PROCESSING]: S.IN_TRANSIT,
  [O.DELIVERED]: S.DELIVERED,
  [O.RETURNED]: S.RETURNED,
};
const HOLDS_STOCK = new Set([O.PENDING_FULFILLMENT, O.READY_FOR_SHIPMENT, O.PICKUP_REQUESTED, O.PROCESSING]);

const PATH = [O.PENDING_FULFILLMENT, O.READY_FOR_SHIPMENT, O.PICKUP_REQUESTED, O.PROCESSING];

/** The steps an order took to its status, spread between creation and the last change. */
function timeline(orderId, status, createdAt, lastAt) {
  const steps =
    status === O.CANCELLED ? [O.PENDING_FULFILLMENT, O.CANCELLED]
    : status === O.DELIVERED || status === O.RETURNED ? [...PATH, status]
    : PATH.slice(0, PATH.indexOf(status) + 1);
  const span = lastAt.getTime() - createdAt.getTime();
  return steps.slice(1).map((to, i, rest) => ({
    orderId,
    from: steps[i],
    to,
    createdAt: new Date(createdAt.getTime() + (span * (i + 1)) / rest.length),
  }));
}

async function labelPdf(awb, name) {
  const doc = await PDFDocument.create();
  const page = doc.addPage([288, 432]);
  page.drawText('DEMO LABEL - NOT VALID', { x: 24, y: 390, size: 14 });
  page.drawText(awb, { x: 24, y: 350, size: 24 });
  page.drawText(name, { x: 24, y: 320, size: 12 });
  return Buffer.from(await doc.save());
}

/** Deletes a demo workspace and everything in it, after checking it is the demo account's. */
async function wipe(slug) {
  const workspace = await prisma.workspace.findUnique({ where: { slug }, include: { stores: true } });
  if (!workspace) return;
  const owned = await prisma.workspaceMember.findFirst({
    where: { workspaceId: workspace.id, user: { email: EMAIL } },
  });
  if (!owned) throw new Error(`"${slug}" exists but is not ${EMAIL}'s: refusing to delete it.`);
  const storeIds = workspace.stores.map((s) => s.id);
  await prisma.webhookEvent.deleteMany({ where: { tenantId: { in: storeIds } } });
  await prisma.order.deleteMany({ where: { tenantId: { in: storeIds } } });
  await prisma.tenant.deleteMany({ where: { id: { in: storeIds } } });
  await prisma.adminAction.deleteMany({ where: { workspaceId: workspace.id } });
  await prisma.subscriptionPayment.deleteMany({ where: { workspaceId: workspace.id } });
  await prisma.workspace.delete({ where: { id: workspace.id } });
}

/** Runs `task` over `items`, PARALLEL at a time. */
async function inBatches(items, task) {
  for (let i = 0; i < items.length; i += PARALLEL) await Promise.all(items.slice(i, i + PARALLEL).map(task));
}

/**
 * A store's catalog and orders. `phonePrefix` keeps each store's customers
 * apart; `share` scales the order mix down for smaller stores.
 */
async function fillStore(tenant, { products, phonePrefix, share = 1 }) {
  const variants = [];
  for (const [name, sku, rows] of products) {
    const product = await prisma.product.create({
      data: {
        name,
        sku,
        tenantId: tenant.id,
        variants: {
          create: rows.map(([label, color, size, price, available], i) => ({
            name: label, color, size, price, sku: `${sku}-${i + 1}`, stockPhysical: available, stockAvailable: available,
          })),
        },
      },
      include: { variants: true },
    });
    variants.push(...product.variants);
  }
  if (variants.length === 0) return { orders: 0, variants: 0 };

  // Every random choice is made first, in order, so a run always gives the same
  // data however the writes below interleave.
  const reserved = new Map();
  const specs = [];
  let n = 0;
  for (const [status, count, minAge, maxAge] of MIX) {
    for (let i = 0; i < Math.max(1, Math.round(count * share)); i++) {
      n += 1;
      const [wilaya, commune, address] = pick(PLACES);
      const customer = int(0, CUSTOMERS.length - 1);
      const chosen = new Set(Array.from({ length: pick([1, 1, 1, 2, 3]) }, () => pick(variants)));
      const items = [...chosen].map((v) => ({ variantId: v.id, quantity: pick([1, 1, 1, 2, 3]), unitPrice: v.price }));
      const total = items.reduce((sum, item) => sum + Number(item.unitPrice) * item.quantity, 0).toFixed(2);
      const createdAt = new Date(Date.now() - int(minAge, maxAge) * 86_400_000 - int(1, 50) * 60_000);
      // In the current status for part of its life, so some orders are overdue.
      const statusChangedAt = status === O.PENDING_FULFILLMENT
        ? createdAt
        : new Date(createdAt.getTime() + (Date.now() - createdAt.getTime()) * (0.2 + rand() * 0.6));
      if (HOLDS_STOCK.has(status))
        for (const item of items) reserved.set(item.variantId, (reserved.get(item.variantId) ?? 0) + item.quantity);
      specs.push({
        n, i, status, wilaya, commune, address, items, total, createdAt, statusChangedAt,
        customerName: CUSTOMERS[customer],
        customerPhone: `10 ${phonePrefix} ${String(customer + 1).padStart(3, '0')}`,
        pickup: status === O.READY_FOR_SHIPMENT ? null : `DEMO-PICKUP-${int(1, 4)}`,
      });
    }
  }

  await inBatches(specs, async (o) => {
    const shipmentStatus = SHIPMENT_STATUS[o.status];
    const delivered = o.status === O.DELIVERED;
    const awb = `DEMO${4_700_000_000 + o.n}${phonePrefix}`;
    const order = await prisma.order.create({
      data: {
        reference: `ORD-${o.createdAt.toISOString().slice(0, 10).replaceAll('-', '')}-${String(o.n).padStart(4, '0')}`,
        codAmount: o.total,
        customerName: o.customerName,
        customerPhone: o.customerPhone,
        wilaya: o.wilaya, commune: o.commune, address: o.address,
        status: o.status, createdAt: o.createdAt, statusChangedAt: o.statusChangedAt,
        tenantId: tenant.id,
        items: { create: o.items },
        ...(shipmentStatus && {
          shipment: {
            create: {
              tenantId: tenant.id,
              trackingNumber: awb,
              courier: Courier.ARAMEX,
              status: shipmentStatus,
              awbGeneratedAt: o.createdAt,
              labelPdf: await labelPdf(awb, `Order ${o.n}`),
              pickupReference: o.pickup,
              collectedCash: delivered ? o.total : null,
              // Every other delivered parcel is still unpaid, so Remittance has work in it.
              remittedAt: delivered && o.i % 2 ? new Date() : null,
            },
          },
        }),
      },
    });
    await prisma.orderStatusEvent.createMany({ data: timeline(order.id, o.status, o.createdAt, o.statusChangedAt) });
  });

  // Added last so each variant keeps the "ready to sell" figure chosen above.
  for (const [id, quantity] of reserved)
    await prisma.variant.update({
      where: { id },
      data: { stockReserved: quantity, stockPhysical: { increment: quantity } },
    });

  const broken = (await prisma.variant.findMany({ where: { product: { tenantId: tenant.id } } })).filter(
    (v) => v.stockAvailable !== v.stockPhysical - v.stockReserved,
  );
  if (broken.length) throw new Error(`Stock does not add up for ${broken.length} variants in ${tenant.name}`);
  console.log(`  ${tenant.name}: ${n} orders, ${variants.length} variants`);
  return { orders: n, variants: variants.length };
}

async function main() {
  console.log(`Seeding ${host}…`);
  await wipe(SLUG);
  await wipe(OFFICE_SLUG);

  const passwordHash = await bcrypt.hash(PASSWORD, 10);
  const user = await prisma.user.upsert({
    where: { email: EMAIL },
    update: { passwordHash },
    create: { email: EMAIL, name: 'Demo', passwordHash, locale: 'fr' },
  });

  const { store } = await createMerchantWorkspace(prisma, {
    userId: user.id,
    name: 'Boutique Démo',
    slug: SLUG,
    storeType: StoreType.MANUAL,
  });
  await fillStore(store, { products: CATALOG, phonePrefix: '000' });

  const office = await createFulfillmentWorkspace(prisma, { userId: user.id, name: 'Bureau Démo', slug: OFFICE_SLUG });
  for (const [k, [name, slug, productIndexes, share]] of OFFICE_CLIENTS.entries()) {
    const client = await prisma.tenant.create({
      data: { name, slug, storeType: StoreType.MANUAL, workspaceId: office.id },
    });
    await fillStore(client, {
      products: productIndexes.map((index) => CATALOG[index]),
      phonePrefix: `${k + 1}00`,
      share,
    });
  }

  console.log(
    `Done: "Boutique Démo" and "Bureau Démo" (${OFFICE_CLIENTS.length} client stores)\n` +
      `Sign in: ${EMAIL} / ${remote ? '(the SEED_PASSWORD you set)' : PASSWORD}`,
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
