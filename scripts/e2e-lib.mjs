/**
 * Shared by the end-to-end scripts: assertions, the authenticated API client,
 * and the stock checks. Importing it runs nothing.
 */
import { createHmac } from 'node:crypto';
import pkg from '@mnadhem/database';

const { prisma, createMerchantWorkspace, createFulfillmentWorkspace } = pkg;

/** The user every fixture token signs in as; staff (OWNER) of every fixture store. */
export const E2E_USER = 'e2e-runner';

export const API = `http://localhost:${process.env.PORT ?? 3000}/api/v1`;
export const AUTH_SECRET = process.env.AUTH_SECRET;

// ── Assertions ──────────────────────────────────────────────────────────────

let passed = 0;
const failures = [];

export function check(name, condition, detail = '') {
  if (condition) {
    passed += 1;
    console.log(`  ok    ${name}`);
  } else {
    failures.push(name);
    console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

export const eq = (name, actual, expected) =>
  check(name, Object.is(actual, expected), `expected ${expected}, got ${actual}`);

/**
 * `[].every(...)` is true, so a step that produced nothing would silently
 * "pass" every per-row assertion about it — which is exactly what happened the
 * first time this driver ran against a deliberately broken provider. An empty
 * collection is a failure here, never a pass.
 */
export const all = (name, rows, predicate) =>
  check(
    name,
    Array.isArray(rows) && rows.length > 0 && rows.every(predicate),
    rows?.length ? '' : 'no rows to check',
  );

export function section(title) {
  console.log(`\n${title}`);
}

/** Prints the totals and fails the process if anything failed. */
export function finish() {
  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length > 0) {
    console.log(failures.map((f) => `  - ${f}`).join('\n'));
    process.exitCode = 1;
  }
}

// ── HTTP ────────────────────────────────────────────────────────────────────

const b64url = (input) =>
  Buffer.from(input).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/**
 * Mints the same HS256 token apps/web/lib/api.ts signs. The guard checks that
 * the user is staff of the store's workspace, so the user must exist and be a
 * member: createFixtureStore makes E2E_USER one.
 */
function token(scope, userId) {
  // A string is a store id, signed the way sessions were before workspaces;
  // an object signs the current claims.
  const claims =
    typeof scope === 'string'
      ? { activeTenantId: scope }
      : { activeWorkspaceId: scope.workspaceId, activeStoreId: scope.storeId ?? null };
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const now = Math.floor(Date.now() / 1000);
  const payload = b64url(
    JSON.stringify({ userId, ...claims, iat: now, exp: now + 3600 }),
  );
  const signature = createHmac('sha256', AUTH_SECRET).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${signature}`;
}

/** `scope`: a store id, or `{ workspaceId, storeId }` (storeId null = all stores). */
export async function api(method, path, body, scope, userId = E2E_USER, headers = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token(scope, userId)}`,
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* non-JSON error page */
  }
  return { status: res.status, body: json, text };
}

// ── Fixtures ────────────────────────────────────────────────────────────────

/** Deletes a fixture store, everything it owns, and its workspace. */
export async function wipeTenant(slug) {
  const existing = await prisma.tenant.findUnique({ where: { slug } });
  if (existing) {
    // Explicit order rather than relying on cascade: WebhookEvent.tenant has no
    // onDelete rule, so it would block the tenant delete.
    await prisma.webhookEvent.deleteMany({ where: { tenantId: existing.id } });
    await prisma.shipment.deleteMany({ where: { order: { tenantId: existing.id } } });
    await prisma.orderItem.deleteMany({ where: { order: { tenantId: existing.id } } });
    await prisma.order.deleteMany({ where: { tenantId: existing.id } });
    await prisma.variant.deleteMany({ where: { product: { tenantId: existing.id } } });
    await prisma.product.deleteMany({ where: { tenantId: existing.id } });
    await prisma.tenant.delete({ where: { id: existing.id } });
  }
  // The workspace may outlive its store when an earlier run stopped half-way.
  // Deleting it takes its staff and carrier accounts with it.
  await prisma.adminAction.deleteMany({ where: { workspace: { slug, stores: { none: {} } } } });
  await prisma.subscriptionPayment.deleteMany({ where: { workspace: { slug, stores: { none: {} } } } });
  await prisma.workspace.deleteMany({ where: { slug, stores: { none: {} } } });
}

/**
 * A fresh office with E2E_USER as owner and one store per slug. Wipes any
 * earlier run's stores and office first.
 */
export async function createFixtureOffice(slug, storeSlugs) {
  for (const s of storeSlugs) await wipeTenant(s);
  const old = await prisma.workspace.findUnique({ where: { slug }, include: { stores: true } });
  if (old) {
    for (const s of old.stores) await wipeTenant(s.slug);
    await prisma.adminAction.deleteMany({ where: { workspaceId: old.id } });
    await prisma.subscriptionPayment.deleteMany({ where: { workspaceId: old.id } });
    await prisma.workspace.delete({ where: { id: old.id } });
  }
  await ensureUser(E2E_USER);
  const workspace = await createFulfillmentWorkspace(prisma, { userId: E2E_USER, name: slug, slug });
  const stores = [];
  for (const s of storeSlugs)
    stores.push(await prisma.tenant.create({ data: { name: s, slug: s, workspaceId: workspace.id } }));
  return { workspace, stores };
}

/** Deletes an office made by createFixtureOffice, with all its stores. */
export async function wipeOffice(slug) {
  const ws = await prisma.workspace.findUnique({ where: { slug }, include: { stores: true } });
  if (!ws) return;
  for (const s of ws.stores) await wipeTenant(s.slug);
  await prisma.adminAction.deleteMany({ where: { workspaceId: ws.id } });
  await prisma.subscriptionPayment.deleteMany({ where: { workspaceId: ws.id } });
  await prisma.workspace.deleteMany({ where: { id: ws.id } });
}

/** A user to act as; created once, reused by every run. */
export async function ensureUser(id) {
  return prisma.user.upsert({
    where: { id },
    update: {},
    create: { id, email: `${id}@mnadhem.local`, name: id },
  });
}

/**
 * A fresh solo-merchant store for a test: wiped, then created the way
 * onboarding creates one, with E2E_USER as its owner. Returns the store.
 */
export async function createFixtureStore(slug) {
  await wipeTenant(slug);
  await ensureUser(E2E_USER);
  const { store } = await createMerchantWorkspace(prisma, { userId: E2E_USER, name: slug, slug });
  return store;
}

export const stockOf = async (variantId) => {
  const v = await prisma.variant.findUnique({ where: { id: variantId } });
  return { physical: v.stockPhysical, reserved: v.stockReserved, available: v.stockAvailable };
};

/**
 * Asserts the whole triple at once, plus the standing invariant
 * `available = physical - reserved`. Checking the invariant every time is what
 * turns a wrong delta into an immediate failure rather than a later mystery.
 */
export async function expectStock(label, variantId, physical, reserved, available) {
  const s = await stockOf(variantId);
  check(
    `stock ${label}`,
    s.physical === physical && s.reserved === reserved && s.available === available,
    `expected ${physical}/${reserved}/${available}, got ${s.physical}/${s.reserved}/${s.available}`,
  );
  check(
    `invariant available = physical - reserved (${label})`,
    s.available === s.physical - s.reserved,
    `${s.available} != ${s.physical} - ${s.reserved}`,
  );
}
