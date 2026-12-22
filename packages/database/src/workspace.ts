import { StaffRole, StoreType, WorkspaceKind, type Prisma, type PrismaClient, type Tenant, type Workspace } from '../generated/prisma';
import { trialEnd } from './billing';

type Db = PrismaClient | Prisma.TransactionClient;

/**
 * True when a store or a workspace already uses the slug. The two share one
 * namespace: a solo merchant's workspace carries its store's slug, and the
 * webhook path is built from it.
 */
export async function slugTaken(db: Db, slug: string): Promise<boolean> {
  const [store, workspace] = await Promise.all([
    db.tenant.findUnique({ where: { slug }, select: { id: true } }),
    db.workspace.findUnique({ where: { slug }, select: { id: true } }),
  ]);
  return Boolean(store || workspace);
}

/**
 * A solo merchant's account: a MERCHANT workspace and its one store, same name
 * and slug, with the user as OWNER. The only way onboarding, the API and the
 * scripts create one, so the three can never disagree on its shape.
 *
 * Throws Prisma P2002 when the slug is taken (checked by the unique indexes).
 */
export async function createMerchantWorkspace(
  db: Db,
  input: { userId: string; name: string; slug: string; storeType?: StoreType },
): Promise<{ workspace: Workspace; store: Tenant }> {
  const create = async (tx: Prisma.TransactionClient) => {
    const workspace = await tx.workspace.create({
      data: {
        name: input.name,
        slug: input.slug,
        kind: WorkspaceKind.MERCHANT,
        paidUntil: await trialEnd(tx),
        staff: { create: { userId: input.userId, role: StaffRole.OWNER } },
      },
    });
    const store = await tx.tenant.create({
      data: {
        name: input.name,
        slug: input.slug,
        storeType: input.storeType ?? StoreType.MANUAL,
        workspaceId: workspace.id,
      },
    });
    return { workspace, store };
  };
  // A client opens its own transaction; a transaction client is already in one.
  return '$transaction' in db ? db.$transaction(create) : create(db);
}

/**
 * A fulfillment office: a FULFILLMENT workspace with the user as OWNER and no
 * store yet — the office adds its clients' stores afterwards.
 *
 * Throws Prisma P2002 when the slug is taken.
 */
export async function createFulfillmentWorkspace(
  db: Db,
  input: { userId: string; name: string; slug: string },
): Promise<Workspace> {
  return db.workspace.create({
    data: {
      name: input.name,
      slug: input.slug,
      kind: WorkspaceKind.FULFILLMENT,
      paidUntil: await trialEnd(db),
      staff: { create: { userId: input.userId, role: StaffRole.OWNER } },
    },
  });
}
