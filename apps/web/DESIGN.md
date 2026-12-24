---
name: Mnadhem
description: Orders, stock and courier cash for cash-on-delivery merchants, kept in one ordered view.
colors:
  deep-slate: "oklch(0.208 0.042 264.695)"
  forest-ink: "oklch(0.266 0.065 152.934)"
  slate-gray: "oklch(0.53 0.023 264.364)"
  alabaster: "oklch(0.984 0.003 247.858)"
  paper: "oklch(1 0 0)"
  slate-wash: "oklch(0.968 0.007 247.896)"
  slate-line: "oklch(0.929 0.013 255.508)"
  field-line: "oklch(0.64 0.03 257)"
  signal-green: "oklch(0.723 0.150 149.579)"
  rail-hover: "oklch(0.279 0.041 260.031)"
  alert-red: "oklch(0.577 0.245 27.325)"
typography:
  headline:
    fontFamily: "Readex Pro (Arabic letters only), Geist Sans, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 600
  metric:
    fontFamily: "Readex Pro (Arabic letters only), Geist Sans, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 600
    fontFeature: "tnum"
  title:
    fontFamily: "Readex Pro (Arabic letters only), Geist Sans, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 600
  body:
    fontFamily: "Readex Pro (Arabic letters only), Geist Sans, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
  label:
    fontFamily: "Readex Pro (Arabic letters only), Geist Sans, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 500
    letterSpacing: "0.025em"
  caption:
    fontFamily: "Readex Pro (Arabic letters only), Geist Sans, sans-serif"
    fontSize: "0.6875rem"
    fontWeight: 500
rounded:
  sm: "2px"
  md: "4px"
  lg: "6px"
  xl: "10px"
components:
  button-primary:
    backgroundColor: "{colors.forest-ink}"
    textColor: "{colors.alabaster}"
    rounded: "{rounded.md}"
    padding: "8px 16px"
    height: "36px"
  button-outline:
    backgroundColor: "{colors.alabaster}"
    textColor: "{colors.deep-slate}"
    rounded: "{rounded.md}"
    height: "36px"
  input:
    textColor: "{colors.deep-slate}"
    rounded: "{rounded.md}"
    padding: "4px 12px"
    height: "36px"
  metric-card:
    backgroundColor: "{colors.paper}"
    rounded: "{rounded.lg}"
    padding: "20px"
  table-head:
    backgroundColor: "{colors.slate-wash}"
    textColor: "{colors.slate-gray}"
    typography: "{typography.label}"
    padding: "12px 16px"
---

# Design System: Mnadhem

## Overview

**Creative North Star: "The Ordered Stack"**

The system takes its idea from the logo: separate boxes that fit exactly into one column. Orders, stock and cash are separate blocks, but they share the same edges, spacing and type, so a screen reads as one structure.

The surface is calm and flat: a near-white page, white bordered panels and a dark slate navigation rail. Colour is kept for actions and for parcel status.

**Key Characteristics:**
- White bordered panels on a near-white page
- A dark slate navigation rail
- Small, dense type with aligned figures
- One dark green for the main action
- Tinted status pills

## Colors

Cool slate neutrals with one near-black green.

### Primary
- **Forest Ink** (`--accent`, renders as #032E15): main buttons, their focus ring and chart bars. Never a hover or highlight colour, so it always means "main action".

### Neutral
- **Deep Slate** (`--foreground`, `--sidebar`): text and the navigation rail.
- **Slate Gray** (`--muted-foreground`): secondary text and table headers. It is dark enough for small text on Slate Wash (4.8:1).
- **Focus Gray** (`--ring`): solid focus rings and outlines (4.8:1 on white). Never fade it: at half strength it drops below 3:1.
- **Alabaster** (`--background`): the page.
- **Paper** (`--card`): cards, tables, menus.
- **Slate Wash** (`--muted`): table headers, tab tracks, selected rows.
- **Slate Line** (`--border`): card borders and dividers. Decorative, so it stays light.
- **Field Line** (`--input`): outlines of fields and dropdowns, darker than card borders so fields read as fields (at least 3:1 on white and on the page, the WCAG minimum). Every field also has a visible label; focus turns the outline Slate Gray. Checkboxes use the darker Slate Gray outline because they are small.
- **Signal Green** (`--chart-4`, `--sidebar-ring`): the logo accent, the current page's icon and focus rings on the dark rail. Used only on the rail.

### Problem text
Low stock, failures and required marks use the `danger` tokens (text, soft fill, line); warnings use `warning`; good results and stock on hand use `success`. Do not write literal red, amber or green classes: only `lib/order-status.ts` holds its own.

### Status

Each order status is a pale fill, a matching border and dark text, defined once in `lib/order-status.ts`.

| Status | Colour |
|---|---|
| Pending, Cancelled | Slate |
| Ready to ship | Blue |
| Pickup requested | Indigo |
| Processing | Amber |
| Delivered | Green |
| Returned | Red |

### Named Rules

**The Settled Green Rule.** Forest Ink is the action green. The logo mark keeps its own #14532D on light surfaces and uses the lighter `--chart-4` green on the dark rail.

## Typography

**Font:** Geist Sans for French and English. Order references and SKUs use the system monospace font, because Geist Mono is not loaded. Arabic letters use Readex Pro, self-hosted in `app/fonts`, while digits and Latin text stay in Geist. Letter spacing is switched off in Arabic because the letters join.

### Hierarchy
- **Headline** (600, 20px): page titles.
- **Metric** (600, 24px, tabular figures): the main number on a dashboard card.
- **Title** (600, 14px): panel headings.
- **Form heading** (500, 16px): the heading inside the sign-in card.
- **Body** (400, 14px): table cells and form text.
- **Label** (500, 12px, uppercase, slightly tracked): table headers and card labels.
- **Caption** (500, 11px): the smallest text. Rail and tab-bar counts, tab-bar labels, small group headings, status chips in the carrier list, and initials in avatars and carrier marks. Nothing smaller except the Ctrl K key hint.

**The Aligned Figures Rule.** Amounts, counts and dates use tabular figures. Format money with `formatTND()`, which shows millimes when there are any and keeps "120 DT" in order on Arabic pages.

## Layout

- A navigation rail sits at the reading start, and moves to the right in Arabic. A 48px top bar holds the rail toggle, where you are (store / section / page) and "Find an order" (Ctrl K). On phones a bottom tab bar replaces the toggle: Dashboard, Orders, a Forest Ink "+" for a new order, Inventory, and More, which opens the rail.
- Page padding is 16px, then 24px from 640px wide and 32px from 1024px.
- Dashboard cards go from one to two to four columns at those widths, with 16px gaps.
- Below 640px, the orders table is replaced by a card list.
- Use logical spacing (`ms-`, `pe-`, `text-start`) so Arabic mirrors correctly.

## Elevation & Depth

**The Only What Floats Rule.** Cards, tables and the page are flat and separated by borders. Only things above the page, such as menus, dialogs, toasts and the bulk bar, carry a shadow (`shadow-md` or `shadow-lg`).

## Shapes

Corners are tight: 4px on controls, 6px on panels and dialogs. Full rounding is for status pills and small count badges.

## Motion

Motion confirms an action or shows where something came from; it never makes the user wait. Everything uses transform and opacity with one curve, `cubic-bezier(0.16, 1, 0.3, 1)`, and leaves faster than it arrives.

- **Onboarding steps** rise 8px and fade in over 300ms when moving between the track picker and a setup form.
- **The bulk bar** rises 16px and fades in over 200ms when the first order is selected.
- **Side panels** slide in over 300ms and out over 200ms.
- **Submit buttons** show a spinning icon and a present-tense label ("Signing in…", "Creating…") while the request runs.
- **Reduced motion** keeps the fades and drops every slide, zoom and spin offset (`globals.css`).
- **Compositor only.** `animate-in`/`animate-out` use blur-free copies of tw-animate's keyframes (`mn-enter`, `mn-exit`): a `filter` in a keyframe keeps Chrome from compositing it, and the animation then freezes whenever the page is busy. Side panels render their body one frame after opening for the same reason.

## Components

### Buttons
Compact and plain, with 12px medium text. 36px high by default, 32px in toolbars and page headers. Primary is Forest Ink and fades to 90% on hover. Outline and ghost buttons, menu items and dropdown options fill with Slate Wash on hover or highlight. Disabled drops to 50% opacity.

### Status pills
12px medium text, fully rounded, with a 1px border. Always use `orderStatusClasses()`.

### Cards
White, 1px border, 6px corners. Padding is 20px on dashboard cards, 24px on settings panels and onboarding, and 32px on sign-in and sign-up. Cards that link elsewhere darken their border on hover. The shared `Card` component follows the same flat style.

### Inputs
36px high with a 1px border. Focus darkens the border and adds a 3px ring. Errors turn the border red, with the message under the field. Password and secret fields use `PasswordInput`, which adds an eye button at the inline end to show or hide the value.

### Tables
The shared `Table` supplies a Slate Wash header with uppercase labels, 1px row dividers, a light hover tint and a solid tint when selected. In Inventory, each product is a tinted row with its variants indented below, and Ready to Sell figures are green.

### Navigation
White-on-slate links with a 16px outline icon. The current page gets a lighter slate fill and medium weight.

The top of the rail names the store being worked in: a 36px initials square, the store name at 15px semibold and, for an office, the office name and store count below. When there is more than one store the whole header is the switcher, with an up-down arrow; a single-store merchant gets the same header without the arrow. Items carry a count of waiting work in plain words ("11 to do", "6 low" in amber, "11 unpaid"), hidden at zero. The foot of the rail is the person signed in: initials, name and role; its menu holds Your account, language and Sign out. A small Mnadhem signature sits under it. Sign out is never a rail item, and the rail has no New order button: that stays in the Orders header.

Settings has its own menu, one page per topic: Store, Carriers, Pickup address, then Stores (offices) and Team (managers). From 1024px it is a 208px column beside the page, with the current page on a Slate Wash fill. Below that it becomes a row of tabs that scrolls sideways.

### Carrier gallery
Settings, Carriers shows every carrier as a card: the merchant's own first, then the ready-made ones, with a search box and filters. A card has the logo in a 72 by 36px white box (initials on a gray fill when there is no logo), the name, a status chip, one line saying who updates its orders, and one button: Connect, Add or Manage. A carrier without an integration is added in one click. "Add your own" is the last, dashed card. Connecting opens a centered window (a bottom drawer on phones) with only the credentials the carrier issues, a collapsed "Advanced" section, and one "Connect and test" button; nothing is saved unless the test passes.

### Filter tabs
A Slate Wash track holding one tab per order status, each with its count. The active tab is a white tile. The track scrolls sideways on narrow screens.

### Messages
Errors inside a page use a pale red panel with a red border, an icon, the message and a retry button.

### Brand heading
Sign-in, sign-up and onboarding open with `BrandHeading` (`components/logo.tsx`): the 28px logo beside "Mnadhem" in 20px semibold, and one line under it. Links in their footers are underlined in Field Line and darken on hover, so they never rely on colour alone.

### Bulk bar (signature)
Appears at the bottom centre when orders are selected. It shows the count and the batch actions, and disables any action that no selected order qualifies for.

## Do's and Don'ts

### Do:
- **Do** use the theme tokens instead of literal colour values.
- **Do** pair every status colour with its written label.
- **Do** check each screen in Arabic as well as French and English.

### Don't:
- **Don't** add shadows to cards, tables or page sections.
- **Don't** use gradients or highly saturated colour.
- **Don't** add a second action colour.
