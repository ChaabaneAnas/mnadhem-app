# Manual Carriers (Release 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A store can finish every order (shipped, delivered or returned) with any delivery company, without an API.

**Architecture:** Manual carriers are extra `CourierAccount` rows with `courier = MANUAL`. Buttons and webhooks move orders through one function, `InventoryStateMachineService.applyEvent`, which locks the order row first. The web app gains a carrier list in Settings and three order actions.

**Tech Stack:** NestJS 10, Prisma 7, PostgreSQL 16, Next.js App Router, next-intl, shadcn/ui, Node `.mjs` end-to-end scripts.

**Spec:** `docs/superpowers/specs/2026-12-14-carriers-and-fulfillment-design.md`, "Release 1" only.

## Global Constraints

- Every stock change runs inside a Prisma `$transaction`.
- No new dependencies and no test framework.
- Errors are stable codes: `{ code, message }`, translated through the `errors` namespace.
- Every new message key exists in `en.json`, `fr.json` and `ar.json`. Use logical CSS (`ms-`, `pe-`, `text-start`).
- Colours come from the existing tokens. No heavy shadows or gradients.
- Bulk endpoints accept at most 200 orders and return `{ succeeded, skipped }`.
- Every order id and carrier id is checked against the caller's store.
- First Delivery is only a manual choice in this release.
- `package.json`, `apps/web/package.json` and `scripts/seed-demo.mjs` hold the user's uncommitted work. Edit the first and last where told, but never stage any of the three. `git add` names files explicitly.

## Review Focus

1. The same tracking number pasted on two orders: the first ships, the second is skipped with a reason, and neither blocks the rest. (Task 4)
2. A carrier turned off while the ship dialog is open: a clear error, and nothing changes. (Task 4)
3. A button and a webhook arriving together: stock moves once. (Task 4)
4. A tracking number with spaces, `/` or `&`: trimmed, and encoded in the link. (Task 4)
5. A store with no automatic carrier: no "Generate AWB", "Request pickup" or "Print label" buttons that can only fail. (Task 6)

## Decisions beyond the spec

- **Deleting an order in transit is refused** (`ORDER_IN_TRANSIT`). The spec says deleted orders never change, so deleting one in transit would leave its stock reserved forever. No screen calls this endpoint today.
- **Remittance gains a Carrier column**, because payouts now come from several companies.
- **No tracking links are prefilled yet.** No company's public tracking page has been checked.

## Test setup

Needs the local Postgres from `apps/api/.env`. Three terminals:

```bash
npm run aramex:stub
ARAMEX_BASE_URL=http://127.0.0.1:4010 npm run dev --workspace api
node --env-file=apps/api/.env scripts/manual-carriers-e2e.mjs   # or: npm run test:e2e
```

After a schema change, run `npm run build --workspace @mnadhem/database` and restart the API.

## Files

| File | Responsibility |
|---|---|
| `packages/database/prisma/schema.prisma` + 2 migrations | Data model |
| `apps/api/src/webhooks/inventory-state-machine.service.ts` | `lockOrder`, `applyEvent`, webhook `handle` |
| `apps/api/src/couriers/dto/manual-carrier.dto.ts` (new) | Validation |
| `apps/api/src/couriers/couriers.{service,controller}.ts`, `courier-registry.service.ts` | Carrier list, manual carriers, tracking links |
| `apps/api/src/orders/manual-fulfillment.service.ts` (new) | Ship and status buttons |
| `apps/api/src/orders/dto/manual-fulfillment.dto.ts` (new) | Validation |
| `scripts/e2e-lib.mjs` (new), `scripts/manual-carriers-e2e.mjs` (new) | Tests |
| `apps/web/lib/carriers.ts` (new) | Known company names |
| `settings/_components/{carriers-section,manual-carrier-modal}.tsx` (new) | Settings UI |
| `orders/_components/{ship-modal,status-modal}.tsx` (new) | Order dialogs |

Web paths are under `apps/web/app/[locale]/(dashboard)/`.

---

### Task 1: Data model

**Files:**
- Modify: `packages/database/prisma/schema.prisma`
- Create: `packages/database/prisma/migrations/20261214220000_courier_enum_values/migration.sql`
- Create: `packages/database/prisma/migrations/20261214220100_manual_carriers/migration.sql`
- Modify: `couriers.service.ts`, `courier-registry.service.ts`, `webhooks.controller.ts`, `order-fulfillment.service.ts`, `scripts/aramex-e2e.mjs`

**Interfaces:**
- Produces: `Courier.MANUAL`, `Courier.FIRST_DELIVERY`; `CourierAccount.name: string`, `.trackingUrlTemplate: string | null`, `.apiTokenCipher: string | null`; `Shipment.trackingNumber: string | null`.

- [ ] **Step 1: Edit the schema**
  - `CourierAccount`: add the three fields. Replace `@@unique([tenantId])` with `@@unique([tenantId, courier, name])`. Change `Tenant.courierAccounts` comments that say one carrier per store.
  - `Shipment`: `trackingNumber String?` without `@unique`; add `@@unique([courierAccountId, trackingNumber])`.

- [ ] **Step 2: Write the migrations by hand**

First file, alone, because Postgres cannot use a new enum value in the transaction that adds it:

```sql
ALTER TYPE "Courier" ADD VALUE 'FIRST_DELIVERY';
ALTER TYPE "Courier" ADD VALUE 'MANUAL';
```

Second file:

```sql
ALTER TABLE "CourierAccount"
  ADD COLUMN "name" TEXT NOT NULL DEFAULT 'Aramex',
  ADD COLUMN "trackingUrlTemplate" TEXT,
  ADD COLUMN "apiTokenCipher" TEXT;
-- The default only names the existing rows, which are all Aramex.
ALTER TABLE "CourierAccount" ALTER COLUMN "name" DROP DEFAULT;

DROP INDEX "CourierAccount_tenantId_key";
CREATE UNIQUE INDEX "CourierAccount_tenantId_courier_name_key" ON "CourierAccount"("tenantId", "courier", "name");
-- One account per automatic carrier; any number of manual ones.
CREATE UNIQUE INDEX "CourierAccount_tenantId_automatic_key" ON "CourierAccount"("tenantId", "courier") WHERE "courier" <> 'MANUAL';

-- Webhooks now match on the account, so older shipments need theirs filled in.
UPDATE "Shipment" s SET "courierAccountId" = a."id"
FROM "Order" o, "CourierAccount" a
WHERE s."orderId" = o."id" AND a."tenantId" = o."tenantId"
  AND a."courier" = s."courier" AND s."courierAccountId" IS NULL;

ALTER TABLE "Shipment" ALTER COLUMN "trackingNumber" DROP NOT NULL;
DROP INDEX "Shipment_trackingNumber_key";
CREATE UNIQUE INDEX "Shipment_courierAccountId_trackingNumber_key" ON "Shipment"("courierAccountId", "trackingNumber");
```

- [ ] **Step 3: Apply and rebuild**

Run in `packages/database`: `npx prisma migrate deploy`, then `npm run build`.
Expected: both migrations applied, build succeeds.

- [ ] **Step 4: Fix the code that relied on one account per store**
  - Every `courierAccount.findUnique({ where: { tenantId } })` becomes `findFirst({ where: { tenantId, courier: Courier.ARAMEX } })`.
  - `CouriersService.save`: find, then update by id or create with `name: 'Aramex'`. `test`: update by id.
  - `requestPickups`: skip an order whose shipment has no tracking number with `ORDER_HAS_NO_AWB`.
  - `trackingUrl`: return `{ url: null }` when there is no number.
  - `aramex-e2e.mjs`: use `findFirst` with `{ tenantId, courier: Courier.ARAMEX }`, and look shipments up by `{ trackingNumber }` with `findFirst`.

- [ ] **Step 5: Verify nothing regressed**

Run: `npm run check-types --workspace api`, then `npm run test:e2e` (see Test setup).
Expected: no type errors; `0 failed`.

- [ ] **Step 6: Commit** `feat(db): allow several carriers per store`

---

### Task 2: One path for status changes

**Files:**
- Create: `scripts/e2e-lib.mjs`, `scripts/manual-carriers-e2e.mjs`
- Modify: `scripts/aramex-e2e.mjs`, `package.json` (add `test:manual`), `inventory-state-machine.service.ts`, `webhooks.controller.ts`, `orders.service.ts`

**Interfaces:**
- Produces, in `InventoryStateMachineService`:

```ts
/** Locks the order row until tx ends, then reads it fresh. Null if not this store's, or deleted. */
lockOrder(orderId: string, tenantId: string, tx: Tx): Promise<OrderWithItemsAndShipment | null>

/** Returns true if the status changed. Always writes a WebhookEvent. */
applyEvent(input: {
  shipmentId: string; orderId: string; tenantId: string;
  event: WebhookEventType; courier: Courier; payload: Record<string, unknown>;
}, tx: Tx): Promise<boolean>

handle(payload: ICourierWebhookPayload, tenantId: string, courierAccountId: string): Promise<void>
```

- Produces, in `e2e-lib.mjs`: `check, eq, all, section, api, stockOf, expectStock, wipeTenant(slug), finish()`, moved from `aramex-e2e.mjs` unchanged. `wipeTenant` is the delete block from its `seed`.

- [ ] **Step 1: Extract the helpers** and run `npm run test:e2e`. Expected: same pass count as Task 1.

- [ ] **Step 2: Write the failing tests** in `manual-carriers-e2e.mjs`

Use a store `manual-e2e` with one variant at 100 physical, 0 reserved, 100 available. Create orders of 2 units with `POST /orders/manual`. Save an Aramex account with only `webhookSecret`, which needs no network.

```js
section('Cancelling twice at once releases stock once');
const results = await Promise.all(Array.from({ length: 5 }, () => api('PATCH', `/orders/${a.id}/cancel`, undefined, tenant.id)));
eq('one cancel succeeds', results.filter((r) => r.status === 200).length, 1);
await expectStock('after five cancels', variant.id, 100, 0, 100);

section('A late webhook on a cancelled order changes nothing');
// b: order with an Aramex shipment 'LATE-1' inserted through prisma, then cancelled through the API
await webhook({ WaybillNumber: 'LATE-1', Status: 'DELIVERED' });
await expectStock('after late webhook', variant.id, 100, 0, 100);
eq('still cancelled', (await prisma.order.findUnique({ where: { id: b.id } })).status, 'CANCELLED');
eq('the webhook is still recorded', await prisma.webhookEvent.count({ where: { tenantId: tenant.id } }), 1);

section('An order in transit cannot be deleted');
// c: order with status PROCESSING and an IN_TRANSIT shipment, set through prisma
const del = await api('DELETE', `/orders/${c.id}`, undefined, tenant.id);
eq('refused', del.status, 400);
eq('reported as ORDER_IN_TRANSIT', del.body?.code, 'ORDER_IN_TRANSIT');
```

- [ ] **Step 3: Run it.** `npm run test:manual`. Expected: the late-webhook and delete checks FAIL. The cancel check should also fail, but it is a race, so run it up to three times.

- [ ] **Step 4: Implement**
  - `lockOrder`: `SELECT "id" FROM "Order" WHERE "id" = … AND "tenantId" = … AND "deletedAt" IS NULL FOR UPDATE` through `tx.$queryRaw`, then `tx.order.findUnique` with `items` and `shipment`.
  - `applyEvent`: lock first. If the order is null or `CANCELLED`, change nothing and write the audit row. Otherwise keep today's logic: the claim, `PRE_TRANSIT_STATUSES`, `collectedCash`. Use the locked order's status.
  - `handle`: find the shipment by `{ courierAccountId, trackingNumber, order: { tenantId } }` and call `applyEvent`. Unmatched webhooks still write an audit row. An empty tracking number counts as unmatched.
  - `cancel` and `remove`: lock inside the transaction, then check the status there. `remove` refuses `PROCESSING`.

- [ ] **Step 5: Run both scripts.** Expected: `0 failed` in each.

- [ ] **Step 6: Commit** `fix(api): stop cancelled orders and double cancels from moving stock`

---

### Task 3: Manual carrier API

**Files:**
- Create: `apps/api/src/couriers/dto/manual-carrier.dto.ts`
- Modify: `couriers.service.ts`, `couriers.controller.ts`, `courier-registry.service.ts`
- Test: `scripts/manual-carriers-e2e.mjs`

**Interfaces:**

```ts
export interface CarrierView {
  id: string; name: string; courier: Courier; enabled: boolean;
  trackingUrlTemplate: string | null; lastTestOk: boolean | null;
}
// GET   /couriers            -> CarrierView[], ordered by name
// POST  /couriers/manual     { name, trackingUrlTemplate? }            -> CarrierView, enabled
// PATCH /couriers/manual/:id { name?, trackingUrlTemplate?, enabled? } -> CarrierView
// CourierRegistryService.trackingUrl(
//   shipment: { trackingNumber: string | null; courierAccount: CourierAccount | null }): string | null
```

- [ ] **Step 1: Write the failing tests**

| Request | Expected |
|---|---|
| `POST` `{ name: ' Navex ' }` | 201, name `Navex`, `enabled: true` |
| `POST` `{ name: 'Navex' }` again | 409 `CARRIER_NAME_TAKEN` |
| `POST` name of spaces, or 61 characters | 400 `CARRIER_NAME_INVALID` |
| `POST` link `http://x.tn/{number}`, `https://x.tn/`, or `javascript:alert(1)//{number}` | 400 `TRACKING_URL_INVALID` |
| `PATCH` `{ trackingUrlTemplate: '' }` | 200, link is `null` |
| `PATCH` from another store | 404 `CARRIER_NOT_FOUND` |
| `PATCH` an Aramex account's id | 404 `CARRIER_NOT_FOUND` |
| `GET /couriers` | contains neither `Cipher` nor the saved webhook secret |

- [ ] **Step 2: Run.** Expected: FAIL, 404 on every route.

- [ ] **Step 3: Implement.** The DTO trims the name (1 to 60 characters). The link is blank, or at most 500 characters matching `/^https:\/\/\S*\{number\}\S*$/`. Map Prisma `P2002` to `CARRIER_NAME_TAKEN`. `trackingUrl` uses the template for `MANUAL` with `encodeURIComponent`, and Aramex's page otherwise, including for shipments with no account.

- [ ] **Step 4: Run.** Expected: `0 failed`.

- [ ] **Step 5: Commit** `feat(api): add manual carriers`

---

### Task 4: Ship, deliver and return

**Files:**
- Create: `apps/api/src/orders/manual-fulfillment.service.ts`, `apps/api/src/orders/dto/manual-fulfillment.dto.ts`
- Modify: `orders.controller.ts`, `orders.module.ts`, `orders.service.ts` (`findAll`), `order-fulfillment.service.ts` (`trackingUrl`), `shipments.service.ts`, `shipments.controller.ts`
- Delete: `apps/api/src/shipments/dto/create-shipment.dto.ts` and `POST /shipments`
- Test: `scripts/manual-carriers-e2e.mjs`

**Interfaces:**
- Consumes: `lockOrder`, `applyEvent` (Task 2); `registry.trackingUrl` (Task 3); `FulfillmentResult` from `order-fulfillment.service.ts`.
- Produces:

```ts
// POST /orders/ship   { courierAccountId?: string; orders: { orderId: string; trackingNumber?: string }[] }
// POST /orders/status { orderIds: string[]; event: 'DELIVERED' | 'RETURNED' }
ship(dto: ShipOrdersDto, tenantId: string, userId: string): Promise<FulfillmentResult>
setStatus(dto: SetOrderStatusDto, tenantId: string, userId: string): Promise<FulfillmentResult>
```

- `GET /orders` shipments become `{ trackingNumber, status, courier, awbGeneratedAt, courierAccount: { name } | null }`. The remittance list adds `courierAccount: { name } | null`.

- [ ] **Step 1: Write the failing tests.** Each order holds 2 units; assert stock after every step.

| Case | Expected |
|---|---|
| Ship with a carrier and `' TN/1 & 2 '` | `PROCESSING`; number stored trimmed; stock unchanged |
| Tracking link, template `https://t.tn/?n={number}` | `https://t.tn/?n=TN%2F1%20%26%202` |
| Ship without a number | succeeds, `trackingNumber` null, tracking link null |
| Two orders with the same number in one request, plus a third | 2 succeed, 1 skipped `TRACKING_NUMBER_TAKEN` |
| Same number under another carrier | succeeds |
| No `courierAccountId` and no label | skipped `CARRIER_REQUIRED` |
| Order with an Aramex label, no `courierAccountId` | succeeds; keeps its carrier and number |
| Another store's carrier | 400 `CARRIER_NOT_FOUND`; nothing changes |
| Carrier turned off | 400 `COURIER_DISABLED`; nothing changes |
| Another store's order | skipped `ORDER_NOT_FOUND` |
| Ship an order twice | second skipped `ORDER_NOT_SHIPPABLE` |
| Five simultaneous `DELIVERED` | exactly 1 succeeds; stock -2 physical, -2 reserved |
| Button `DELIVERED` and webhook `DELIVERED` together (Aramex order) | stock moves once |
| After delivery | `collectedCash` equals the COD; listed in `/shipments/awaiting-remittance` with the carrier's name |
| `RETURNED` | reserved -2, available +2, no cash |
| `DELIVERED` on a pending order | skipped `ORDER_NOT_IN_TRANSIT` |
| 201 orders | 400 `TOO_MANY_ORDERS_SELECTED` |
| Audit row for a button | `payload` equals `{ source: 'manual', userId: 'e2e-runner' }` |

- [ ] **Step 2: Run.** Expected: FAIL, 404 on both routes.

- [ ] **Step 3: Implement**
  - Check the carrier once, before any order.
  - Use one `$transaction` per order, so one failure does not undo the others. Inside: `lockOrder`, check status, create the shipment if there is none, then `applyEvent`.
  - Shippable means `PENDING_FULFILLMENT`, `READY_FOR_SHIPMENT` or `PICKUP_REQUESTED`.
  - Catch errors outside the transaction: `P2002` becomes `TRACKING_NUMBER_TAKEN`; anything else is logged and skipped as `ORDER_UPDATE_FAILED`.
  - If `applyEvent` returns false, skip with `ORDER_NOT_SHIPPABLE` or `ORDER_NOT_IN_TRANSIT`.
  - Declare both routes before `:id` routes.

- [ ] **Step 4: Run both scripts and `npm run check-types --workspace api`.** Expected: `0 failed`, no type errors.

- [ ] **Step 5: Commit** `feat(api): ship, deliver and return orders by hand`

---

### Task 5: Carriers in Settings

**Files:**
- Create: `apps/web/lib/carriers.ts`, `settings/_components/carriers-section.tsx`, `settings/_components/manual-carrier-modal.tsx`
- Modify: `settings/actions.ts`, `settings/page.tsx`, the three message files

**Interfaces:**
- Consumes: the Task 3 endpoints.
- Produces: `export interface Carrier` (same fields as `CarrierView`, `courier: string`) and `KNOWN_CARRIERS: string[]` in `lib/carriers.ts`; actions `getCarriers()`, `createManualCarrier(data)`, `updateManualCarrier(id, data)`.

`KNOWN_CARRIERS`, in this order: `First Delivery`, `Navex`, `Intigo`, `X-Delivery`, `Adex`, `Best Delivery`, `JAX`, `Droppex`, `Ciblex`.

- [ ] **Step 1: Build the list.** Each row shows name, "Automatic" or "Manual", and a state: Off, On, or (Aramex only) Connection succeeded or failed. Edit opens the modal for manual carriers, and expands the existing `AramexForm` under the row for Aramex. Keep the page's loading and error states. With no carriers, show one sentence and the Add button.

- [ ] **Step 2: Build the modal** with `ResponsiveModal`. Adding: choose a company, "Aramex" (closes the modal and shows its form), or "Other". Names already added are disabled. Then show name, tracking link and, when editing, the on/off switch. Mirror the API's rules in zod, as `AramexForm` does.

- [ ] **Step 3: Add the messages.** `settings`: `addCarrier`, `editCarrier`, `carrierAutomatic`, `carrierManual`, `carrierOther`, `carrierName`, `trackingLink`, `trackingLinkHint` ("Use {number} where the tracking number goes." with `{number}` escaped for ICU), `noCarriers`. Rewrite `carriersDesc`, which names only Aramex. `errors`: every new code from Tasks 2 to 4:
`CARRIER_NAME_TAKEN`, `CARRIER_NAME_INVALID`, `TRACKING_URL_INVALID`, `CARRIER_NOT_FOUND`, `CARRIER_REQUIRED`, `TRACKING_NUMBER_TAKEN`, `ORDER_NOT_SHIPPABLE`, `ORDER_NOT_IN_TRANSIT`, `ORDER_IN_TRANSIT`, `ORDER_UPDATE_FAILED`. Make `COURIER_DISABLED` fit any carrier if it names Aramex.

- [ ] **Step 4: Check that the languages match**

```bash
node -e "const k=(o,p='')=>Object.entries(o).flatMap(([a,b])=>typeof b==='object'?k(b,p+a+'.'):[p+a]);const [e,f,a]=['en','fr','ar'].map(l=>k(require('./apps/web/messages/'+l+'.json')).sort().join());if(e!==f||e!==a)throw Error('keys differ');console.log('ok')"
```

Expected: `ok`. Then `npm run check-types --workspace web`: no errors.

- [ ] **Step 5: Check in the browser,** in French and Arabic, at desktop and phone width: add Navex, add "Other", see the duplicate-name error, turn one off, open the Aramex form.

- [ ] **Step 6: Commit** `feat(web): manage carriers in settings`

---

### Task 6: Order actions

**Files:**
- Create: `orders/_components/ship-modal.tsx`, `orders/_components/status-modal.tsx`
- Modify: `orders/page.tsx`, `orders/orders-client.tsx`, `orders/actions.ts`, `orders/_components/{types.ts,use-fulfillment.ts,order-row-actions.tsx,bulk-actions-bar.tsx,orders-table.tsx,orders-card-list.tsx}`, `apps/web/lib/order-status.ts`, `remittance/_components/remittance-table.tsx`, message files

**Interfaces:**
- Consumes: the Task 4 endpoints; `Carrier` and `getCarriers` (Task 5).
- Produces: `canShip(status)`, `canSettle(status)` in `order-status.ts`; actions `shipOrders(payload)`, `setOrderStatus(orderIds, event)`; in `useFulfillment`, `perform(action, call: () => Promise<FulfillmentResult>): Promise<boolean>`, where `FulfillmentAction` gains `'ship' | 'deliver' | 'return'`.

- [ ] **Step 1: Load carriers** in `orders/page.tsx` and pass them down. `hasAutomatic` means an enabled carrier that is not `MANUAL`.

- [ ] **Step 2: Extend `useFulfillment`.** Move the existing try, toast and refresh code into `perform` and make `run` use it. Replace the nested conditionals in `report` with a lookup by action. `perform` returns false when the whole request failed, so the dialog stays open and keeps what was typed.

- [ ] **Step 3: Build `ShipModal({ orders, carriers, onClose, perform })`.** A carrier select (enabled carriers, the only one preselected) and one optional tracking field per order. Orders that already have a label show their carrier and number as text. Hide the select if every order has one. With no enabled carrier, link to Settings instead.

- [ ] **Step 4: Build `StatusModal({ orders, event, onClose, perform })`,** modelled on `CancelModal`. English copy:
  - Delivered: "Mark {count} as delivered? Their stock leaves your inventory and {amount} is added to the cash your carrier owes you. This cannot be undone."
  - Returned: "Mark {count} as returned? Do this once you have the goods back: they become ready to sell again. This cannot be undone."

- [ ] **Step 5: Add the actions** to the row menu and bulk bar. In the bulk bar, show each new button only when a selected order qualifies, pass only qualifying orders, and let the bar wrap. Hide "Generate AWB" and "Request pickup" unless `hasAutomatic`. Show "Print label" only if `shipment.awbGeneratedAt` is set, and "Track package" only if there is a tracking number.

- [ ] **Step 6: Show carrier names.** Use `shipment.courierAccount?.name ?? shipment.courier` in the table and cards. Add the Carrier column to Remittance, and show `—` for a missing tracking number.

- [ ] **Step 7: Verify.** Rerun the language check from Task 5 and the web type check. Then in the browser, with no Aramex account: ship three orders at once, deliver one, return one, and confirm the stock, dashboard cash and Remittance figures. Check Arabic and phone width. Confirm that no AWB, pickup or print button appears.

- [ ] **Step 8: Commit** `feat(web): ship, deliver and return orders by hand`

---

### Task 7: Demo data and final check

**Files:**
- Modify: `scripts/seed-demo.mjs` (do not stage), `docs/aramex-manual-test.md`

- [ ] **Step 1:** Give the demo store two enabled manual carriers, `Navex` and `First Delivery`, and a disabled Aramex account. Split the shipments between the manual carriers. Only orders at "ready" or "pickup requested" keep Aramex and a label.
- [ ] **Step 2:** Add `npm run test:manual` to the testing section of the Aramex doc.
- [ ] **Step 3: Run everything:** `npm run seed:demo`, `npm run test:stub`, `npm run test:e2e`, `npm run test:manual`, `npm run check-types`, `npm run build`. Expected: all pass.
- [ ] **Step 4: Commit** the doc: `docs: describe the manual carrier tests`
