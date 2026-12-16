# Workspaces (phase 3: client users) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An office invites a merchant to its store with a one-time link; the merchant signs in and sees
only that store: its dashboard, its orders (create, cancel before a label) and its products (create and
edit, never stock counts). Nothing of another store, no carriers, labels or cash.

**Architecture:** A client user is a `TenantMember` row (store-level), never a `WorkspaceMember`.
`JwtGuard` resolves `role: 'CLIENT'` with `storeIds` = the user's stores in that workspace, and is
**default-deny for clients**: a route answers a client only if it carries `@ClientAllowed()`. A few
services add a client rule inside an allowed route (cancel status, stock counts). Client invites reuse
the `Invite` table with a `tenantId`. The web session gains `activeRole`; the sidebar, orders and
inventory hide what a client cannot do.

**Tech Stack:** Prisma 7 + PostgreSQL, NestJS, Next.js 16 App Router + NextAuth v5 beta, next-intl, shadcn/ui.

**Spec:** `docs/superpowers/specs/2026-12-15-fulfillment-offices-design.md` (sections 2 anti-goals, 3 decision 6, 5, 6.1, 7.1, 7.2, 7.3, 8 "Client user's view", 10 phase 3, 12)
**Builds on:** `docs/superpowers/plans/2026-12-15-workspaces-phase-2.md` (done).

## Global Constraints

- Anti-goal: a client never sees or changes anything of another store: orders, customers, stock or money. Every route a client can call filters by `scope.storeIds`, which for a client holds only their own stores.
- Anti-goal / decision 6: a client never changes stock counts. Creating a product or variant with a non-zero `stockPhysical`, and `PATCH /variants/:id/stock`, are refused for clients.
- Client users exist only in `FULFILLMENT` workspaces. Client invites in a `MERCHANT` workspace → 400 `CLIENTS_OFFICE_ONLY`.
- A route not marked `@ClientAllowed()` returns 403 `INSUFFICIENT_PERMISSIONS` to a client. New routes are therefore closed to clients unless someone opens them on purpose.
- A client never gets "All stores": `writeStoreId` is always one of their stores.
- Removing a client (`TenantMember` delete) ends access on the next request (guard reads the database every time, as for staff).
- A client of an archived store keeps read-only access (spec 7.3): reads work, every write → 403 `STORE_ARCHIVED`.
- Invite links: same rules as staff invites (7 days, single use, SHA-256 hash only, shown once). OWNER/ADMIN create and revoke client invites and remove client users.
- Fees, payouts and the client "Cash" view are phase 4: a client sees no Remittance/Cash at all in this phase.
- Solo merchants and office staff notice nothing. Existing suites (`test:e2e`, `test:manual`, `test:workspace`, `test:office`, `test:colissimo`) stay green.
- All new copy in en/fr/ar. Design: `apps/web/DESIGN.md`. Stock changes stay in `$transaction`. Commit only when the user asks.

**Rulings (decided here, cheap to change):**
- `TenantMember.role` and the old `Role` enum are dropped: membership itself means client (spec 6.1 "single value CLIENT"). Backfill left the table empty; the migration asserts it.
- A client invite is an `Invite` with `tenantId` set; its `role` column is ignored for it (stays the default).
- Client accepting while already staff of that workspace: the invite is used up and nothing is added (staff already see the store).
- Clients get no Settings page this phase: language is in the top bar and no password-change screen exists for anyone.
- A client may cancel only `PENDING_FULFILLMENT` orders (before a label); staff keep today's rule.

## Review Focus

1. Client of store A sends `activeStoreId` = store B (same office) or `null` (All stores) → 401 / scoped to A only, never B. Test: Task 1.
2. Client calls a staff route that a test forgot (e.g. `POST /orders/:id/awb`, `GET /shipments/awaiting-remittance`, `GET /couriers`) → 403. Test: Task 1 walks every controller's routes, not a sample.
3. Client creates a product via `POST /products/bulk-create` with `stockPhysical: 5` (the second path to stock) → 403, no rows written. Test: Task 2.
4. Removed client reloads with a still-valid token → 401. Test: Task 1.
5. Client invite link opened by a user who is a client of another office's store → joins this store too; the switcher lists both. Test: Task 3 (API) and Task 5 (browser).

---

### Task 1: Client scope and default-deny guard

**Files:**
- Modify: `packages/database/prisma/schema.prisma` (`TenantMember` drops `role`; enum `Role` removed; `Invite` gains `tenantId String?` + relation + `@@index([tenantId])`)
- Create: `packages/database/prisma/migrations/20261218100000_client_users/migration.sql`
- Modify: `apps/api/src/common/scope.ts`, `apps/api/src/common/guards/jwt.guard.ts`, `apps/api/src/common/guards/staff-roles.guard.ts`
- Create: `apps/api/src/common/decorators/client-allowed.decorator.ts`
- Modify: controllers to add `@ClientAllowed()` on exactly the routes in the table below
- Modify: `scripts/e2e-lib.mjs`; Create: `scripts/client-e2e.mjs`; root `package.json` `"test:client"`

**Interfaces:**
- Produces: `RequestScope.role: StaffRole | 'CLIENT'`; `@ClientAllowed()` (metadata key `clientAllowed`); `isClient(scope): boolean` in `scope.ts`.
- Guard: when the user is not staff of `activeWorkspaceId`, load `tenantMember` rows of the user whose tenant is in that workspace. None → 401. `activeStoreId` must be one of them, else 401; null → the first by `joinedAt`. Result: `role 'CLIENT'`, `storeIds = [store]`, `writeStoreId = store`. Then if the handler/class lacks `clientAllowed` → 403 `INSUFFICIENT_PERMISSIONS`.
- e2e-lib: `createClientUser(email, storeId): userId` (creates a `User` and a `TenantMember`).

Routes open to clients (everything else stays closed):

| Controller | Routes |
|---|---|
| orders | `POST /orders/manual`, `POST /orders`, `GET /orders`, `GET /orders/:id`, `GET /orders/:id/tracking`, `PATCH /orders/:id/cancel` |
| products | `POST /products`, `POST /products/bulk-create`, `GET /products`, `GET /products/:id`, `PATCH /products/:id` |
| variants | `POST /products/:productId/variants`, `GET /products/:productId/variants`, `GET /variants/:id`, `PATCH /variants/:id` |
| stats | `GET /stats/summary`, `GET /stats/timeseries`, `GET /stats/snapshots` |
| shipments | `GET /shipments/:id` |

- [ ] **Step 1: Failing tests in `client-e2e.mjs`** — office with stores A and B, an order and a product in each, client user CA of A:
  - CA scoped `{ workspaceId, storeId: A }` lists only A's orders and products; `GET /orders/<B order id>` → 404;
  - CA with `storeId: B` → 401; CA with `storeId: null` → lists only A's orders;
  - every route of every controller **not** in the table above → 403 for CA (enumerate them all, including `/couriers*`, `/shipments/awaiting-remittance`, `/shipments/remit`, `/stats/snapshot/run`, `/tenants*`, `/workspace*`, `/stores*`, `/team*`, `DELETE /orders/:id`, `DELETE /products/:id`, `DELETE /variants/:id`, `PATCH /variants/:id/stock`, `/orders/awb|sync-status|pickup|labels/print|ship|status`);
  - after deleting CA's `TenantMember`, the same token → 401;
  - a user who is neither staff nor client of the workspace → 401 (unchanged).
- [ ] **Step 2: Run `npm run test:client`** — expect failures on the 403 and scope checks.
- [ ] **Step 3: Migration**: assert `"TenantMember"` is empty (`DO $$ … RAISE EXCEPTION` otherwise), drop column `role`, drop type `"Role"`, add `"Invite"."tenantId"` + FK (`ON DELETE CASCADE`) + index. Apply with `prisma migrate deploy`, then `prisma generate` and build the database package.
- [ ] **Step 4: Implement** the scope type, guard branch, decorator and the table's decorators. `StaffRolesGuard` needs no logic change (`'CLIENT'` is never in its role list) — only its types.
- [ ] **Step 5: Run `npm run test:client`** and the five existing suites — all pass.

### Task 2: Client rules inside allowed routes

**Files:**
- Modify: `apps/api/src/orders/orders.service.ts` (`cancel`), `apps/api/src/products/products.service.ts` (`bulkCreate`), `apps/api/src/variants/variants.service.ts` (`create`)
- Test: `scripts/client-e2e.mjs`

**Interfaces:**
- Consumes: `isClient(scope)` from Task 1. Services that do not yet receive the scope get it from the controller (`@Scope()`), not a new parameter list.
- Errors: cancel of an order not `PENDING_FULFILLMENT` by a client → 400 `ORDER_NOT_CANCELLABLE` (existing code); non-zero `stockPhysical` by a client → 403 `CLIENT_CANNOT_SET_STOCK`; any non-GET by a client whose store is archived → 403 `STORE_ARCHIVED` (checked once in `JwtGuard`, which already loads the store).

- [ ] **Step 1: Failing tests:** CA cancels a `PENDING_FULFILLMENT` order of A → 200; CA cancels a `READY_FOR_SHIPMENT` order of A → 400 `ORDER_NOT_CANCELLABLE` (staff cancelling the same one still → 200); CA `bulk-create` with `stockPhysical: 5` → 403 and product count unchanged; with `0` → 201; CA variant create with `stockPhysical: 3` → 403; with it omitted → 201 and `stockPhysical` 0; stock invariant unchanged throughout; after archiving A, CA's `GET /orders` → 200 and `POST /orders/manual` → 403 `STORE_ARCHIVED`.
- [ ] **Step 2: Run** — expect those failures.
- [ ] **Step 3: Implement** the three checks before any write (the bulk-create check covers every row before the transaction starts).
- [ ] **Step 4: Run `npm run test:client`** and `test:office` — pass.

### Task 3: Client invites and client users API

**Files:**
- Modify: `packages/database/src/invite.ts` (`findInvite` includes `tenant { id, name }`; `acceptInvite` branches on `tenantId`)
- Create: `apps/api/src/workspace/clients.service.ts`; Modify: `apps/api/src/workspace/workspace.controller.ts` (new routes on `StoresController`), `workspace.module.ts`, `team.service.ts` (`list` filters `tenantId: null` so client invites do not appear under Team)
- Test: `scripts/client-e2e.mjs`

**Interfaces:**
- Routes (all `@StaffRoles(OWNER, ADMIN)`, store must be in the workspace, workspace must be `FULFILLMENT`):
  - `GET /stores/:id/clients` → `{ members: { id, userId, name, email, joinedAt }[], invites: { id, expiresAt, createdAt }[] }` (open invites only)
  - `POST /stores/:id/invites` → `{ id, token, expiresAt }`
  - `DELETE /stores/:id/invites/:inviteId` → 204
  - `DELETE /stores/:id/clients/:memberId` → 204
- `acceptInvite(db, token, userId)` returns `{ workspaceId: string; storeId: string | null }`; for a client invite it upserts `TenantMember { tenantId, userId }` in the same transaction that claims the invite, unless the user is staff of the workspace.
- `findInvite` result exposes `invite.tenant: { id, name } | null` for the invite page.

- [ ] **Step 1: Failing tests:** staff ADMIN creates a client invite for A; a new user accepts it → `TenantMember` exists, that user's `{ storeId: A }` token lists A's orders; the link a second time → `INVITE_USED`; STAFF role → 403 on all four routes; `MERCHANT` workspace → 400 `CLIENTS_OFFICE_ONLY`; store of another office → 404; `GET /team` does not list the client invite; removing the client via `DELETE /stores/A/clients/:id` → their token 401; a user already client of another office's store accepts → member of both.
- [ ] **Step 2: Run** — expect failures.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run `npm run test:client`, `test:office`, `test:workspace`** — pass.

### Task 4: Web session for clients

**Files:**
- Modify: `apps/web/lib/scopes.ts`, `apps/web/auth.ts`, `apps/web/types/next-auth.d.ts`, `apps/web/app/[locale]/invite/[token]/page.tsx` and `actions.ts`, `apps/web/app/[locale]/(dashboard)/layout.tsx`, `_components/sidebar-nav.tsx`, `_components/scope-switcher.tsx`
- Modify: `apps/web/messages/{en,fr,ar}.json` (`invite.*`, `nav.*`)

**Interfaces:**
- `ReachableWorkspace` gains `client: boolean` (true when reached through `TenantMember`; `stores` then holds only the user's stores). Staff workspaces come first (spec 7.2).
- `SessionScope` and the session gain `activeRole: StaffRole | 'CLIENT'`. A client's `stores` include archived ones (read-only access, spec 7.3); staff lists keep hiding them. `resolveScope` never returns `storeId: null` for a client workspace.
- Sidebar for a client: Dashboard, Orders, Inventory. No Remittance, no Settings. The switcher shows only when there is more than one entry to choose; a client entry has no "All stores".
- `/remittance` and `/settings/*` redirect a client to `/dashboard` (layout-level check on `activeRole`).
- Invite page: a client invite reads "Join {store} at {office}" with "You'll see this store's orders and products."

- [ ] **Step 1:** `npx tsc --noEmit -p .` and eslint on the touched folders — clean.
- [ ] **Step 2:** Browser (debug Chrome, en 1280 and ar 390): accept a client invite through sign-up; sidebar shows three items; `/remittance` and `/settings` land on the dashboard; staff of the office sees nothing changed.

### Task 5: Client views and the office's Clients panel

**Files:**
- Modify: `apps/web/app/[locale]/(dashboard)/orders/` (row actions, bulk bar, fulfilment action, status filter actions), `inventory/inventory-client.tsx` (stock adjust, stock inputs in create forms, delete), `dashboard/page.tsx` (no snapshot-run control for clients, if one is shown)
- Modify: `apps/web/app/[locale]/(dashboard)/settings/_components/stores-section.tsx` (per store "Clients" panel), `settings/actions.ts` (`getStoreClients`, `createClientInvite`, `revokeClientInvite`, `removeClient`)
- Modify: `apps/web/messages/{en,fr,ar}.json`

**Interfaces:**
- Consumes: `session.user.activeRole` (Task 4), the four routes from Task 3.
- Orders for a client: create and view as today; the only row action is Cancel, shown while `PENDING_FULFILLMENT`; no checkboxes, bulk bar, label, ship, status or delete controls.
- Inventory for a client: create/edit products and variants without any stock field; counts shown read-only; no adjust, no delete.
- Stores page (office managers): each store row opens a Clients panel listing client users (name, email, joined, Remove) and open links (expires, Revoke), with "Create invite link" showing the link once with Copy, the same pattern as the Team invite.

- [ ] **Step 1:** tsc and eslint — clean.
- [ ] **Step 2:** Browser walk-through as staff then as the client (en 1280, ar 390): invite, accept, client creates an order and a product (no stock field), cancels the pending order, cannot see a label/ship control anywhere; staff removes the client → the client's next page load goes to onboarding.
- [ ] **Step 3:** `impeccable detect` on the client orders, client inventory and Stores pages — no findings, or each one fixed or explained.

### Task 6: Verification

- [ ] Run every suite: `test:stub`, `test:e2e` (API against the Aramex stub), `test:manual`, `test:workspace`, `test:office`, `test:colissimo`, `test:client` — all green.
- [ ] Delete the browser-test offices and users.
- [ ] Update `apps/web/DESIGN.md` (client sidebar, Clients panel) and the spec's phase list (phase 3 done).
