# Workspaces (phase 2: offices) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A fulfillment office signs up, adds client stores, invites staff, switches between "All
stores" and one store, and works orders, stock, labels and the dashboard across its stores.

**Architecture:** The API guard resolves a per-request scope `{ userId, workspaceId, kind, role,
storeIds, writeStoreId }` from new token claims `activeWorkspaceId` / `activeStoreId` (null = all
stores). Reads filter `tenantId in storeIds`; creates target `writeStoreId` or an explicit `storeId`
that must be in scope. Staff invites are one-time links (hashed token, 7 days). The web session
carries the workspace and store; a sidebar switcher re-issues it via NextAuth `unstable_update`.

**Tech Stack:** Prisma 7 + PostgreSQL, NestJS, Next.js 16 App Router + NextAuth v5 beta, next-intl, shadcn/ui.

**Spec:** `docs/superpowers/specs/2026-12-15-fulfillment-offices-design.md` (sections 5, 7.1–7.4, 8, 10 phase 2)
**Builds on:** `docs/superpowers/plans/2026-12-15-workspaces-phase-1.md` (done).

## Global Constraints

- Solo merchants notice nothing: a `MERCHANT` workspace's session always has `activeStoreId` = its one store; no switcher, no Store column, no store picker, no Stores tab.
- Client users, `@Roles` for clients, fees and payouts, carriers catalogue are later phases — not here.
- Staff roles (spec 5): OWNER everything; ADMIN everything except managing other admins; STAFF operations only (no carriers, stores, team, workspace settings). Write routes for those return 403 `INSUFFICIENT_PERMISSIONS` to STAFF.
- No hard delete of a store. Archive refused while it has orders not DELIVERED/RETURNED/CANCELLED (`STORE_HAS_OPEN_ORDERS`).
- Invite link: valid 7 days, single use, only its SHA-256 hash stored, shown once. Only OWNER may invite or change an ADMIN. OWNER cannot be removed or demoted.
- Store/workspace slugs share one namespace (`slugTaken`).
- Under "All stores", a create without `storeId` → 400 `STORE_REQUIRED`; a `storeId` outside scope → 400 `STORE_NOT_IN_SCOPE`.
- Tokens issued before this deploy (`activeTenantId` only) keep working.
- All new copy in en/fr/ar. Design: `apps/web/DESIGN.md`.
- Stock changes stay in `$transaction`. Commit only when the user asks.

## Review Focus

1. Staff of office X sends `activeWorkspaceId` of office Y (not a member) → 401. Test: Task 1.
2. `activeStoreId` of a store in another workspace with own `activeWorkspaceId` → 401. Test: Task 1.
3. Order id of store B acted on (cancel, ship, label) under a session scoped to store A of the same office → not found / skipped. Test: Task 1.
4. Reused or expired invite link → refused, no membership created. Test: Task 3.
5. Switching to a workspace the user was just removed from (stale switcher list) → refused, session unchanged. Test: Task 4 (server action checks membership).

---

### Task 1: Request scope across every service

**Files:**
- Modify: `apps/api/src/common/guards/jwt.guard.ts`, `apps/api/src/common/decorators/user.decorator.ts`
- Create: `apps/api/src/common/guards/staff-roles.guard.ts` (+ `@StaffRoles(...roles)` decorator), `apps/api/src/common/scope.ts`
- Modify: every controller using `@TenantId()` (orders, products, variants, shipments, stats, couriers write routes) and their services; `webhooks/inventory-state-machine.service.ts` (`lockOrder`, `releaseOrderReservation`)
- Modify: `scripts/e2e-lib.mjs`; Create: `scripts/office-e2e.mjs`; root `package.json` `"test:office"`

**Interfaces:**
- Produces: `RequestScope { userId; workspaceId; kind: WorkspaceKind; role: StaffRole; storeIds: string[]; writeStoreId: string | null }` as `req.user`; decorator `@Scope()`; `targetStore(scope, storeId?: string): string` (throws STORE_REQUIRED / STORE_NOT_IN_SCOPE); `@StaffRoles(StaffRole.OWNER, StaffRole.ADMIN)` + `StaffRolesGuard`.
- Guard claims: `activeWorkspaceId` + `activeStoreId` (string | null); legacy `activeTenantId` = store, workspace from it. Membership required; `activeStoreId` must belong to the workspace. `storeIds` = `[activeStoreId]` or all the workspace's store ids.
- `lockOrder(orderId, storeIds: string[], tx)`; services take `storeIds: string[]` for reads/row actions and use the row's own `tenantId` for writes after loading.
- DTOs `CreateOrderDto`, `CreateProductDto`, `BulkCreateDto` gain optional `storeId`.
- List payloads gain `tenant: { id, name }` (orders, products, awaiting-remittance shipments).
- e2e-lib: `api(method, path, body, scopeOrTenantId, userId?)` — a string keeps the legacy token; an object `{ workspaceId, storeId }` signs the new claims. `createFixtureOffice(slug, storeSlugs[]): { workspace, stores }`.

- [ ] **Step 1: Failing tests in `office-e2e.mjs`** — office with stores S1, S2 and a product+order in each:
  - all-stores scope lists both stores' orders and products; S1 scope lists only S1's;
  - `POST /orders/manual` under all-stores without `storeId` → `STORE_REQUIRED`; with S2 id → 201 in S2; with a foreign store id → `STORE_NOT_IN_SCOPE`;
  - S1 scope cancelling S2's order → 404; bulk `/orders/ship` under S1 skips S2's order as `ORDER_NOT_FOUND`;
  - all-stores `/orders/ship` ships orders of both stores in one call;
  - non-member `activeWorkspaceId` → 401; `activeStoreId` from another workspace → 401;
  - STAFF role: `PUT /couriers/aramex` → 403, `GET /orders` → 200;
  - legacy single-store token still 200.
- [ ] **Step 2:** Build API, run `test:office` → FAIL.
- [ ] **Step 3:** Implement guard, scope, roles guard; switch services and controllers.
- [ ] **Step 4:** Run `test:office`, `test:workspace`, `test:manual`, `test:e2e`, `test:colissimo` → all pass.

### Task 2: Stores, workspace settings, office onboarding

**Files:**
- Create: `apps/api/src/stores/{stores.module,stores.controller,stores.service}.ts`, `dto/store.dto.ts`; `apps/api/src/workspace/{workspace.module,workspace.controller,workspace.service}.ts`
- Modify: `packages/database/prisma/schema.prisma` + migration `20261216100000_store_archive` (`Tenant.archivedAt DateTime?`); `packages/database/src/workspace.ts` (`createFulfillmentWorkspace`)
- Test: `scripts/office-e2e.mjs`

**Interfaces:**
- `GET /stores` → `{ id, name, slug, storeType, archivedAt }[]` of the workspace (any staff). `POST /stores {name, slug}` (OWNER/ADMIN) → store; `SLUG_TAKEN`; refused (400 `NOT_AN_OFFICE`) in a MERCHANT workspace. `PATCH /stores/:id {name?, slug?, archived?: boolean}` (OWNER/ADMIN) → `STORE_HAS_OPEN_ORDERS`.
- `GET /workspace` → `{ id, name, slug, kind }`; `PATCH /workspace {name?, slug?}` (OWNER/ADMIN). In a MERCHANT workspace this also renames/re-slugs its store (keeps them equal; fixes phase-1 deferred minor).
- `createFulfillmentWorkspace(db, { userId, name, slug }): Promise<Workspace>` — no store.

- [ ] **Step 1: Failing tests:** create store in office → listed; slug clash → `SLUG_TAKEN`; STAFF create → 403; archive with an open order → `STORE_HAS_OPEN_ORDERS`; after cancelling → archived; `POST /stores` in a merchant workspace → `NOT_AN_OFFICE`; `PATCH /workspace` slug → webhook path follows.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → pass.

### Task 3: Staff invites and team API

**Files:**
- Modify: schema + migration `20261216100100_invites` (`Invite { id, workspaceId, role StaffRole, tokenHash @unique, expiresAt, usedAt?, createdById, createdAt }`)
- Create: `apps/api/src/team/{team.module,team.controller,team.service}.ts`; `packages/database/src/invite.ts` (`acceptInvite`)
- Test: `scripts/office-e2e.mjs`

**Interfaces:**
- `GET /team` → `{ members: { id, userId, name, email, role, joinedAt }[], invites: { id, role, expiresAt, createdAt }[] }` (pending only).
- `POST /team/invites {role}` (OWNER/ADMIN; ADMIN role needs OWNER) → `{ id, token, expiresAt }` — token is 32 random bytes base64url, shown once.
- `DELETE /team/invites/:id`, `PATCH /team/members/:id {role}`, `DELETE /team/members/:id` — OWNER untouchable (`CANNOT_CHANGE_OWNER`); ADMIN cannot change/remove an ADMIN (`INSUFFICIENT_PERMISSIONS`).
- `acceptInvite(db, token, userId): Promise<{ workspaceId } | { error: 'INVITE_INVALID' | 'INVITE_USED' | 'INVITE_EXPIRED' }>` — in one transaction: marks used (conditional update on `usedAt null`), upserts membership (keeps higher existing role).

- [ ] **Step 1: Failing tests:** invite STAFF → accept as new user → member with STAFF → GET /orders works; second accept → `INVITE_USED`; expired (set `expiresAt` past) → `INVITE_EXPIRED`; ADMIN inviting ADMIN → 403; removing OWNER → `CANNOT_CHANGE_OWNER`; removed member → 401 next request.
- [ ] **Step 2–4:** RED, implement, GREEN.

### Task 4: Web session, switcher, onboarding kind, invite page

**Files:**
- Modify: `apps/web/auth.ts`, `auth.config.ts`, `types/next-auth.d.ts`, `lib/api.ts`, `app/[locale]/(dashboard)/layout.tsx`, `app/[locale]/onboarding/*`, inventory/settings uses of `activeTenantId`
- Create: `app/[locale]/(dashboard)/_components/scope-switcher.tsx`, `app/[locale]/(dashboard)/scope-actions.ts`, `app/[locale]/invite/[token]/page.tsx` (+ action)
- Messages: en/fr/ar

**Interfaces:**
- Session user: `activeWorkspaceId, activeWorkspaceName, activeWorkspaceKind, activeStoreId (null = all), activeStoreName`. Login: first workspace joined; MERCHANT → its store; FULFILLMENT → all stores.
- `switchScope(workspaceId: string, storeId: string | null)` server action: verifies membership and store ownership in DB, then `unstable_update`.
- `lib/api.ts` signs `{ userId, activeWorkspaceId, activeStoreId }`.
- Switcher shown only when the user has >1 workspace or an office; lists workspaces, and for an office "All stores" + non-archived stores.
- Onboarding: first a choice "I sell my own products" / "I run a fulfillment office"; office → name + slug → `createFulfillmentWorkspace` → `/settings/stores`.
- `/invite/[token]`: signed out → sign-in/sign-up links with `callbackUrl` back; signed in → "Join <workspace>" button → `acceptInvite` → switch to it → `/orders`.

- [ ] **Step 1:** `npx tsc --noEmit` web clean; Playwright-free manual check via script: sign in as fixture office user using the running web (curl the credentials flow is impractical) — verification is Task 7's browser check.

### Task 5: Settings tabs (Store/Workspace, Stores, Carriers, Team)

**Files:**
- Restructure `app/[locale]/(dashboard)/settings/` into routes: `settings/page.tsx` (Workspace or Store), `settings/stores/page.tsx` (office only), `settings/carriers/page.tsx`, `settings/team/page.tsx`, with a tab bar in `settings/layout.tsx`.
- Create: `_components/stores-section.tsx`, `_components/team-section.tsx`, actions in `settings/actions.ts`.

- [ ] Tabs per spec 8; STAFF sees Store/Workspace read-only and no Carriers/Team edit buttons (API enforces anyway). Invite link shown once in a copy field. Typecheck clean.

### Task 6: Lists across stores, store pickers, branding

**Files:**
- Modify: orders table/cards + filter (`Store` column and filter when `storeIds > 1`), `create-order-sheet.tsx` (store select under All stores), inventory client (Store column + product create store select), dashboard (aggregates already scoped; label "All stores"), remittance table (Store column).
- Modify: `order-fulfillment.service.ts` `toAwbRequest` / Colissimo provider: FULFILLMENT → designation `"<store name> · <items>"`; Aramex shipper company = store name.
- Test: `scripts/colissimo-e2e.mjs` assertion on designation prefix for an office store.

### Task 7: Verification

- [ ] All e2e suites green (office, workspace, manual, e2e, colissimo); api + web typecheck; browser check of sign-in, switcher, office onboarding, invite accept (webapp-testing); final review.
