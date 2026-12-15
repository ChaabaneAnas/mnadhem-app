/**
 * Verifies the workspaces backfill migration against a snapshot taken before it ran.
 *
 *   node --env-file=apps/api/.env scripts/check-workspace-backfill.mjs <snapshot.json>
 *
 * The snapshot holds the pre-migration TenantMember rows, CourierAccount → tenant
 * pairs and per-store counts. Exits 1 on any mismatch.
 */
import { readFileSync } from 'node:fs';
import pkg from '@mnadhem/database';
import { check, finish } from './e2e-lib.mjs';

const { prisma } = pkg;
const snapshot = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const ROLE = { OWNER: 'OWNER', ADMIN: 'ADMIN', MEMBER: 'STAFF' };

async function main() {
  const stores = await prisma.tenant.findMany({ include: { workspace: true, _count: { select: { orders: true, products: true } } } });
  const byId = new Map(stores.map((s) => [s.id, s]));

  for (const before of snapshot.tenants) {
    const store = byId.get(before.id);
    check(`store ${before.slug} still exists`, Boolean(store));
    if (!store) continue;
    check(`store ${before.slug} has a MERCHANT workspace with its slug`,
      store.workspace?.slug === before.slug && store.workspace?.kind === 'MERCHANT');
    check(`store ${before.slug} counts unchanged`,
      store._count.orders === before._count.orders && store._count.products === before._count.products);
  }

  for (const m of snapshot.members) {
    const ws = byId.get(m.tenantId)?.workspaceId;
    const now = await prisma.workspaceMember.findFirst({ where: { workspaceId: ws, userId: m.userId } });
    check(`member ${m.userId} kept as ${ROLE[m.role]}`, now?.role === ROLE[m.role]);
  }
  check('TenantMember emptied', (await prisma.tenantMember.count()) === 0);

  for (const a of snapshot.accounts) {
    const now = await prisma.courierAccount.findUnique({ where: { id: a.id } });
    check(`carrier ${a.name} moved to its store's workspace`, now?.workspaceId === byId.get(a.tenantId)?.workspaceId);
  }

  const [index] = await prisma.$queryRaw`SELECT 1 AS ok FROM pg_indexes WHERE indexname = 'CourierAccount_workspaceId_automatic_key'`;
  check('one automatic carrier per workspace index exists', Boolean(index));
}

main()
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    finish();
    await prisma.$disconnect();
  });
