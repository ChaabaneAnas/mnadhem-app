# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

**Primary: a shop owner with a small team.** A Tunisian online merchant selling cash on delivery. The owner watches stock and cash while one or more helpers enter orders, pack parcels and print labels, mostly at a desk.

Merchants capture orders in one of two ways, chosen at onboarding:

- **Social / DM-driven:** orders arrive by Instagram, Facebook or phone and are typed in by hand. Mnadhem is the order book.
- **Storefront:** the merchant sells through Shopify, WooCommerce or their own site. Automatic sync is not built, so these stores also work by hand today.

## Product Purpose

With cash on delivery, an order ties up stock the moment it is placed, the customer may refuse it, and the courier holds the collected cash before paying it out. Mnadhem keeps the merchant's orders, stock and courier cash in agreement with what actually happened to each parcel.

Success means the merchant can trust three answers without checking another tool: what is ready to sell, where each order stands, and how much the courier still owes.

## Positioning

One courier event updates the order, the stock and the cash together. No single one of the three leads; the value is that they cannot drift apart.

| Courier event | Order | Stock | Cash |
|---|---|---|---|
| In transit | Processing | No change, already reserved when the order was created | Not collected yet |
| Delivered | Delivered | Leaves the warehouse count and the reserved count | Collected, awaiting payout |
| Returned or out of zone | Returned | Reserved units become sellable again | None |

## Operating Context

- **Daily dispatch happens in batches:** filter to pending orders, select them, generate labels, print one merged PDF, request a pickup.
- **Payouts are settled by hand:** when the courier pays, the merchant selects the parcels it covers and marks them as paid.
- **Stock work:** manual adjustments for restock, damage or loss, and bulk import from CSV.
- **Updates appear on refresh.** There is no live push to open screens.

## Capabilities and Constraints

**Built**

- Dashboard, Inventory, Orders, Remittance, Settings, sign-in, sign-up and store onboarding.
- Order stages: Pending, Ready to ship, Pickup requested, Processing, Delivered, Returned, Cancelled.
- Aramex is the only courier. Each store connects its own account.
- Bulk actions can partly succeed. The result must say how many orders were skipped and why.

**Not built; do not present as available**

- Shopify and WooCommerce sync.
- Refusal-rate analysis by governorate (the "Regional Risk Matrix" in `SPEC.md`).
- Inviting helpers or switching between stores. Roles (owner, admin, member) exist in the data only, so the primary user's team cannot yet be added from the interface.

**Constraints**

- The market is Tunisia: amounts in Tunisian dinar (TND), timezone `Africa/Tunis`. References to Yalidine, Jexport or Algeria in `SPEC.md`, `PLAN.md` and `CLAUDE.md` are out of date.
- French is the default language, with Arabic (right to left) and English. Every string ships in all three.
- Carrier credentials are never shown again once saved.

**Terminology**

- Never show database field names to merchants.

| Concept | Merchant-facing term (English) |
|---|---|
| `stockPhysical` | In Warehouse |
| `stockReserved` | Committed / Packed |
| `stockAvailable` | Ready to Sell |
| Order region (`wilaya` in code) | Governorate; "Gouvernorat" in French, "ولاية" in Arabic |

**Open decisions**

- Aramex's product codes and cash-on-delivery currency for domestic Tunisian parcels are unconfirmed. See `docs/aramex-manual-test.md` at the repo root.

## Brand Commitments

- **Name:** Mnadhem (منظّم), "The Organizer".
- **Personality:** "Quiet Authority", for professional operators who value clarity, speed and absolute numbers.
- **Logo:** an ordered isometric stack, in `components/logo.tsx` and `public/logo.svg`.
- **Binding visual rules:** the colour and style rules in the repo's root `CLAUDE.md` are fixed constraints. `DESIGN.md` records how they are applied.

## Evidence on Hand

The product is pre-launch with no users. There are no testimonials, customer names, usage numbers, results or pricing. Do not invent any.

- `public/dashboard.png` is an early mockup with garbled text and made-up figures. It is not a product screenshot.
- The market figures in `SPEC.md` (COD share, refusal rate, payout delay) have no source. Do not publish them without one.

## Product Principles

1. **The parcel is the source of truth.** Every number should trace back to what happened to a real parcel.
2. **Orders, stock and cash agree everywhere.** A screen that shows one must never contradict the others.
3. **Work in batches.** Helpers process many orders at once; the one-at-a-time path is the exception.
4. **Say exactly what happened.** Name what succeeded, what was skipped, why, and what to do next.
5. **Show only what is real.** Unbuilt features and unconfirmed courier behaviour are labelled as such or left out.

## Accessibility & Inclusion

WCAG 2.2 AA, in French, Arabic (right to left) and English: readable contrast, full keyboard use, visible focus and labelled controls.
