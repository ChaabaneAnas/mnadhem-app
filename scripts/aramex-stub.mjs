/**
 * A fake Aramex Shipping Services API, good enough to exercise the whole
 * fulfillment pipeline locally.
 *
 *   node scripts/aramex-stub.mjs
 *   ARAMEX_BASE_URL=http://127.0.0.1:4010 npm run dev --workspace apps/api
 *
 * WHY THIS EXISTS
 * ---------------
 * `ws.dev.aramex.net` resolves but refuses TCP 443 from our network — Aramex's
 * sandbox looks IP-allowlisted — and `CourierAccount.testMode` defaults to true,
 * so every call lands on the one host we cannot reach and comes back
 * COURIER_UNREACHABLE. Without this stub the pipeline is untestable and every
 * change to it is unverifiable.
 *
 * WHY IT IS PICKY
 * ---------------
 * A stub that accepts anything is worse than no stub: it certifies payloads
 * Aramex would reject. So this reproduces the two WCF behaviours that actually
 * bit us in commit 5ef058f, both of which fail *before* any JSON envelope is
 * produced and so are invisible to `assertNoErrors`:
 *
 *   1. Every member of every data contract must be PRESENT. WCF answers a
 *      merely-absent member with an HTTP 400 HTML page, not Notifications.
 *      Present-and-null is fine; absent is not.
 *   2. Dates must be .NET `/Date(ms)/`. An ISO-8601 string is rejected.
 *
 * The manifests below are transcribed from the object literals in
 * `apps/api/src/couriers/providers/aramex.provider.ts`, including Aramex's own
 * misspellings (`AccountingInstrcutions`, `TransportType_x0020_`) and the
 * undocumented `IsTrue`. That is deliberate: "tidying" those away in the
 * provider must break this stub, because it would also break Aramex.
 */
import { createServer } from 'node:http';

const PORT = Number(process.env.PORT ?? 4010);
const HOST = process.env.HOST ?? '127.0.0.1';

const argv = process.argv.slice(2);
const flag = (name, fallback) => {
  const hit = argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};

/**
 * `readLabel` has two branches and both need covering: inline base64 bytes, or
 * a hosted URL that `fetchLabelPdf` downloads separately.
 */
const LABEL_MODE = flag('label', 'inline'); // inline | url
/** timeout | 500 | garbage — forces the three transport failure paths. */
const CHAOS = flag('chaos', 'none');

/**
 * The account the stub will accept. Shaped like a Tunisian domestic account
 * rather than the manual's LON/GB sample, because that is what we are actually
 * building for. Overridable so the e2e driver and the stub cannot drift.
 */
const EXPECTED = {
  UserName: process.env.STUB_USERNAME ?? 'stub@mnadhem.local',
  Password: process.env.STUB_PASSWORD ?? 'stub-password',
  AccountNumber: process.env.STUB_ACCOUNT_NUMBER ?? '60000001',
  AccountPin: process.env.STUB_ACCOUNT_PIN ?? '112233',
};

// ── Contract manifests ──────────────────────────────────────────────────────

const ADDRESS = [
  'Line1', 'Line2', 'Line3', 'City', 'StateOrProvinceCode', 'PostCode',
  'CountryCode', 'Longitude', 'Latitude', 'BuildingNumber', 'BuildingName',
  'Floor', 'Apartment', 'POBox', 'Description', 'AddressShortCode',
];

const CONTACT = [
  'Department', 'PersonName', 'Title', 'CompanyName', 'PhoneNumber1',
  'PhoneNumber1Ext', 'PhoneNumber2', 'PhoneNumber2Ext', 'FaxNumber',
  'CellPhone', 'EmailAddress', 'Type',
];

const PARTY = ['Reference1', 'Reference2', 'AccountNumber', 'PartyAddress', 'Contact'];

const CLIENT_INFO = [
  'UserName', 'Password', 'Version', 'AccountNumber', 'AccountPin',
  'AccountEntity', 'AccountCountryCode', 'Source', 'PreferredLanguageCode',
];

const TRANSACTION = ['Reference1', 'Reference2', 'Reference3', 'Reference4', 'Reference5'];

const SHIPMENT = [
  'Reference1', 'Reference2', 'Reference3', 'Shipper', 'Consignee', 'ThirdParty',
  'ShippingDateTime', 'DueDate', 'Comments', 'PickupLocation',
  'OperationsInstructions', 'AccountingInstrcutions', 'Details', 'Attachments',
  'ForeignHAWB', 'TransportType_x0020_', 'PickupGUID', 'Number',
  'ScheduledDelivery', 'IsLocalized',
];

const SHIPMENT_DETAILS = [
  'Dimensions', 'ActualWeight', 'ChargeableWeight', 'DescriptionOfGoods',
  'GoodsOriginCountry', 'NumberOfPieces', 'ProductGroup', 'ProductType',
  'PaymentType', 'PaymentOptions', 'CustomsValueAmount', 'CashOnDeliveryAmount',
  'InsuranceAmount', 'CashAdditionalAmount', 'CashAdditionalAmountDescription',
  'CollectAmount', 'Services', 'Items', 'DeliveryInstructions',
  'AdditionalProperties', 'ContainsDangerousGoods', 'PieceDimensions', 'IsTrue',
];

const PICKUP = [
  'PickupAddress', 'PickupContact', 'PickupLocation', 'PickupDate', 'ReadyTime',
  'LastPickupTime', 'ClosingTime', 'Comments', 'Reference1', 'Reference2',
  'Vehicle', 'Shipments', 'PickupItems', 'Status', 'ExistingShipments',
  'Branch', 'RouteCode', 'Dispatcher',
];

const PICKUP_ITEM = [
  'ProductGroup', 'ProductType', 'NumberOfShipments', 'PackageType', 'Payment',
  'ShipmentWeight', 'ShipmentVolume', 'NumberOfPieces', 'CashAmount',
  'ExtraCharges', 'ShipmentDimensions', 'Comments',
];

const UNIT_VALUE = ['Unit', 'Value'];
const LABEL_INFO = ['ReportID', 'ReportType'];

/** Values that must be .NET epoch syntax wherever they appear. */
const DATE_MEMBERS = new Set([
  'ShippingDateTime', 'DueDate', 'PickupDate', 'ReadyTime', 'LastPickupTime',
  'ClosingTime', 'ScheduledDelivery',
]);
const DOT_NET_DATE = /^\/Date\(-?\d+\)\/$/;

// ── Validation ──────────────────────────────────────────────────────────────

class ContractError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ContractError';
  }
}

/**
 * Presence, not truthiness: `null`, `''` and `0` all satisfy WCF. Only an
 * absent key fails, which is exactly the distinction that produced an
 * un-actionable bare 400 the first time around.
 */
function members(obj, spec, path, missing) {
  if (obj === undefined || obj === null) {
    missing.push(path);
    return;
  }
  for (const key of spec) {
    if (!Object.prototype.hasOwnProperty.call(obj, key)) missing.push(`${path}.${key}`);
  }
}

function checkDates(obj, path, bad) {
  if (obj === null || typeof obj !== 'object') return;
  for (const [key, value] of Object.entries(obj)) {
    const here = `${path}.${key}`;
    if (DATE_MEMBERS.has(key)) {
      // ScheduledDelivery is legitimately null; a *string* must be epoch form.
      if (typeof value === 'string' && !DOT_NET_DATE.test(value)) bad.push([here, value]);
      continue;
    }
    if (Array.isArray(value)) value.forEach((v, i) => checkDates(v, `${here}[${i}]`, bad));
    else if (typeof value === 'object') checkDates(value, here, bad);
  }
}

function checkParty(party, path, missing) {
  members(party, PARTY, path, missing);
  if (!party) return;
  members(party.PartyAddress, ADDRESS, `${path}.PartyAddress`, missing);
  members(party.Contact, CONTACT, `${path}.Contact`, missing);
}

function validateEnvelope(body, operation) {
  const missing = [];
  members(body.ClientInfo, CLIENT_INFO, 'ClientInfo', missing);
  members(body.Transaction, TRANSACTION, 'Transaction', missing);

  if (operation === 'CreateShipments') {
    members(body.LabelInfo, LABEL_INFO, 'LabelInfo', missing);
    const shipments = body.Shipments;
    if (!Array.isArray(shipments) || shipments.length === 0) {
      missing.push('Shipments');
    } else {
      shipments.forEach((s, i) => {
        const at = `Shipments[${i}]`;
        members(s, SHIPMENT, at, missing);
        if (!s) return;
        checkParty(s.Shipper, `${at}.Shipper`, missing);
        checkParty(s.Consignee, `${at}.Consignee`, missing);
        members(s.Details, SHIPMENT_DETAILS, `${at}.Details`, missing);
        if (s.Details) {
          members(s.Details.ActualWeight, UNIT_VALUE, `${at}.Details.ActualWeight`, missing);
        }
      });
    }
  }

  if (operation === 'CreatePickup') {
    const p = body.Pickup;
    members(p, PICKUP, 'Pickup', missing);
    if (p) {
      members(p.PickupAddress, ADDRESS, 'Pickup.PickupAddress', missing);
      members(p.PickupContact, CONTACT, 'Pickup.PickupContact', missing);
      const items = p.PickupItems;
      if (!Array.isArray(items) || items.length === 0) missing.push('Pickup.PickupItems');
      else
        items.forEach((it, i) => {
          const at = `Pickup.PickupItems[${i}]`;
          members(it, PICKUP_ITEM, at, missing);
          if (!it) return;
          members(it.ShipmentWeight, UNIT_VALUE, `${at}.ShipmentWeight`, missing);
          members(it.ShipmentVolume, UNIT_VALUE, `${at}.ShipmentVolume`, missing);
        });
    }
  }

  if (operation === 'PrintLabel') {
    for (const key of ['ShipmentNumber', 'ProductGroup', 'OriginEntity']) {
      if (!Object.prototype.hasOwnProperty.call(body, key)) missing.push(key);
    }
    members(body.LabelInfo, LABEL_INFO, 'LabelInfo', missing);
  }

  if (missing.length > 0) {
    const names = missing.map((m) => m.split('.').pop()).join(', ');
    throw new ContractError(
      'The data contract type cannot be deserialized because the required data ' +
        `members '${names}' were not found. [${missing.join(' | ')}]`,
    );
  }

  const bad = [];
  checkDates(body, '$', bad);
  if (bad.length > 0) {
    const [where, value] = bad[0];
    throw new ContractError(
      `DateTime content '${value}' does not start with '/Date(' and end with ')/' ` +
        `as required. [${where}]`,
    );
  }
}

// ── Aramex-shaped responses ─────────────────────────────────────────────────

const notification = (Code, Message) => ({ Code, Message });

const errorEnvelope = (transaction, ...notes) => ({
  Transaction: transaction ?? null,
  Notifications: notes,
  HasErrors: true,
});

/**
 * ERR01 is a bad username/password, ERR02 a bad account number/PIN. Kept
 * distinct so `codeFor`'s mapping to ARAMEX_INVALID_CREDENTIALS vs
 * ARAMEX_INVALID_ACCOUNT — and the translated strings behind them — are
 * reachable from a test.
 */
function credentialError(ci) {
  if (ci.UserName !== EXPECTED.UserName || ci.Password !== EXPECTED.Password) {
    return notification('ERR01', 'ClientInfo - Invalid username or password');
  }
  if (ci.AccountNumber !== EXPECTED.AccountNumber || ci.AccountPin !== EXPECTED.AccountPin) {
    return notification('ERR02', 'ClientInfo - Invalid account number or PIN');
  }
  return null;
}

// ── Label PDF ───────────────────────────────────────────────────────────────

/**
 * A real, structurally valid single-page PDF — pdf-lib parses these for the
 * bulk "Print labels" merge, so a placeholder blob would pass the carrier call
 * and then fail at merge time with LABEL_UNREADABLE.
 */
function buildLabelPdf(awb) {
  const text =
    `BT /F1 14 Tf 24 360 Td (AWB ${awb}) Tj ET\n` +
    'BT /F1 8 Tf 24 340 Td (MNADHEM STUB LABEL - NOT A REAL SHIPMENT) Tj ET';

  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 288 432] ' +
      '/Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(text)} >>\nstream\n${text}\nendstream`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });

  const xrefAt = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) pdf += `${String(off).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\n`;
  pdf += `startxref\n${xrefAt}\n%%EOF\n`;

  return Buffer.from(pdf, 'latin1');
}

// ── State ───────────────────────────────────────────────────────────────────

/** Aramex waybills are 10 digits; the range is cosmetic but keeps logs readable. */
let nextAwb = 3100000001;
const issued = new Map(); // awb -> { reference, pdf }

// ── Server ──────────────────────────────────────────────────────────────────

const log = (...args) => console.log('[aramex-stub]', ...args);

function send(res, status, body, contentType = 'application/json') {
  const payload = typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': contentType,
    'Content-Length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

/** WCF answers a malformed contract with an HTML page, not a JSON envelope. */
function sendWcfError(res, message) {
  log('400 contract —', message);
  send(
    res,
    400,
    '<html><head><title>Request Error</title></head><body><div id="content">' +
      '<p class="heading1">Request Error</p><p>The server encountered an error ' +
      `processing the request. The exception message is '${message}'. See server ` +
      'logs for more details.</p></div></body></html>',
    'text/html',
  );
}

function handleCreateShipments(body, res) {
  const shipment = body.Shipments[0];
  const awb = String(nextAwb++);
  const pdf = buildLabelPdf(awb);
  issued.set(awb, { reference: shipment.Reference1, pdf });

  const label =
    LABEL_MODE === 'url'
      ? { LabelURL: `http://${HOST}:${PORT}/labels/${awb}.pdf`, LabelFileContents: null }
      : { LabelURL: null, LabelFileContents: pdf.toString('base64') };

  log(`CreateShipments — ${shipment.Reference1} -> AWB ${awb} (label: ${LABEL_MODE})`);

  send(res, 200, {
    Transaction: body.Transaction,
    Notifications: [],
    HasErrors: false,
    Shipments: [
      {
        // Per-shipment error flags: a batch can partially fail, and the
        // provider re-checks at this level.
        Notifications: [],
        HasErrors: false,
        ID: awb,
        Reference1: shipment.Reference1,
        ForeignHAWB: shipment.ForeignHAWB,
        ShipmentLabel: label,
      },
    ],
  });
}

function handleCreatePickup(body, res) {
  const guid = `STUB-PICKUP-${Date.now().toString(36).toUpperCase()}`;
  const count = body.Pickup.PickupItems.reduce((n, i) => n + (i.NumberOfShipments ?? 0), 0);
  log(`CreatePickup — ${count} parcel(s) -> ${guid}`);

  send(res, 200, {
    Transaction: body.Transaction,
    Notifications: [],
    HasErrors: false,
    ProcessedPickup: { ID: '900001', GUID: guid, Reference1: body.Pickup.Reference1 },
  });
}

function handlePrintLabel(body, res) {
  const number = String(body.ShipmentNumber);

  // The connection probe: waybill '0' cannot exist, so ERR40 is the signal that
  // the credentials themselves were accepted. `testConnection` treats it as a pass.
  if (!issued.has(number)) {
    log(`PrintLabel — ${number} unknown, answering ERR40 (auth OK)`);
    return send(
      res,
      200,
      errorEnvelope(
        body.Transaction,
        notification('ERR40', `Shipment number ${number} does not exist`),
      ),
    );
  }

  const { pdf } = issued.get(number);
  log(`PrintLabel — ${number}`);
  send(res, 200, {
    Transaction: body.Transaction,
    Notifications: [],
    HasErrors: false,
    ShipmentNumber: number,
    ShipmentLabel:
      LABEL_MODE === 'url'
        ? { LabelURL: `http://${HOST}:${PORT}/labels/${number}.pdf`, LabelFileContents: null }
        : { LabelURL: null, LabelFileContents: pdf.toString('base64') },
  });
}

const OPERATIONS = {
  CreateShipments: handleCreateShipments,
  CreatePickup: handleCreatePickup,
  PrintLabel: handlePrintLabel,
};

const server = createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const operation = url.pathname.split('/').filter(Boolean).pop() ?? '';

  // Hosted labels, for the LabelURL branch of readLabel/fetchLabelPdf.
  if (req.method === 'GET' && url.pathname.startsWith('/labels/')) {
    const entry = issued.get(operation.replace(/\.pdf$/, ''));
    if (!entry) return send(res, 404, 'no such label', 'text/plain');
    res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Length': entry.pdf.length });
    return res.end(entry.pdf);
  }

  if (req.method !== 'POST' || !(operation in OPERATIONS)) {
    return send(res, 404, `No operation "${operation}"`, 'text/plain');
  }

  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    // Chaos modes cover the three transport failures the provider maps:
    // COURIER_UNREACHABLE, COURIER_API_ERROR and COURIER_BAD_RESPONSE.
    if (CHAOS === 'timeout') return log(`${operation} — chaos: hanging, never responding`);
    if (CHAOS === '500') return send(res, 500, 'Internal Server Error', 'text/plain');
    if (CHAOS === 'garbage') return send(res, 200, '<html>not json</html>', 'text/html');

    let body;
    try {
      body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      return sendWcfError(res, 'The input source is not correctly formatted.');
    }

    // Order matters: shape first (WCF deserializes before it authenticates),
    // then dates, then credentials. That ordering is what made ERR75 from the
    // live endpoint meaningful — it proved the payload had parsed.
    try {
      validateEnvelope(body, operation);
    } catch (err) {
      if (err instanceof ContractError) return sendWcfError(res, err.message);
      throw err;
    }

    const badCreds = credentialError(body.ClientInfo);
    if (badCreds) {
      log(`${operation} — rejected: ${badCreds.Code}`);
      return send(res, 200, errorEnvelope(body.Transaction, badCreds));
    }

    OPERATIONS[operation](body, res);
  });
});

server.listen(PORT, HOST, () => {
  log(`listening on http://${HOST}:${PORT}`);
  log(`point the API at it:  ARAMEX_BASE_URL=http://${HOST}:${PORT}`);
  log(`accepts  ${EXPECTED.UserName} / account ${EXPECTED.AccountNumber}`);
  log(`label mode: ${LABEL_MODE}${CHAOS === 'none' ? '' : `  chaos: ${CHAOS}`}`);
});
