# Workspaces (phase 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Put a `Workspace` above every store, move staff membership and carrier accounts to it, and
check membership on every API request — with no visible change for an existing solo merchant.

**Architecture:** New `Workspace` / `WorkspaceMember` models; `Tenant` (the store) gains `workspaceId`;
`CourierAccount.tenantId` becomes `workspaceId`. One backfill migration gives each existing store its
own `MERCHANT` workspace with the same name and slug, so logins, data and webhook URLs keep working.
The API guard derives the workspace from the store in the token and rejects users who are not staff
of it. The token's claims do not change in this phase (deviation from spec 7.1, see Global Constraints).

**Tech Stack:** Prisma 7 + PostgreSQL, NestJS, Next.js App Router + NextAuth, e2e scripts in `scripts/`.

**Spec:** `docs/superpowers/specs/2026-12-15-fulfillment-offices-design.md` (sections 4, 5, 6.1–6.3, 7.1, 10 phase 1)

## Global Constraints

- Solo merchants notice nothing: same login, same store, same data, same webhook URL.
- `Tenant` is not renamed. User-facing text keeps saying "store".
- Token claims stay `{ userId, activeTenantId }`. `activeWorkspaceId` / `activeStoreId: null` ("All
  stores") arrive in phase 2 with the switcher; in phase 1 every workspace has one store, so the
  workspace is always `tenant.workspaceId`.
- Staff roles: `OWNER`, `ADMIN`, `STAFF`. Backfill maps `OWNER→OWNER`, `ADMIN→ADMIN`, `MEMBER→STAFF`.
- Existing `TenantMember` rows are moved, then deleted. The `TenantMember` table and `Role` enum stay
  for now (phase 3 repurposes them for client users).
- Webhook path: `/api/v1/webhooks/:workspaceSlug/aramex`. Backfilled workspace slug = store slug.
- In a `MERCHANT` workspace, changing the store's slug changes the workspace's slug too (Settings has
  one slug field).
- CLAUDE.md: stock changes stay inside `$transaction`; webhooks validate payloads.
- Commit only when the user asks (repo rule); steps below say "checkpoint" instead of commit.

## Review Focus

1. A session issued before this deploy (token with only `activeTenantId`) keeps working → guard resolves the workspace from the store. Test: Task 3, "existing fixture token still accepted".
2. A user removed from a workspace keeps an old token → next request is 401. Test: Task 3, "non-member rejected".
3. A carrier account id from another workspace sent to `/orders/ship` or `/orders/awb` → refused. Test: Task 4.
4. Aramex webhook sent to another workspace's slug with that workspace's valid secret, for our tracking number → matches nothing, moves no stock. Test: Task 5.
5. Store slug changed in Settings → webhook path shown and accepted follows it; old path stops matching. Test: Task 5.

---

### Task 1: Schema and backfill migration

**Files:**
- Modify: `packages/database/prisma/schema.prisma`
- Create: `packages/database/prisma/migrations/20261215200000_workspace_enums/migration.sql`
- Create: `packages/database/prisma/migrations/20261215200100_workspaces/migration.sql`
- Create: `scripts/check-workspace-backfill.mjs`

**Interfaces:**
- Produces: Prisma models `Workspace { id, name, slug @unique, kind WorkspaceKind @default(MERCHANT), createdAt, updatedAt, stores Tenant[], staff WorkspaceMember[], courierAccounts CourierAccount[] }`,
  `WorkspaceMember { id, role StaffRole @default(STAFF), joinedAt, workspaceId, userId, @@unique([workspaceId, userId]) }`,
  enums `WorkspaceKind { MERCHANT FULFILLMENT }`, `StaffRole { OWNER ADMIN STAFF }`;
  `Tenant.workspaceId String` (required, indexed, FK onDelete Restrict);
  `CourierAccount.workspaceId String` replacing `tenantId`, `@@unique([workspaceId, courier, name])`;
  `User.workspaceMemberships WorkspaceMember[]`.

- [ ] **Step 1: Snapshot the dev data the migration rewrites**

Run a node script (scratchpad, not committed) that writes to the scratchpad as JSON: all `TenantMember`
rows, all `CourierAccount` rows with `tenantId`, and per-tenant counts of orders, shipments, products.
Expected: file written; counts printed.

- [ ] **Step 2: Write `scripts/check-workspace-backfill.mjs`** — reads the snapshot path from argv and asserts:
  every tenant has a workspace with the same slug and kind `MERCHANT`; every snapshot `TenantMember`
  exists as a `WorkspaceMember` of that tenant's workspace with the mapped role; `TenantMember` is
  empty; every snapshot `CourierAccount` has `workspaceId` = its old tenant's workspace; per-tenant
  counts unchanged; the partial unique index `CourierAccount_workspaceId_automatic_key` exists.
  Prints `ok`/`FAIL` lines and exits 1 on any failure.

- [ ] **Step 3: Run it before migrating** — Expected: FAIL (`Workspace` table missing).

- [ ] **Step 4: Update `schema.prisma`** with the models above. Enum migration alone first (Postgres
  rule already noted in `20261214220000_courier_enum_values`):

```sql
CREATE TYPE "WorkspaceKind" AS ENUM ('MERCHANT', 'FULFILLMENT');
CREATE TYPE "StaffRole" AS ENUM ('OWNER', 'ADMIN', 'STAFF');
```

  Second migration, in this order: create `Workspace`, `WorkspaceMember`; insert one workspace per
  tenant with `id = 'ws' || tenant.id`, same name and slug; add `Tenant.workspaceId`, fill, set NOT NULL,
  FK, index; insert `WorkspaceMember` from `TenantMember` (`id = 'wm' || tm.id`, role mapped with
  `CASE`), delete all `TenantMember`; add `CourierAccount.workspaceId`, fill from its tenant, NOT NULL,
  FK; drop `CourierAccount_tenantId_courier_name_key` and `CourierAccount_tenantId_automatic_key`; drop
  `CourierAccount.tenantId`; create `CourierAccount_workspaceId_courier_name_key` and
  `CourierAccount_workspaceId_automatic_key ... WHERE "courier" <> 'MANUAL'`.

- [ ] **Step 5: Apply and verify the schema matches**

Run: `cd packages/database && npx prisma migrate deploy && npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script && npm run build`
Expected: migrations applied; diff prints only `-- This is an empty migration.`

- [ ] **Step 6: Run the backfill check** — `node --env-file=apps/api/.env scripts/check-workspace-backfill.mjs <snapshot>` → all `ok`.

- [ ] **Step 7: Checkpoint.**

### Task 2: One way to create a solo workspace

**Files:**
- Create: `packages/database/src/workspace.ts` (exported from the package index)
- Modify: `apps/web/app/[locale]/onboarding/actions.ts`, `apps/api/src/tenants/tenants.service.ts` (`create`), `scripts/seed-demo.mjs`

**Interfaces:**
- Produces: `createMerchantWorkspace(db: Prisma.TransactionClient | PrismaClient, input: { userId: string; name: string; slug: string; storeType?: StoreType }): Promise<{ workspace: Workspace; store: Tenant }>` — creates workspace (same name/slug, kind MERCHANT), store, and the user as `OWNER`, in one transaction when given a client. Throws Prisma `P2002` on a taken slug (either table).
- Produces: `slugTaken(db, slug): Promise<boolean>` — true if a store **or** workspace uses it.

- [ ] **Step 1:** Onboarding (`createStore`) and `TenantsService.create` call `slugTaken` then `createMerchantWorkspace`; `TenantsService.create` keeps returning the store and maps P2002 to `SLUG_TAKEN`.
- [ ] **Step 2:** `seed-demo.mjs`: create through `createMerchantWorkspace`; its cleanup deletes the old workspace after the store.
- [ ] **Step 3:** `npx tsc --noEmit` in `apps/web` → no errors (the API compiles again only after Task 4, which removes the last `courierAccount.tenantId` use). Run `npm run seed:demo` → prints its order count.
- [ ] **Step 4: Checkpoint.**

### Task 3: Membership check on every request

**Files:**
- Modify: `apps/api/src/common/guards/jwt.guard.ts`, `apps/api/src/common/decorators/user.decorator.ts`, `apps/api/src/tenants/tenants.service.ts`, `apps/web/auth.ts`
- Modify: `scripts/e2e-lib.mjs`
- Create: `scripts/workspace-e2e.mjs`; add `"test:workspace"` to root `package.json`

**Interfaces:**
- Produces: `AuthenticatedRequest.user: { userId: string; tenantId: string; workspaceId: string; role: StaffRole }`; decorator `@WorkspaceId()`; `@TenantId()` and `@CurrentUser()` unchanged.
- Produces (e2e-lib): `createFixtureStore(slug: string): Promise<{ tenant, workspace, user }>` — wipes then creates via `createMerchantWorkspace` with a fixture user `e2e-<slug>@mnadhem.local`; `api(method, path, body, tenantId, userId?)` signs the token for `userId` (default: the fixture user of that tenant, looked up). `wipeTenant(slug)` also deletes the workspace's courier accounts, the workspace and its members.

- [ ] **Step 1: Write failing tests in `scripts/workspace-e2e.mjs`:**

```js
section('Requests are checked against the workspace');
eq('existing fixture token still accepted', (await api('GET', '/couriers', undefined, a.tenant.id)).status, 200);
eq('non-member rejected', (await api('GET', '/couriers', undefined, a.tenant.id, b.user.id)).status, 401);
await prisma.workspaceMember.deleteMany({ where: { userId: a.user.id } });
eq('removed member rejected on the next request', (await api('GET', '/orders', undefined, a.tenant.id)).status, 401);
```

- [ ] **Step 2:** Run `npm run test:workspace` with the API on stubs (see Task 6 run line) → FAIL (`createFixtureStore` missing / non-member gets 200).
- [ ] **Step 3: Guard** — after verifying the JWT, one query: `tenant.findUnique({ where: { id: activeTenantId }, select: { workspaceId: true, workspace: { select: { staff: { where: { userId }, select: { role: true } } } } } })`. No tenant or no membership → `UnauthorizedException`. Set `req.user` as above.
- [ ] **Step 4: TenantsService** — `findAllForUser`, `findOne`, `assertMember` use `WorkspaceMember` via the store's workspace; `update` with `slug` on a `MERCHANT` workspace updates the workspace slug in the same `$transaction` and checks `slugTaken` against both tables (`SLUG_TAKEN`).
- [ ] **Step 5: Web `auth.ts`** — both lookups become `workspaceMember.findFirst({ where: { userId }, orderBy: { joinedAt: 'asc' }, include: { workspace: { include: { stores: { orderBy: { createdAt: 'asc' }, take: 1 } } } } })`; `activeTenantId/Name` = that first store.
- [ ] **Step 6:** Update `e2e-lib.mjs` (Interfaces above); switch `aramex-e2e`, `manual-carriers-e2e`, `colissimo-e2e` to `createFixtureStore`.
- [ ] **Step 7:** Rebuild API, rerun → Task 3 assertions pass.
- [ ] **Step 8: Checkpoint.**

### Task 4: Carrier accounts belong to the workspace

**Files:**
- Modify: `apps/api/src/couriers/courier-registry.service.ts`, `couriers.service.ts`, `couriers.controller.ts`
- Modify: `apps/api/src/orders/order-fulfillment.service.ts`, `orders.controller.ts`, `manual-fulfillment.service.ts`
- Modify: `scripts/manual-carriers-e2e.mjs`, `scripts/colissimo-e2e.mjs`, `scripts/aramex-e2e.mjs` (queries by `workspaceId`)
- Test: `scripts/workspace-e2e.mjs`

**Interfaces:**
- Consumes: `@WorkspaceId()` (Task 3).
- Produces: `CourierRegistryService.resolveForWorkspace(workspaceId, courierAccountId?)` (renamed from `resolveForTenant`), `resolveAccount(id, workspaceId)`, `resolveForTest(workspaceId, courier)`; `OrderFulfillmentService.generateAwbs(orderIds, tenantId, workspaceId, courierAccountId?)`, `requestPickups(orderIds, tenantId, workspaceId)`; `ManualFulfillmentService.ship(dto, tenantId, workspaceId, userId)`. `CouriersService` methods take `workspaceId` (+ `tenantId` only where the store's slug is needed — no longer, see Task 5).

- [ ] **Step 1: Failing test:**

```js
section("Another workspace's carrier cannot be used");
const bCarrier = (await api('POST', '/couriers/manual', { name: 'B Express' }, b.tenant.id)).body;
const order = await newOrder(a);   // POST /orders/manual on store A
const res = await api('POST', '/orders/ship', { courierAccountId: bCarrier.id, orders: [{ orderId: order.id }] }, a.tenant.id);
eq('refused', res.body?.code, 'CARRIER_NOT_FOUND');
eq('A lists only its carriers', (await api('GET', '/couriers', undefined, a.tenant.id)).body.some((c) => c.id === bCarrier.id), false);
```

- [ ] **Step 2:** Run → FAIL (compile errors on `tenantId` until Task 1's client is regenerated; after, the guard query passes but services still filter by the dropped column).
- [ ] **Step 3:** Replace every `courierAccount` filter on `tenantId` with `workspaceId`; controllers pass `@WorkspaceId()`; the Colissimo poll is unchanged (already workspace-agnostic).
- [ ] **Step 4:** Rebuild, run `test:workspace`, `test:manual`, `test:colissimo` → pass.
- [ ] **Step 5: Checkpoint.**

### Task 5: Webhooks and webhook path by workspace

**Files:**
- Modify: `apps/api/src/webhooks/webhooks.controller.ts`, `inventory-state-machine.service.ts` (`handle`), `apps/api/src/couriers/couriers.service.ts` (`webhookPath`)
- Test: `scripts/workspace-e2e.mjs`

**Interfaces:**
- Produces: `InventoryStateMachineService.handle(payload, workspaceId: string, courierAccountId: string)` — finds the shipment by `{ trackingNumber, courierAccountId }`; tenant = the shipment's order's `tenantId`. Unmatched webhook: recorded with `tenantId` = the workspace's oldest store.
- Produces: `AramexAccountView.webhookPath = /api/v1/webhooks/${workspace.slug}/aramex`.

- [ ] **Step 1: Failing tests:**

```js
section('Webhooks are matched within the workspace');
// A and B both save an Aramex webhook secret; A has a labelled order WS-1 on its Aramex account.
await hook(b.workspace.slug, 'secret-b', 'WS-1', 'DELIVERED');
eq('other workspace cannot move it', (await orderOf(wsOrder.id)).status, 'READY_FOR_SHIPMENT');
await hook(a.workspace.slug, 'secret-a', 'WS-1', 'IN_TRANSIT');
eq('own workspace moves it', (await orderOf(wsOrder.id)).status, 'PROCESSING');

section('Changing the store slug moves the webhook path');
await api('PATCH', `/tenants/${a.tenant.id}`, { slug: `${a.tenant.slug}-new` }, a.tenant.id);
eq('path follows', (await api('GET', '/couriers/aramex', undefined, a.tenant.id)).body.webhookPath, `/api/v1/webhooks/${a.tenant.slug}-new/aramex`);
eq('old path refused', (await hook(a.tenant.slug, 'secret-a', 'WS-1', 'DELIVERED')).status, 404);
```

- [ ] **Step 2:** Run → FAIL (controller still looks up a tenant by slug).
- [ ] **Step 3:** Controller: `workspace.findUnique({ where: { slug } })` → 404 `TENANT_NOT_FOUND` if missing; account by `{ workspaceId, courier: ARAMEX }`; key check unchanged; `handle(payload, workspace.id, account.id)`.
- [ ] **Step 4:** Rebuild, run all e2e (`test:workspace`, `test:e2e`, `test:manual`, `test:colissimo`) → pass.
- [ ] **Step 5: Checkpoint.**

### Task 6: Whole-phase verification

- [ ] **Step 1:** API on stubs: `PORT=3005 COLISSIMO_BASE_URL=http://127.0.0.1:4020 ARAMEX_BASE_URL=http://127.0.0.1:4010 node --env-file=.env dist/main.js` (in `apps/api`), Aramex stub running. Run all four e2e suites → 0 failed.
- [ ] **Step 2:** `npx tsc --noEmit` in `apps/api` and `apps/web` → clean.
- [ ] **Step 3:** Backfill check from Task 1 still `ok`.
- [ ] **Step 4:** Report to the user: what to restart (API and web), what they will (not) notice.
