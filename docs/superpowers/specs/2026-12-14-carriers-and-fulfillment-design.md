# Carriers and fulfillment: manual carriers, then First Delivery

Status: approved 2026-12-14. Date: 2026-12-14.

Items marked **(my call)** were not discussed. They are proposals to accept or change.

## Why

A merchant needs to take an order from "pending" to "cash received" inside Mnadhem. Today only an
Aramex webhook can move an order past pickup, and we have no working Aramex account. So no real
merchant can finish the flow.

We also have no account with any Tunisian carrier, and found no public test accounts. The first
release must therefore be useful without one.

## Goals

1. A store can finish every order using any delivery company, with no API.
2. Merchants pick their carrier from a list of Tunisian companies, or type another name.
3. First Delivery works automatically: label, pickup request, status updates, cancellation.
4. If a carrier's API fails, the merchant can still move the order by hand.

## Non-goals

- Letting merchants configure an arbitrary API. This was built before and deleted.
- Automatic integrations other than First Delivery and the existing Aramex one.
- Automatic cash settlement. First Delivery documents no endpoint for it, so the Remittance page
  stays manual.
- Undoing "delivered" or "returned". A confirmation dialog guards both. **(my call)**
- Exchanges (parcel swapped at the door). The merchant settles those by hand.

**It has failed if** a merchant sees a carrier listed as automatic that does not work, or if stock
moves twice for one parcel.

## Approaches

| | What it is | Trade-off |
|---|---|---|
| A. Manual carriers | Merchant enters the tracking number and updates the status | Works with every company today; more clicks |
| B. Real integrations | One provider per carrier, tested against a fake server | Automatic; unproven until we have a real token |
| C. Configure-any-API | Merchant maps the API fields themselves | Too hard for merchants; already tried and removed |

**Chosen: A, then B with First Delivery.** A finishes the flow now and remains the fallback.
First Delivery is first because its public docs cover nearly every step we already have.

## Release 1: manual carriers

### What the merchant sees

Settings lists the store's carriers, with an "Add carrier" button:

```
Carriers                                      [+ Add carrier]
 Aramex        Automatic   Connection failed       [Edit]
 Navex         Manual      On                      [Edit]
 My driver     Manual      On                      [Edit]

Add carrier
 First Delivery   Navex    Intigo       X-Delivery   Adex
 Best Delivery    JAX      Droppex      Ciblex       Aramex
 Other: [ name ]   Tracking link (optional): [ https://…{number} ]
```

- Aramex opens its existing form. Every other choice creates a manual carrier with the name filled
  in. First Delivery is also manual until release 2 is verified.
- The list is a constant in the web app. Nothing about it is stored until a carrier is added.
- A carrier is turned off, not deleted, because past shipments refer to it.
- Tracking links are prefilled only where we have checked the company's public tracking page. A link
  must be `https` and contain `{number}`. The number is URL-encoded when inserted.

Orders gain three actions, in the row menu and in the bulk bar:

| Action | Available from | Result |
|---|---|---|
| Mark as shipped | Pending, Ready for shipment, Pickup requested | Processing |
| Mark as delivered | Processing | Delivered; cash appears in Remittance |
| Mark as returned | Processing | Returned; stock is sellable again |

```
Mark 3 orders as shipped
 Carrier  [ Navex v ]
 ORD-…-A1  Amira T.    Tracking number (optional) [        ]
 ORD-…-B7  Sana G.     Tracking number (optional) [        ]
 ORD-…-C2  Walid H.    Tracking number (optional) [        ]
                              [Cancel]  [Mark as shipped]
```

- The tracking number is optional, so a store using its own driver, or shipping 40 parcels at once,
  is not blocked. **(my call)**
- For an order that already has an automatic label, "Mark as shipped" keeps its carrier and number.
- "Delivered" and "Returned" ask for confirmation and state the effect on stock and cash.
- These actions also work on automatic carriers. That is the fallback in goal 4.
- With no carrier set up, the dialog links to Settings.

### Data changes

**`Courier` enum:** add `MANUAL` and `FIRST_DELIVERY`.

**`CourierAccount`:**
- Add `name` (required, unique per store and carrier type), `trackingUrlTemplate` (optional) and `apiTokenCipher`
  (optional, used in release 2).
- Replace "one account per store" with "one account per store for each automatic carrier", using a
  partial unique index. A store can have many manual carriers.
- The Aramex columns stay where they are.

**`Shipment`:**
- `trackingNumber` becomes optional.
- Its global uniqueness becomes unique per carrier account. Two companies can issue the same number,
  and one store must not be able to block another's.

**Migration:**
- Existing accounts get the name "Aramex". No data is dropped.
- Use two migrations. Postgres cannot use a new enum value in the transaction that adds it, and the
  partial index needs those values. The index is written by hand, like the existing SKU ones.

### API changes

| Endpoint | Purpose |
|---|---|
| `GET /couriers` | All of the store's carriers, secrets hidden |
| `POST /couriers/manual`, `PATCH /couriers/manual/:id` | Add, rename, set link, turn on or off |
| `POST /orders/ship` | `{ courierAccountId?, orders: [{ orderId, trackingNumber? }] }` |
| `POST /orders/status` | `{ orderIds, event: DELIVERED or RETURNED }` |
| `POST /shipments` | Removed: no screen or script calls it, and it leaves the order "pending" |

Both order endpoints accept at most 200 orders and return `{ succeeded, skipped }`, like the
existing bulk actions. `courierAccountId` is required only for orders without a shipment. Every
carrier and order id is checked against the store.

`GET /orders` and the remittance list return the carrier's name, so the screens stop showing
`ARAMEX`.

### One path for every status change

Webhooks, buttons and (later) polling must share one function, or stock rules will drift apart.
`InventoryStateMachineService.handle` is split in two:

1. **Find the shipment.** Webhooks look it up by carrier account and tracking number. Buttons and
   polling already know it.
2. **`applyEvent(shipmentId, event, source, payload)`** does what `handle` does now: claim the
   change, move stock, update the order and write the audit record, in one `$transaction`.

Rules:
- The existing claim stays: the status check and the write are one statement, so two simultaneous
  updates cannot both move stock.
- A cancelled or deleted order never changes. Today, a late webhook for a cancelled order would
  still move its stock.
- `cancel` and `remove` claim the order the same way. Today they check the status before the
  transaction, so a double click can release stock twice.
- "Mark as shipped" creates the shipment and applies `IN_TRANSIT` in the same transaction.
- Button changes are recorded in `WebhookEvent` with the user's id, so the history stays complete.

## Release 2: First Delivery

Source: <https://www.firstdeliverygroup.com/api/v2/documentation>, read on 2026-12-14 (v2.5.2).

### Structure

There will now be two providers, so a small `CourierProvider` interface is justified:
`testConnection`, `generateAwb`, `requestPickup`, `cancel` and `trackingUrl`. The registry picks the
provider from the account. Aramex moves behind it without changing its requests. Aramex has no cancel
call today, so cancelling its orders behaves as it does now.

`PUT /couriers/first-delivery` saves the token (encrypted, never returned) and
`POST /couriers/first-delivery/test` checks it. The test calls `GET /localities`, which creates
nothing.

### How our actions map

| Our action | First Delivery call |
|---|---|
| Generate label | `POST /create`, once per order |
| Request pickup | `POST /pickup` with all barcodes |
| Cancel an order | `PUT /bulk-cancellation`, only while it is pending there |
| Status updates | `POST /filter`, polled; no webhook is documented |

- With one automatic carrier turned on, "Generate labels" uses it directly. With several, it asks.
- Pickups are grouped by carrier account, one request each.
- **Price:** their `prix` is the order's cash-on-delivery total, and must be 0 to 999 DT including
  delivery fees. Orders above that are skipped with a clear reason before any call.
- **Cancelling:** First Delivery is asked first. If it refuses, the order stays as it is and the
  merchant is told why. If the parcel is already deleted there, our cancellation continues.
- **No reply after creating a parcel:** we cannot know whether it exists, and the docs describe no
  duplicate protection. The order stays pending with the message "Check your First Delivery dashboard
  before trying again". Our order reference goes in `commentaire` so it can be found.

### Addresses

First Delivery needs a governorate, city, address and, according to the docs, a `locality_id` from
1 June 2026. Our order form has a free-text commune and an optional address, and orders cannot be
edited.

- Add an optional `firstDeliveryLocalityId` to `Order`.
- When First Delivery is on, the order form offers a searchable locality list from
  `GET /localities`, cached for a day. Free text still works for other carriers.
- If the id is missing, we match the commune by name within the governorate, ignoring accents and
  case. Only a single exact match is accepted.
- Otherwise the order is skipped with "Address needs a locality". A "Fix address" action opens a small
  form for governorate, locality and address, backed by `PATCH /orders/:id/address`. It works only
  before a label exists.
- Our governorate names need a small alias table, such as "Kef" for "Le Kef".

### Labels

The create call returns a print link. The docs do not say whether it opens a PDF or a web page.

- If it is a PDF, we store it, and bulk printing works as it does today.
- If not, we store the link and the print action shows a list of links to open.
- The check reads the first bytes of the file. Today any response would be saved as a PDF.

### Status updates

Every 30 minutes, a job reads parcel statuses for each store with open First Delivery shipments.
**(my call on the interval)**

- It requests `POST /filter` from the oldest open shipment's date, 100 per page, with at least 5
  seconds between pages. The limit is 2 requests per 10 seconds per user.
- A run is skipped if the previous one is still going. One store's failure does not stop the others.
- Only a real change calls `applyEvent`, so the audit history is not filled with repeats.

| First Delivery state | Our event |
|---|---|
| 103 Picked up, 1 In progress, 8 At store, 20 To verify | In transit |
| 2 Delivered | Delivered |
| 30 Return received, 31 Final return | Returned |
| 5, 7, 11, 201, 202, 203, 204 Return under way | No change |
| 3 Exchange, 6 Deleted, any unknown state | No change, logged |
| 0 Pending, 100, 101, 102, 104 Pickup stages | No change |

Returned stock becomes sellable only at the end of the return. Too early means selling goods the
merchant does not have; too late costs one click on "Mark as returned". The docs do not define who
"received" refers to in state 30, so this needs confirming.

### Switching it on

First Delivery stays a manual choice in the list until these pass with a real token:

1. The connection test accepts the token and rejects a wrong one.
2. One parcel is created, its label opens, and it is cancelled while pending. Confirm with First
   Delivery beforehand that this is free.
3. `/filter` returns the state in a form we read correctly. The docs mask the example values.
4. One real parcel goes from pickup to delivered, and stock and cash match.

Then one change to the carrier list makes it automatic. A store that already had First Delivery as a
manual carrier gets a second, automatic entry. The manual one is turned off, and its open orders are
still finished by hand.

## Testing

Follow the existing pattern; add no test framework.

- **Release 1:** a `scripts/manual-carriers-e2e.mjs` run covering: ship, deliver and return with stock
  checked at each step; a double click moving stock once; a late webhook on a cancelled order changing
  nothing; another store's carrier being refused.
- **Release 2:** `scripts/first-delivery-stub.mjs` copies the documented responses and limits, with its
  own end-to-end script. `FIRST_DELIVERY_BASE_URL` points the API at it. It covers every state in the
  table, an order over 999 DT, an unmatched locality, a refused cancellation, and both label types.
- `scripts/aramex-e2e.mjs` and `scripts/seed-demo.mjs` are updated for the new keys, and the Aramex
  run must still pass.

A stub proves we follow the docs, not that First Delivery behaves as documented. Only the
switching-on checks prove that.

All new text goes in the French, Arabic and English message files, and dialogs must work right to left.

## Questions for First Delivery

1. How does a developer or a merchant get an API token? Is there a test account?
2. Can we create and cancel a parcel for free to test?
3. Is the path `/create` or `/order/create`? The docs use both.
4. Is `locality_id` now enforced?
5. Is the print link a PDF, and does it expire?
6. What exactly do states 5, 30 and 31 mean? Which one means the merchant has the goods back?
7. Is there a public tracking page, and are webhooks available?

None of these block release 1. Release 2 can be built against the stub before they are answered.

## Left to the builder

File layout, component structure, exact wording, and the order of work within each release.

## Known limits

- Amounts are stored with two decimals, while the dinar has three. Unchanged here.
- `POST /orders`, the unused endpoint that creates orders without reserving stock, does not fit these
  status rules. It must be settled before store imports are built.
- The polling job assumes one running API server. More than one would exceed First Delivery's rate
  limit, though stock would still move only once.
