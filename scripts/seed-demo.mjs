/**
 * Fills a "demo-store" with realistic orders in every status, for UI review.
 *
 *   npm run seed:demo      then sign in with the credentials it prints
 *
 * Re-running wipes and rebuilds that store only: it is also the reset.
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

const { prisma, Courier, OrderStatus: O, ShipmentStatus: S, StoreType, createMerchantWorkspace } = pkg;

const host = new URL(process.env.DATABASE_URL).hostname;
const remote = !['localhost', '127.0.0.1'].includes(host);
if (remote && process.env.SEED_ALLOW_REMOTE !== '1')
  throw new Error(`Refusing to seed "${host}": set SEED_ALLOW_REMOTE=1 to seed a non-local database.`);
if (remote && (process.env.SEED_PASSWORD ?? '').length < 12)
  throw new Error('A non-local database needs SEED_PASSWORD, at least 12 characters: the default is public.');

const SLUG = 'demo-store';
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

async function main() {
  const old = await prisma.tenant.findUnique({ where: { slug: SLUG } });
  if (old) {
    // The wipe removes a whole workspace: make sure it is the demo account's.
    const owned = await prisma.workspaceMember.findFirst({
      where: { workspaceId: old.workspaceId, user: { email: EMAIL } },
    });
    if (!owned) throw new Error(`"${SLUG}" exists but is not ${EMAIL}'s: refusing to delete it.`);
    await prisma.webhookEvent.deleteMany({ where: { tenantId: old.id } });
    await prisma.order.deleteMany({ where: { tenantId: old.id } });
    await prisma.tenant.delete({ where: { id: old.id } });
    await prisma.workspace.delete({ where: { id: old.workspaceId } });
  }

  const passwordHash = await bcrypt.hash(PASSWORD, 10);
  const user = await prisma.user.upsert({
    where: { email: EMAIL },
    update: { passwordHash },
    create: { email: EMAIL, name: 'Demo', passwordHash, locale: 'fr' },
  });
  const { store: tenant } = await createMerchantWorkspace(prisma, {
    userId: user.id,
    name: 'Boutique Démo',
    slug: SLUG,
    storeType: StoreType.MANUAL,
  });

  const variants = [];
  for (const [name, sku, rows] of CATALOG) {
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

  const reserved = new Map();
  let n = 0;
  for (const [status, count, minAge, maxAge] of MIX) {
    for (let i = 0; i < count; i++) {
      n += 1;
      const [wilaya, commune, address] = pick(PLACES);
      const customer = int(0, CUSTOMERS.length - 1);
      const customerName = CUSTOMERS[customer];
      const chosen = new Set(Array.from({ length: pick([1, 1, 1, 2, 3]) }, () => pick(variants)));
      const items = [...chosen].map((v) => ({ variantId: v.id, quantity: pick([1, 1, 1, 2, 3]), unitPrice: v.price }));
      const total = items.reduce((sum, item) => sum + Number(item.unitPrice) * item.quantity, 0).toFixed(2);
      const createdAt = new Date(Date.now() - int(minAge, maxAge) * 86_400_000 - int(1, 50) * 60_000);
      // In the current status for part of its life, so some orders are overdue.
      const statusChangedAt = status === O.PENDING_FULFILLMENT
        ? createdAt
        : new Date(createdAt.getTime() + (Date.now() - createdAt.getTime()) * (0.2 + rand() * 0.6));
      const shipmentStatus = SHIPMENT_STATUS[status];
      const delivered = status === O.DELIVERED;
      const awb = String(4_700_000_000 + n);

      if (HOLDS_STOCK.has(status))
        for (const item of items) reserved.set(item.variantId, (reserved.get(item.variantId) ?? 0) + item.quantity);

      const order = await prisma.order.create({
        data: {
          reference: `ORD-${createdAt.toISOString().slice(0, 10).replaceAll('-', '')}-${String(n).padStart(4, '0')}`,
          codAmount: total,
          customerName,
          customerPhone: `10 000 ${String(customer + 1).padStart(3, '0')}`,
          wilaya, commune, address, status, createdAt, statusChangedAt,
          tenantId: tenant.id,
          items: { create: items },
          ...(shipmentStatus && {
            shipment: {
              create: {
                trackingNumber: `DEMO${awb}`,
                courier: Courier.ARAMEX,
                status: shipmentStatus,
                awbGeneratedAt: createdAt,
                labelPdf: await labelPdf(`DEMO${awb}`, `Order ${n}`),
                pickupReference: status === O.READY_FOR_SHIPMENT ? null : `DEMO-PICKUP-${int(1, 4)}`,
                collectedCash: delivered ? total : null,
                // Every other delivered parcel is still unpaid, so Remittance has work in it.
                remittedAt: delivered && i % 2 ? new Date() : null,
              },
            },
          }),
        },
      });
      await prisma.orderStatusEvent.createMany({ data: timeline(order.id, status, createdAt, statusChangedAt) });
    }
  }

  // Added last so each variant keeps the "ready to sell" figure chosen above.
  for (const [id, quantity] of reserved)
    await prisma.variant.update({
      where: { id },
      data: { stockReserved: quantity, stockPhysical: { increment: quantity } },
    });

  const broken = (await prisma.variant.findMany({ where: { product: { tenantId: tenant.id } } })).filter(
    (v) => v.stockAvailable !== v.stockPhysical - v.stockReserved,
  );
  if (broken.length) throw new Error(`Stock does not add up for ${broken.length} variants`);

  console.log(
    `${n} orders, ${variants.length} variants in "${tenant.name}" on ${host}\n` +
      `Sign in: ${EMAIL} / ${remote ? '(the SEED_PASSWORD you set)' : PASSWORD}`,
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
