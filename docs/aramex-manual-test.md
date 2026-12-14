# Aramex — manual test credentials

Values for exercising the Settings → Aramex form by hand.

**Source:** §4.1.1 of `shipping-services-api-manual.pdf` (page 37). The credentials are embedded
there as a screenshot, not text, which is why every text extraction of that section comes back
blank. Read out of the image directly — verified against the pixels, not retyped from a
third-party guide.

## Aramex account

| Field                | Value                   |
| -------------------- | ----------------------- |
| Username (email)     | `testingapi@aramex.com` |
| Password             | `R123456789$r`          |
| Account number       | `102331`                |
| Account PIN          | `321321`                |
| Account entity       | `LON`                   |
| Account country      | `GB`                    |
| API version          | `v1`                    |

`GB`, not `GN` — the letters are easy to confuse at that image's resolution. `LON` is Aramex's
London entity, so `GB` is the reading that makes the pair coherent.

`v1`, not `v1.0`. Our stored default used to be `v1.0`, inferred from the field's 4-character
limit before this section was readable; it is now `v1`, so the **API version** field under
*Shipping defaults* already carries the right value.

## Which environment

Appendix G (page 65) confirms the test URL is exactly what the code already targets:

```
https://ws.dev.aramex.net/shippingapi.v2/shipping/service_1_0.svc/json
```

So the `TEST_HOST` constant is right. **But that host is unreachable from this network.**
Measured directly, and the contrast is the useful part:

| Host | DNS | TCP 443 |
| ---- | --- | ------- |
| `ws.dev.aramex.net` (test) | resolves to `193.189.148.206` | **refused / dropped** |
| `ws.aramex.net` (live)     | resolves to `212.222.187.53` | **accepted** |

Same machine, same moment. So this is not a general egress problem, a DNS problem or a proxy:
the live endpoint is reachable and the sandbox specifically is not. Aramex's sandbox appears to
be IP-allowlisted.

`CourierAccount.testMode` defaults to `true`, which means a freshly configured account sends
every call to the one host that cannot be reached. That is the entire explanation for a
`COURIER_UNREACHABLE` on the Orders page:

```json
{"succeeded":0,"skipped":[{"orderId":"…","reference":"ORD-…","reason":"COURIER_UNREACHABLE"}]}
```

If you see that, check reachability before you touch the credentials.

This matters more than it did before. These are *genuine sandbox credentials*, so on the host they
were issued for they should actually authenticate — meaning a real waybill, a real label PDF and a
real pickup, which is the end-to-end test that has never yet been possible. **If you can reach
`ws.dev.aramex.net` from another network — mobile hotspot, VPN, a deployed environment — do the
test there.** That is the run worth doing.

### If you can only test from this network

Leave *Use the Aramex test environment* **off**, which sends requests to live. You will get:

```
ERR75: ClientInfo - Failed to login using Portal Service
```

That is the correct and expected outcome: sandbox credentials are not supposed to authenticate
against the live Portal Service. It still proves the whole path on our side — URL, payload shape,
date format, credential encryption/decryption, error handling — and proves nothing about Aramex's
side. It is a shape test, not a functional one.

Testing against live is safe here: authentication fails before anything is created, and the Test
button's operation (`PrintLabel` on waybill `0`) creates nothing even with valid credentials.

## Pickup address

All six of the first fields are required — the provider refuses the call client-side with
"Your pickup address and contact details are incomplete" if any is blank, and the request never
reaches Aramex.

Kept consistent with the `LON`/`GB` account, so the payload is coherent:

| Field                 | Value                 |
| --------------------- | --------------------- |
| Company name          | `Test Co`             |
| Contact name          | `Test Person`         |
| Phone                 | `02079460000`         |
| Mobile                | `07700900000`         |
| Email                 | `test@example.com`    |
| Street address        | `12 Test Street`      |
| City                  | `London`              |
| State / province code | *(leave blank)*       |
| Post code             | `SW1A 1AA`            |

## Shipping defaults

| Field         | Value | Confidence |
| ------------- | ----- | ---------- |
| Product group | `EXP` | Correct for this international express test account. |
| Product type  | `PPX` | Same. |
| COD currency  | `USD` | Same — the manual requires USD. |
| API version   | `v1`  | **From §4.1.1.** Now the stored default, so nothing to change. |

## Steps and what you should see

1. **Fill the form and Save.** → green *"Carrier saved."*
   Secrets are encrypted at rest, so the password and PIN fields clear and show a "stored" hint.
   Re-type them only to change them.

2. **Click Test connection.**

**On `ws.dev.aramex.net` (test mode on, reachable network):**

| Result | Meaning |
| --- | --- |
| green *"Connection succeeded"* | **Full pass.** Authenticated. Go on to generate an AWB and request a pickup from Orders — those should now produce a real waybill and label. |
| `ERR01` / `ERR02` | Credentials reached Aramex and were rejected — recheck the values, especially `GB`. |
| `Could not reach the carrier: no response within 15000ms` | Still blocked at the network level. |

**On `ws.aramex.net` (test mode off):**

| Result | Meaning |
| --- | --- |
| `ERR75: ClientInfo - Failed to login using Portal Service` | **Pass for a shape test.** Payload parsed; login refused, as it should be. Shows as a red *"Connection failed"* toast — that is still the pass condition here. |
| `Carrier returned 400: <?xml … Request Error …` | **Fail — payload shape.** A required member is missing; the WCF text names the contract and fields. Fix in `aramex.provider.ts` and rebuild. |
| green *"Connection succeeded"* | Unexpected. It would mean this account has been made live. |

The last-test result persists under the header, so you can re-read the message without re-running.

## Testing the rest of the pipeline

The Test button only calls `PrintLabel`. Generating an AWB and requesting a pickup from Orders
exercise `CreateShipments` and `CreatePickup`. Both are already verified at the wire level against
live, so on this network they will also stop at `ERR75` — a *different* error from either is the
interesting signal. On a network that reaches the sandbox, these are the calls that finally prove
the pipeline end to end.

Tick **Enabled** for the Orders actions to run. The Test button deliberately works on a
saved-but-disabled account, since that is the point of testing it.

## Testing without Aramex — the local stub

Because the sandbox is unreachable and the only credentials we have are the manual's London
sample account, none of the above proves the pipeline *works* — only that our payload is
well-formed. `scripts/aramex-stub.mjs` closes that gap: a fake Aramex that speaks the same JSON
contract, so AWB generation, label printing, pickups and the webhook-driven stock moves can all
be exercised on a laptop.

```powershell
npm run aramex:stub                          # terminal 1 — listens on 127.0.0.1:4010
$env:ARAMEX_BASE_URL = 'http://127.0.0.1:4010'
npm run dev --workspace apps/api             # terminal 2 — MUST be started with the override set
npm run test:e2e                             # terminal 3 — 64 assertions
```

`ARAMEX_BASE_URL` overrides host *and* path prefix and wins over `testMode`, so the API talks to
the stub regardless of the account's environment flag. The e2e run fails loudly with a pointer to
this if it detects the API reached the real Aramex instead.

**The stub is deliberately strict.** It reproduces the two WCF behaviours that produced real bugs
in `5ef058f`, both of which fail before any JSON envelope exists and so never reach
`assertNoErrors`:

- every member of every data contract must be **present** (`null`, `''` and `0` are fine; absent
  is not) — otherwise HTTP 400 with a WCF-style HTML `Request Error` page;
- dates must be `/Date(ms)/`, not ISO-8601.

Its manifests are transcribed from the object literals in `aramex.provider.ts`, Aramex's own
misspellings included (`AccountingInstrcutions`, `TransportType_x0020_`, `IsTrue`). Tidying those
away in the provider will break the stub, which is the point — it would also break Aramex.

`npm run test:stub` checks the stub itself against a hand-written payload (22 assertions) and
needs neither the API nor the database.

Useful flags:

| Flag | Effect |
| ---- | ------ |
| `--label=inline` | label bytes returned base64 in the response (default) |
| `--label=url` | label hosted at `/labels/<awb>.pdf`, exercising `fetchLabelPdf` |
| `--chaos=timeout` | never responds — drives `COURIER_UNREACHABLE` |
| `--chaos=500` | HTTP 500 — drives `COURIER_API_ERROR` |
| `--chaos=garbage` | 200 with a non-JSON body — drives `COURIER_BAD_RESPONSE` |

To confirm the harness still bites, delete `Reference5: ''` from `transaction()` in
`aramex.provider.ts`, rebuild, and re-run: the stub must answer 400 naming `Reference5`, and the
e2e must fail. If it passes, the stub has stopped doing its job.

**What the stub cannot tell you:** whether Aramex accepts our field *values* — product group,
product type, COD currency, the entity code, whether a Tunisian address is routable. It validates
shape, not semantics. Only a real account answers those.

## What to ask Aramex Tunisia

The pipeline is done; the remaining blocker is commercial. When requesting an account, get these
in writing — the answers change stored defaults, which is why they belong next to them:

1. **Account number, PIN and `AccountEntity`** for the Tunisian entity, with `AccountCountryCode`
   `TN`. The entity is a 3-character code Aramex issues; `TUN` is a guess.
2. **`ProductGroup` and `ProductType` for domestic Tunisian COD.** The manual documents
   International Express only (`EXP` / `PPX`). `DOM` is the likely group but is unconfirmed, and
   the wrong pair is silently accepted then mis-rated.
3. **COD currency.** The manual mandates USD, which cannot be right for TND parcels. Confirm
   whether `TND` is accepted in `CashOnDeliveryAmount.CurrencyCode`.
4. **Sandbox access.** Ask whether `ws.dev.aramex.net` is IP-allowlisted and, if so, have our
   egress IP added — that is what unblocks a genuine end-to-end test.
5. **The status-webhook contract.** Payload shape and the signing scheme. `AramexAdapter`'s
   `validateSignature()` is still `return true`, and it cannot be written without this. Also
   confirm the exact status vocabulary: our `STATUS_MAP` currently assumes `IN_TRANSIT`,
   `DELIVERED`, `RETURNED` and `OUT_OF_ZONE`, which is a guess in the shape of an identity map.
6. **Whether the account is domestic-only or also international**, since that decides whether the
   single stored product group/type pair is even sufficient.

## Follow-up

- ~~**`version` default.**~~ Done — migration
  `20260912110000_aramex_version_default_v1` sets the column default to `v1` and corrects rows
  still holding the inferred `v1.0`. The field stays editable per account.
- **Still unanswered by the manual**, and worth asking Aramex when you request your own
  credentials: product group / product type for a **domestic Tunisian** account (the manual
  documents International Express codes only), and COD currency (it requires USD, which does not
  fit TND parcels).
