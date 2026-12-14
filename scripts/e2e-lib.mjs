/**
 * Shared by the end-to-end scripts: assertions, the authenticated API client,
 * and the stock checks. Importing it runs nothing.
 */
import { createHmac } from 'node:crypto';
import pkg from '@mnadhem/database';

const { prisma } = pkg;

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
 * Mints the same HS256 token apps/web/lib/api.ts signs — the guard only reads
 * the `userId` and `activeTenantId` claims and never looks the user up, so no
 * User row is needed.
 */
function token(tenantId) {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const now = Math.floor(Date.now() / 1000);
  const payload = b64url(
    JSON.stringify({ userId: 'e2e-runner', activeTenantId: tenantId, iat: now, exp: now + 3600 }),
  );
  const signature = createHmac('sha256', AUTH_SECRET).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${signature}`;
}

export async function api(method, path, body, tenantId) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token(tenantId)}`,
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

/** Deletes everything a fixture store owns, but not the store itself. */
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
    await prisma.courierAccount.deleteMany({ where: { tenantId: existing.id } });
  }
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
