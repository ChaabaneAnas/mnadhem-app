/** Smoke test for scripts/aramex-stub.mjs — mirrors aramex.provider.ts payloads. */
import { PDFDocument } from 'pdf-lib';

const BASE = 'http://127.0.0.1:4010';
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { fail++; console.log(`  FAIL  ${name}${extra ? ` — ${extra}` : ''}`); }
};

const date = (d) => `/Date(${d.getTime()})/`;

const clientInfo = (over = {}) => ({
  UserName: 'stub@mnadhem.local', Password: 'stub-password', Version: 'v1',
  AccountNumber: '60000001', AccountPin: '112233', AccountEntity: 'TUN',
  AccountCountryCode: 'TN', Source: 24, PreferredLanguageCode: 'en', ...over,
});

const transaction = (r) => ({
  Reference1: r, Reference2: '', Reference3: '', Reference4: '', Reference5: '',
});

const address = () => ({
  Line1: '12 Rue de Tunis', Line2: '', Line3: '', City: 'Sousse',
  StateOrProvinceCode: '', PostCode: '4000', CountryCode: 'TN',
  Longitude: 0, Latitude: 0, BuildingNumber: '', BuildingName: '', Floor: '',
  Apartment: '', POBox: '', Description: '', AddressShortCode: '',
});

const contact = () => ({
  Department: '', PersonName: 'Test Merchant', Title: '', CompanyName: 'Test Store',
  PhoneNumber1: '20000000', PhoneNumber1Ext: '', PhoneNumber2: '',
  PhoneNumber2Ext: '', FaxNumber: '', CellPhone: '20000000',
  EmailAddress: 'shop@example.tn', Type: '',
});

const party = () => ({
  Reference1: '', Reference2: '', AccountNumber: '60000001',
  PartyAddress: address(), Contact: contact(),
});

const details = () => ({
  Dimensions: null, ActualWeight: { Unit: 'KG', Value: 0.5 }, ChargeableWeight: null,
  DescriptionOfGoods: '1x Red/M', GoodsOriginCountry: 'TN', NumberOfPieces: 1,
  ProductGroup: 'EXP', ProductType: 'PPX', PaymentType: 'P', PaymentOptions: '',
  CustomsValueAmount: null, CashOnDeliveryAmount: { CurrencyCode: 'TND', Value: 20 },
  InsuranceAmount: null, CashAdditionalAmount: null,
  CashAdditionalAmountDescription: '', CollectAmount: null, Services: 'CODS',
  Items: [], DeliveryInstructions: null, AdditionalProperties: [],
  ContainsDangerousGoods: false, PieceDimensions: [], IsTrue: false,
});

const shipment = () => ({
  Reference1: 'ORD-TEST-1', Reference2: '', Reference3: '',
  Shipper: party(), Consignee: party(), ThirdParty: null,
  ShippingDateTime: date(new Date()), DueDate: date(new Date()),
  Comments: '', PickupLocation: '', OperationsInstructions: '',
  AccountingInstrcutions: '', Details: details(), Attachments: [],
  ForeignHAWB: 'ORD-TEST-1', TransportType_x0020_: 0, PickupGUID: '',
  Number: '', ScheduledDelivery: null, IsLocalized: false,
});

const createShipments = (over = {}) => ({
  ClientInfo: clientInfo(), Transaction: transaction('ORD-TEST-1'),
  Shipments: [shipment()], LabelInfo: { ReportID: 9201, ReportType: 'URL' }, ...over,
});

async function post(op, body) {
  const res = await fetch(`${BASE}/${op}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: res.status, text: await res.text() };
}

console.log('\n1. Happy path — CreateShipments');
{
  const { status, text } = await post('CreateShipments', createShipments());
  ok('HTTP 200', status === 200, `got ${status}`);
  const body = JSON.parse(text);
  ok('HasErrors false', body.HasErrors === false);
  ok('waybill issued', /^\d{10}$/.test(body.Shipments?.[0]?.ID ?? ''), body.Shipments?.[0]?.ID);
  ok('Transaction echoed', body.Transaction?.Reference1 === 'ORD-TEST-1');
  const b64 = body.Shipments?.[0]?.ShipmentLabel?.LabelFileContents;
  ok('inline label present', typeof b64 === 'string' && b64.length > 0);
  try {
    const doc = await PDFDocument.load(Buffer.from(b64, 'base64'));
    ok('label parses in pdf-lib', doc.getPageCount() === 1, `pages=${doc.getPageCount()}`);
  } catch (e) { ok('label parses in pdf-lib', false, e.message); }
}

console.log('\n2. Adversarial — a missing contract member');
{
  const body = createShipments();
  delete body.Transaction.Reference5;
  const { status, text } = await post('CreateShipments', body);
  ok('HTTP 400', status === 400, `got ${status}`);
  ok('WCF HTML body', text.includes('Request Error'));
  ok('names the member', text.includes('Reference5'));
}

console.log('\n3. Adversarial — a missing deep member (Aramex misspelling)');
{
  const body = createShipments();
  delete body.Shipments[0].AccountingInstrcutions;
  const { status, text } = await post('CreateShipments', body);
  ok('HTTP 400', status === 400, `got ${status}`);
  ok('names AccountingInstrcutions', text.includes('AccountingInstrcutions'));
}

console.log('\n4. Adversarial — present-but-null must PASS');
{
  const body = createShipments();
  body.Shipments[0].ScheduledDelivery = null;
  body.Shipments[0].Details.Dimensions = null;
  const { status } = await post('CreateShipments', body);
  ok('HTTP 200 (null is present)', status === 200, `got ${status}`);
}

console.log('\n5. Adversarial — ISO-8601 date instead of /Date(ms)/');
{
  const body = createShipments();
  body.Shipments[0].ShippingDateTime = new Date().toISOString();
  const { status, text } = await post('CreateShipments', body);
  ok('HTTP 400', status === 400, `got ${status}`);
  ok('DateTime message', text.includes("does not start with '/Date('"));
}

console.log('\n6. Credentials — wrong password -> ERR01');
{
  const body = createShipments();
  body.ClientInfo.Password = 'wrong';
  const { status, text } = await post('CreateShipments', body);
  const b = JSON.parse(text);
  ok('HTTP 200 in-band error', status === 200);
  ok('HasErrors true', b.HasErrors === true);
  ok('ERR01', b.Notifications?.[0]?.Code === 'ERR01', b.Notifications?.[0]?.Code);
}

console.log('\n7. Credentials — wrong account PIN -> ERR02');
{
  const body = createShipments();
  body.ClientInfo.AccountPin = '000000';
  const { text } = await post('CreateShipments', body);
  ok('ERR02', JSON.parse(text).Notifications?.[0]?.Code === 'ERR02');
}

console.log('\n8. PrintLabel probe — waybill 0 -> ERR40 (auth OK)');
{
  const { status, text } = await post('PrintLabel', {
    ClientInfo: clientInfo(), Transaction: transaction('connection-test'),
    ShipmentNumber: '0', ProductGroup: 'EXP', OriginEntity: 'TUN',
    LabelInfo: { ReportID: 9201, ReportType: 'URL' },
  });
  const b = JSON.parse(text);
  ok('HTTP 200', status === 200);
  ok('ERR40', b.Notifications?.[0]?.Code === 'ERR40', b.Notifications?.[0]?.Code);
}

console.log('\n9. CreatePickup');
{
  const now = new Date();
  const { status, text } = await post('CreatePickup', {
    ClientInfo: clientInfo(), Transaction: transaction('pickup-1'),
    Pickup: {
      PickupAddress: address(), PickupContact: contact(), PickupLocation: '12 Rue de Tunis',
      PickupDate: date(now), ReadyTime: date(now), LastPickupTime: date(now),
      ClosingTime: date(now), Comments: '', Reference1: 'MNADHEM-1', Reference2: '',
      Vehicle: '', Shipments: [],
      PickupItems: [{
        ProductGroup: 'EXP', ProductType: 'PPX', NumberOfShipments: 2,
        PackageType: 'Box', Payment: 'P', ShipmentWeight: { Unit: 'KG', Value: 1 },
        ShipmentVolume: { Unit: 'Cm3', Value: 0 }, NumberOfPieces: 2,
        CashAmount: null, ExtraCharges: null, ShipmentDimensions: null, Comments: '',
      }],
      Status: 'Ready', ExistingShipments: [], Branch: '', RouteCode: '', Dispatcher: 0,
    },
    LabelInfo: null,
  });
  const b = JSON.parse(text);
  ok('HTTP 200', status === 200, `got ${status}`);
  ok('pickup GUID returned', typeof b.ProcessedPickup?.GUID === 'string', b.ProcessedPickup?.GUID);
}

console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail === 0 ? 0 : 1);
