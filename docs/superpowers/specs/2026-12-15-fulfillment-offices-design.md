# Fulfillment offices: design

Date: 2026-12-15. Status: questions answered; awaiting approval.

## 1. Why

Tunisia has a growing kind of business: **fulfillment offices**. A merchant hands them the stock; the
office stores it, packs orders, ships them on **the office's own carrier contracts**, collects the cash
from the carrier and pays the merchant, minus its fees. The merchant only does marketing. Examples:
Fulfiller, Dropfor, Intigo, BRYNY (research notes in the conversation of 2026-12-15).

Mnadhem today serves one merchant per store. This design lets the same product serve offices, each
running many merchants' stores at once, without changing anything for a solo merchant.

Mnadhem will be sold by subscription (a separate project, section 11). The office is the paying
customer; its merchants get access through it.

## 2. Goals, non-goals, anti-goals

**Goals**
- An office works across all its stores from one login: one orders list, one label batch, one sync,
  one cash view, each with a store filter.
- Carrier contracts are configured once per office and used by every store.
- Each merchant can log in and see only their own store: orders, stock, and the money owed to them.
- Mnadhem tracks the office's fees per store and what the office owes each merchant.
- A solo merchant sees no change.

**Non-goals (this project)**
- Subscriptions and billing (section 11).
- Phone confirmation of orders by the office (worth doing later; Fulfiller's core service).
- Storage fees, packing materials, inbound shipment manifests, warehouse locations/bins.
- Shopify/WooCommerce order import.
- A merchant using several offices at once, or an office moving a store to another office.

**Anti-goals (a failure even if it "works")**
- One merchant seeing anything of another merchant's store: orders, customers, stock or money.
- A merchant changing stock counts. Whoever holds the goods owns the counts.
- The office paying a merchant for a parcel the carrier has not yet paid the office for.
- Changing a store's fee rates rewriting the fees of orders already finished.

## 3. Decided with the merchant (Anas)

1. Approach: an **office layer above stores** (not a store switcher, not a separate product).
2. Parcels ship on the **office's contracts, shared by all its merchants**.
3. Mnadhem **tracks the office's fees**.
4. The office **cannot pay a merchant for a parcel until the carrier has paid the office** for it.
5. A merchant already using Mnadhem alone **cannot move their store into an office** (for now): they
   start a fresh store there. A store's workspace and a workspace's kind never change.
6. **The merchant creates products** (names, variants, prices); **only the office changes stock counts.**
7. Fees are **per delivered parcel and per return only**. No packing, storage or percentage fees.
8. When return fees exceed what is owed, the **balance goes negative and carries forward**.
9. A store belongs to **exactly one office**, and an office **can sell its own products** as an
   ordinary store in its workspace.

Everything else below is a proposal (marked *my call*) unless it restates current behaviour.

## 4. Vocabulary

| Term | Meaning | In the code |
|---|---|---|
| Workspace | The customer account: a solo merchant or an office. Billed (later). Owns carrier accounts and staff. | new `Workspace` model |
| Store | One merchant's business: catalogue, stock, orders, customers. | existing `Tenant` model (not renamed; see 6.1) |
| Staff | People working for the workspace. | new `WorkspaceMember` |
| Client user | A merchant's login, limited to one store. Offices only. | existing `TenantMember`, new role |

A solo merchant is a workspace of kind `MERCHANT` with one store, and they are its staff (owner).
An office is a workspace of kind `FULFILLMENT` with any number of stores.

## 5. Who can do what

| | Office staff (OWNER/ADMIN/STAFF) | Client user (merchant of an office) |
|---|---|---|
| Orders | all stores: create, edit, cancel, fulfil | own store: create; cancel while it has no label |
| Labels, pickup, mark shipped/delivered/returned, sync | yes | no (sees progress only) |
| Products & variants | create/edit in any store | create/edit in own store, **without stock counts** (decision 6) |
| Stock counts (initial count, adjust, receive goods) | yes | no, view only |
| Carrier → office cash (Remittance) | yes, all stores | no |
| Merchant balance, payouts | record payouts, all stores | view own balance and payouts |
| Fee rates | set per store (OWNER/ADMIN) | view own rates |
| Carriers, stores, staff, client users | OWNER/ADMIN | no |
| Dashboard | across stores, filterable | own store only |

In a `MERCHANT` workspace the owner has every staff right, and fees/payouts are hidden (they pay no one).

Staff roles (*my call*): OWNER (everything, one per workspace), ADMIN (everything except deleting the
workspace and managing other admins), STAFF (operations: orders, stock, labels, cash; no carriers,
fees, members). These replace the current `Role` values on the workspace side.

## 6. Data model

Prisma, `packages/database/prisma/schema.prisma`. Migrations follow the existing style (enum values in
their own migration).

### 6.1 Workspace above Tenant

`Tenant` stays the store model: renaming it touches every service, DTO and the JWT for no behavioural
gain. User-facing text already says "store".

```prisma
enum WorkspaceKind { MERCHANT FULFILLMENT }
enum StaffRole { OWNER ADMIN STAFF }

model Workspace {
  id        String        @id @default(cuid())
  name      String
  slug      String        @unique   // webhook paths move here (6.3)
  kind      WorkspaceKind @default(MERCHANT)
  createdAt DateTime      @default(now())
  updatedAt DateTime      @updatedAt

  stores          Tenant[]
  staff           WorkspaceMember[]
  courierAccounts CourierAccount[]
}

model WorkspaceMember {
  id          String    @id @default(cuid())
  role        StaffRole @default(STAFF)
  joinedAt    DateTime  @default(now())
  workspaceId String
  workspace   Workspace @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  userId      String
  user        User      @relation(fields: [userId], references: [id], onDelete: Cascade)
  @@unique([workspaceId, userId])
}
```

`Tenant` gains `workspaceId String` (required after backfill) and the fee rates (6.4).
`TenantMember` is kept for **client users only**; its `role` becomes a single value `CLIENT` (*my
call*: the existing `Role` enum is replaced by `StaffRole` on the workspace side and dropped here).

**Backfill migration:** for every existing tenant, create a `MERCHANT` workspace with the tenant's name
and slug, set `Tenant.workspaceId`, move each `TenantMember` row to `WorkspaceMember` (OWNER→OWNER,
ADMIN→ADMIN, MEMBER→STAFF), then delete the moved `TenantMember` rows. No existing user loses access.

A user may be staff of several workspaces and a client of several stores (rare; supported by the
switcher, 7.2).

### 6.2 Carrier accounts move to the workspace

`CourierAccount.tenantId` → `workspaceId`. Uniqueness becomes `(workspaceId, courier, name)` and the
partial index "one per automatic carrier" moves to `(workspaceId, courier) WHERE courier <> 'MANUAL'`.
Backfill: `workspaceId` = the workspace created for the account's tenant.

`Shipment.courierAccountId` is unchanged. Every lookup of an account must check
`account.workspaceId === store.workspaceId` (today it checks `tenantId`).

### 6.3 Webhooks

Path `/api/v1/webhooks/:tenantSlug/aramex` becomes `/api/v1/webhooks/:workspaceSlug/aramex`. Because the
backfill gives each existing workspace its tenant's slug, existing URLs keep working. The webhook
matches the shipment by `(courierAccountId, trackingNumber)` as today; the tenant comes from the
shipment's order, not from the URL. Settings shows the workspace path.

### 6.4 Fees and merchant payouts

On `Tenant` (store), set by the office (*my call*: per store, because offices negotiate per client):

```prisma
feeDelivered Decimal @default(0) @db.Decimal(10, 3)   // per delivered parcel, TND
feeReturned  Decimal @default(0) @db.Decimal(10, 3)   // per returned parcel, TND
```

TND has millimes, hence 3 decimals here (existing money columns use 2; leave those alone).

On `Shipment`:

```prisma
feeAmount        Decimal? @db.Decimal(10, 3)  // fixed when it becomes DELIVERED / RETURNED / OUT_OF_ZONE
merchantPayoutId String?
merchantPayout   MerchantPayout? @relation(fields: [merchantPayoutId], references: [id])
```

New:

```prisma
model MerchantPayout {
  id          String   @id @default(cuid())
  tenantId    String                       // the store paid
  tenant      Tenant   @relation(fields: [tenantId], references: [id])
  amount      Decimal  @db.Decimal(10, 3)  // sum of the lines at the time, stored for history
  paidAt      DateTime @default(now())
  note        String?                      // e.g. "virement BIAT", "cash"
  createdById String                       // staff user
  shipments   Shipment[]
}
```

**Fee snapshot.** `InventoryStateMachineService.applyEvent` sets `feeAmount` in the same transaction
that moves the shipment to DELIVERED (store's `feeDelivered`) or RETURNED/OUT_OF_ZONE (`feeReturned`).
That is the single path for webhooks, polling and buttons, so all three are covered. Later rate changes
do not touch it (anti-goal 4). In a `MERCHANT` workspace the rates are 0.

**What the office owes a store** (shown live, never stored):

```
payable lines = shipments of the store with merchantPayoutId = null and
                  ( status = DELIVERED and remittedAt != null )        → + collectedCash − feeAmount
                  ( status in RETURNED, OUT_OF_ZONE )                  → − feeAmount
owed = Σ payable lines
```

`remittedAt != null` is decision 4: a delivered parcel counts only once the carrier's payout covering
it was marked paid on the Remittance page. Delivered-but-not-yet-paid-by-carrier parcels are shown
separately as "pending from carrier" so the merchant sees money on its way.

**Recording a payout:** staff pick a store, see its payable lines (all pre-selected), may deselect
some, enter a note, confirm. In one `$transaction`: re-select the chosen shipments with the payable
condition and `merchantPayoutId = null` (so a double click or a concurrent payout cannot pay a line
twice), create the `MerchantPayout` with the summed amount, set `merchantPayoutId`. If the re-selected
set differs from what was shown, refuse with `PAYOUT_LINES_CHANGED` and reload.

**Negative balance:** if returns' fees exceed what is payable, `owed` is negative. A payout of a
negative total is refused (`PAYOUT_NOT_POSITIVE`); the balance carries forward until deliveries cover
it (decision 8).

**Undo:** a payout can be deleted within the same day by OWNER/ADMIN, which clears
`merchantPayoutId` on its lines (*my call*; mirrors the Remittance undo).

**Carrier remittance undo after a payout** (*my call*): `ShipmentsService.setRemitted(id, false)` and
any bulk undo refuse a shipment whose `merchantPayoutId` is set, with `SHIPMENT_ALREADY_PAID_OUT`.
Otherwise the office would have paid for a parcel the carrier has not paid (anti-goal 3). The office
deletes the merchant payout first if it really needs to. `MerchantPayout.amount` is therefore never
recomputed.

**Starting point when fees go live** (*my call*): phase 4 adds `Tenant.ledgerStartsAt DateTime?`.
Only shipments finished (delivered/returned) on or after it are payable lines; earlier ones are
treated as settled outside the app and shown nowhere in "owed". The backfill sets it to the migration
time for every store; a store created later gets its creation time. Offices that want to carry an old
balance enter one manual payout line later (not in this project). A `feeAmount` of null (finished
before phase 4) never appears in a payable line because of this date, so the formula needs no null
rule.

## 7. API and access

### 7.1 Scope on every request

Today `JwtGuard` reads `activeTenantId` from the token and every service filters `where: { tenantId }`.

New token claims: `userId`, `activeWorkspaceId`, `activeStoreId` (null = all stores; staff only).

The guard resolves a **scope** per request from the database, not from the token alone (*my call*: a
removed client user or staff member loses access immediately; one indexed lookup per request):

```ts
interface Scope {
  userId: string;
  workspaceId: string;
  kind: WorkspaceKind;
  role: StaffRole | 'CLIENT';
  storeIds: string[];        // what this request may read: one store, or all the workspace's stores
  writeStoreId: string | null; // the single store a create/update targets; null when "all stores"
}
```

- Staff: `storeIds` = all stores of the workspace, or just `activeStoreId` when one is chosen.
- Client user: `storeIds` = their store(s) in that workspace; `role = 'CLIENT'`.
- `@TenantId()` is replaced by `@Scope()`. Reads use `where: { tenantId: { in: scope.storeIds } }`.
- Writes that create store data (order, product) take an explicit `storeId` in the body when
  `writeStoreId` is null; it must be in `scope.storeIds`. Writes on an existing row load it with
  `tenantId in scope.storeIds`.
- A `@Roles(...)` decorator plus guard enforce section 5 per route. Client users get 403 on everything
  not listed for them. **This list is the security boundary and must be tested route by route.**

Every service that currently takes `tenantId` is touched: orders, order-fulfillment,
manual-fulfillment, products, variants, shipments, stats, couriers, tenants. Inventory state machine
`lockOrder(orderId, tenantId)` keeps a single tenant: it is called with the order's own tenant after
the scope check.

### 7.2 Switching

- Web: a switcher at the top of the sidebar lists every workspace and store the user can reach. For
  staff the first entry is "All stores". Choosing updates the NextAuth session (`update()`), which
  re-issues the token with new `activeWorkspaceId` / `activeStoreId`.
- Login picks the user's first workspace (staff before client), "All stores" for staff.
- A client user with one store sees the store name and no switcher.

### 7.3 Office: stores and client users

- `POST /stores` (OWNER/ADMIN): name, slug, fee rates. Creates a `Tenant` in the workspace.
- `PATCH /stores/:id`: name, rates, archive.
- Client users: **invite link** (*my call*): staff generate a one-time link for a store, valid 7 days,
  shown once to copy into WhatsApp/SMS. The merchant opens it, signs up or signs in, and becomes a
  `CLIENT` of that store. Needs a new `StoreInvite { id, tenantId, tokenHash, expiresAt, usedAt }`.
  No email sending exists in the app, and offices already talk to merchants on WhatsApp.
- Remove a client user: deletes the `TenantMember`; access ends on the next request (7.1).
- **Staff invites** (*my call*, phase 2): the same link mechanism, scoped to the workspace and carrying
  a role. One table serves both: `Invite { id, workspaceId, tenantId?, role (StaffRole | CLIENT),
  tokenHash, expiresAt, usedAt, createdById }` — `tenantId` set means a client invite for that store.
  OWNER/ADMIN create staff invites; only OWNER can invite or demote an ADMIN. Remove/change role in
  the Team tab.
- **Archiving a store** (*my call*): `Tenant.archivedAt`. No hard delete of a store, ever (its orders,
  shipments and payouts are financial history). An archived store disappears from the switcher, the
  "New order" picker and default lists ("Show archived" filter brings it back), but keeps receiving
  carrier updates and polling, stays in Cash until nothing is owed either way, and its client users
  keep read-only access. Archiving is refused while it has orders not yet delivered/returned/cancelled
  (`STORE_HAS_OPEN_ORDERS`).

### 7.4 Sign-up and onboarding

Onboarding gains one question before the store name: "I sell my own products" → `MERCHANT`
workspace with one store (today's flow), or "I run a fulfillment office" → `FULFILLMENT` workspace
named after the office, then "Add your first client store". Someone arriving through an invite link
skips onboarding. (Whether open sign-up stays open is decided in section 11.)

## 8. Screens

Design system: `apps/web/DESIGN.md` ("Quiet Authority"). All new text in en/fr/ar.

**Sidebar (staff of an office)**

```
[ Office name        ▾ ]   ← workspace / store switcher
  Store: All stores  ▾
  Dashboard
  Orders
  Inventory
  Cash                     ← was "Remittance"
  Settings
```

**Orders, Inventory, Dashboard** keep their current layout. When the scope covers several stores, a
**Store** column appears first and the filter row gets a store filter. "New order" asks for the store
first when "All stores" is active. Bulk actions work across stores: one label batch, one print, one
sync. Label generation picks the workspace's carrier (current rules: the only automatic carrier
turned on, or ask).

**Delivery note branding.** Colissimo prints the account holder (the office) as sender and has no
sender field. For `FULFILLMENT` workspaces, the Colissimo `designation` starts with the store name
(`Bijoux K · 1x Bracelet`) so the customer recognises the brand on the note. Aramex has a
`Shipper` party; it keeps the office's address but uses the store name as `PartyAddress`
company name (*my call*, to be verified against Aramex). Worth asking Colissimo whether one contract
can have a sender sub-account per merchant; if so, a later change can map stores to sub-accounts.

**Cash** (staff of an office): two tabs.
1. *From carriers*: today's Remittance page, plus a Store column and filter.
2. *To merchants*: one row per store: owed now, pending from carrier, last payout. A store opens its
   payable lines and the "Record payout" flow (6.4), plus its payout history.

```
Cash › To merchants
Store       Owed now      Pending from carrier   Last payout
Bijoux K    1 862,000 DT  640,000 DT             12 Dec · 600,000
ModaTN       -24,000 DT   210,000 DT             —
```

**Client user's view**: Dashboard (own store), Orders (own; create; cancel before label), Inventory
(view only; product create/edit without counts), Cash (owed to you, pending from carrier, payouts,
fee rates), Settings (language, password). No carriers, no labels, no other stores.

**Settings** for staff of an office becomes tabs, each with its own URL:
- *Workspace*: name, slug (webhook path).
- *Stores & clients*: stores list, fee rates, invite links, client users.
- *Carriers*: workspace-level carriers (section 9).
- *Team*: staff and roles.
A solo merchant sees Workspace (named "Store"), Carriers and Team.

Carriers stay under Settings (*my call*): they are configured once; the things checked daily (parcel
progress, money) live in Orders and Cash.

## 9. Carriers catalogue

The carriers tab becomes a catalogue: one card per supported carrier, each "Connect" opening a small
form generated from the carrier's definition. Manual carriers ("Other company") remain.

Each automatic carrier is described once, in the API:

```ts
interface CarrierDefinition {
  courier: Courier;              // ARAMEX, COLISSIMO, …
  name: string;
  helpUrl: string;               // where the merchant finds the credentials
  fields: { key: string; label: MessageKey; secret: boolean; required: boolean }[];
  capabilities: { pickup: boolean; cancel: boolean; statusUpdates: 'webhook' | 'polling' };
}
```

Storage becomes generic (*my call*): `CourierAccount.config Json` (non-secret fields) and
`CourierAccount.secretsCipher String?` (one encrypted JSON object of the secret fields). Aramex's 20+
columns and Colissimo's two token columns migrate into these and are dropped. One `PUT
/couriers/:courier` validates against the definition; `GET /couriers` returns definitions plus each
account's state, with secrets reduced to "configured". Providers read typed config/secrets from the
registry. Adding a carrier later = a definition + a provider; no schema change, no new form.

This section is the last phase (10) and can slip to after the office work without blocking it.

## 10. Phases

Each phase ships on its own and keeps every existing e2e script green.

1. **Workspace model.** Schema, backfill migration, scope guard (7.1) with staff roles, carriers moved
   to the workspace, webhook path, session claims. No UI change except the workspace name in the
   sidebar. Solo merchants notice nothing.
2. **Offices.** Onboarding kind question, stores CRUD and archive, staff invites and Team tab,
   switcher, Store column and filters, "New order" store picker, cross-store bulk actions and sync,
   designation branding, dashboard across stores.
3. **Client users.** Invite links, `CLIENT` role, `@Roles` on every route, client sidebar and views.
4. **Fees and payouts.** Rates on stores, fee snapshot in `applyEvent`, Cash "To merchants" tab,
   payouts with undo, client Cash view.
5. **Carriers catalogue.** Definitions, generic storage and migration, catalogue UI.

## 11. Later: subscriptions (separate design)

Not designed here. Constraints this design sets for it: billing attaches to `Workspace`; a lapsed
workspace should go read-only rather than lose access (parcels in transit and money owed must stay
visible); pricing likely by number of stores and/or orders per month; payment may be manual (bank
transfer, D17, cash) with an admin page to extend "paid until", with a local gateway (Konnect, Flouci,
Paymee) possible later. Open: whether sign-up stays open with a trial or becomes invite-only.

## 12. Testing

Follow the existing pattern: e2e scripts in `scripts/` against a running API, no test framework.

- `scripts/office-e2e.mjs` (new), at minimum:
  - two stores in one office, client user A and B: A gets 403/404 on every B order, product, variant,
    shipment, payout, by id and in lists; A cannot adjust stock, generate labels, see Remittance,
    carriers or fee settings; removing A ends access on the next request.
  - staff "All stores" sees both; a write without `storeId` under "All stores" is refused.
  - a carrier account of office X cannot be used by a store of office Y.
  - fees fixed at delivery; changing rates afterwards leaves them; return fee deducted.
  - a delivered parcel is not payable until its carrier remittance is marked; then it is.
  - two concurrent payouts for the same store pay each line once; negative total refused.
- Existing `test:e2e`, `test:manual`, `test:colissimo` updated for workspace-scoped carriers and must pass.
- Migration rehearsed on a copy of the current database: every user still reaches their store, every
  shipment's carrier account resolves, webhook URLs unchanged.

## 13. Open questions

None. The questions raised during drafting and review are answered in section 3 (decisions 5–9) or
settled as *my call* in sections 6.4 and 7.3.

## 14. Left to the builder

Exact migration SQL and ordering; index choices for `tenantId in (…)` queries; how the switcher
persists the last choice; component structure of the Cash tabs; error codes beyond those named;
copy wording (keep existing tone, en/fr/ar).
