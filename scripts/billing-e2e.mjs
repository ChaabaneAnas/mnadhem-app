/**
 * End-to-end run of prepaid subscriptions: declaring a payment, an admin
 * confirming or rejecting it, cash, and the read-only lock after the grace
 * period, and the console's own sign-in: the platform-admin command, the
 * authenticator code and the pass. Needs a running, built API:
 *
 *   npm run test:billing
 */
import { execFile } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { promisify } from 'node:util';
import pkg from '@mnadhem/database';
import { API, api, check, createFixtureStore, ensureUser, eq, finish, section } from './e2e-lib.mjs';

const { prisma, addMonths } = pkg;

const SLUG = 'billing-e2e';
const ADMIN = 'e2e-billing-admin';
const DAY = 86_400_000;

const store = await createFixtureStore(SLUG);
await ensureUser(ADMIN);

const me = { workspaceId: store.workspaceId, storeId: store.id };
// The admin has no workspace: the console must not need one.
let pass = '';
const asAdmin = (method, path, body) => api(method, path, body, {}, ADMIN, pass ? { 'x-admin-pass': pass } : {});

// Not the sync version: it blocks this process past the API's keep-alive, and the next request is reset.
const platformAdmin = async (action) =>
  (await promisify(execFile)(process.execPath, ['apps/api/dist/platform-admin.js', action, `${ADMIN}@mnadhem.local`])).stdout;
/** Grants and reads the key off the output, as a person would. */
const grant = async () => {
  const key = (await platformAdmin('grant')).match(/Key:\s+([A-Z2-7 ]+)/)[1].replace(/\s/g, '');
  const bits = [...key].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  return Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
};
/** What the authenticator app shows; `ahead` 30-second steps from now. */
const codeOf = (secret, ahead = 0) => {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + ahead));
  const mac = createHmac('sha1', secret).update(counter).digest();
  return String((mac.readUInt32BE(mac[19] & 15) & 0x7fffffff) % 1_000_000).padStart(6, '0');
};
const sendCode = (code) => asAdmin('POST', '/admin/verify-code', { code });

section('Only the command and an authenticator code open the console');
{
  await prisma.user.update({ where: { id: ADMIN }, data: { isPlatformAdmin: false } });
  eq('not an admin before the command', (await asAdmin('GET', '/admin/me')).status, 403);
  await prisma.user.update({ where: { id: ADMIN }, data: { isPlatformAdmin: true } });
  await prisma.adminTotp.deleteMany({ where: { userId: ADMIN } });
  eq('the flag without a key is not enough', (await asAdmin('GET', '/admin/me')).body?.code, 'INSUFFICIENT_PERMISSIONS');

  let secret = await grant();
  eq('a code is asked for first', (await asAdmin('GET', '/admin/me')).body?.code, 'ADMIN_CODE_REQUIRED');
  eq('a merchant cannot send a code', (await api('POST', '/admin/verify-code', { code: codeOf(secret) }, me)).body?.code, 'INSUFFICIENT_PERMISSIONS');
  eq('a wrong code is refused', (await sendCode('abcdef')).body?.code, 'ADMIN_CODE_INVALID');
  const code = codeOf(secret);
  const twice = await Promise.all([sendCode(code), sendCode(code)]);
  eq('the same code sent twice at once works once', twice.filter((r) => r.status === 201).length, 1);
  pass = twice.find((r) => r.status === 201)?.body?.pass;
  eq('the pass opens the console', (await asAdmin('GET', '/admin/me')).status, 200);
  eq('the pass is not a login token', (await fetch(`${API}/billing`, { headers: { Authorization: `Bearer ${pass}` } })).status, 401);
  eq('the pass does not work for someone else', (await api('GET', '/admin/me', undefined, me, undefined, { 'x-admin-pass': pass })).status, 403);

  secret = await grant();
  eq('a new key ends the old pass', (await asAdmin('GET', '/admin/me')).body?.code, 'ADMIN_CODE_REQUIRED');
  const wrong = [];
  for (let i = 0; i < 5; i += 1) wrong.push((await sendCode('abcdef')).body?.code);
  eq('the fifth wrong code locks', wrong.join(), 'ADMIN_CODE_INVALID,ADMIN_CODE_INVALID,ADMIN_CODE_INVALID,ADMIN_CODE_INVALID,ADMIN_CODE_LOCKED');
  eq('locked even for the right code', (await sendCode(codeOf(secret))).status, 429);
  await prisma.adminTotp.update({ where: { userId: ADMIN }, data: { lockedUntil: new Date(Date.now() - 1000) } });
  pass = (await sendCode(codeOf(secret))).body?.pass;
  eq('open again once the lock is over', (await asAdmin('GET', '/admin/me')).status, 200);
}
const paidUntil = async () =>
  (await prisma.workspace.findUnique({ where: { id: store.workspaceId } })).paidUntil.getTime();
const setPaidUntil = (ms) => prisma.workspace.update({ where: { id: store.workspaceId }, data: { paidUntil: new Date(ms) } });
const near = (a, b) => Math.abs(a - b) < 60_000;
const plusMonths = (ms, n) => addMonths(new Date(ms), n).getTime();

// Prices come from the live price list, which the console can change at any time.
const livePrices = (await api('GET', '/billing', undefined, me)).body.prices;
const priceOf = (plan, months) => livePrices.find((p) => p.plan === plan).periods.find((p) => p.months === months).amountMillimes;
const PRO_MONTH = priceOf('PRO', 1);
const PRO_YEAR = priceOf('PRO', 12);
const NEW_PRO_MONTH = PRO_MONTH + 10_000;
const declare = (body) => api('POST', '/billing/payments', body, me);

section('A new workspace starts on a 14-day trial');
{
  const res = await api('GET', '/billing', undefined, me);
  eq('billing answered', res.status, 200);
  eq('starter plan', res.body?.plan, 'STARTER');
  eq('active', res.body?.state, 'ACTIVE');
  eq('14 days left', res.body?.daysLeft, 14);
  const pro12 = res.body?.prices.find((p) => p.plan === 'PRO')?.periods.find((p) => p.months === 12);
  check('PRO for 12 months is at most 12 single months', pro12?.amountMillimes > 0 && pro12.amountMillimes <= 12 * PRO_MONTH);
}

section('Declaring a transfer waits for review, one at a time');
let pending;
{
  eq('a 2-month period is refused', (await declare({ plan: 'PRO', months: 2, method: 'BANK_TRANSFER', reference: 'VIR-1', amountMillimes: PRO_MONTH * 2 })).status, 400);
  eq('cash cannot be declared by the merchant', (await declare({ plan: 'PRO', months: 1, method: 'CASH', reference: 'x123', amountMillimes: PRO_MONTH })).status, 400);
  eq('a total other than the current price is refused', (await declare({ plan: 'PRO', months: 12, method: 'D17', reference: 'D17-1', amountMillimes: PRO_YEAR - 1000 })).body?.code, 'PRICE_CHANGED');
  const res = await declare({ plan: 'PRO', months: 12, method: 'BANK_TRANSFER', reference: '  VIR-2026-001 ', amountMillimes: PRO_YEAR });
  eq('declared', res.status, 201);
  pending = res.body;
  eq('pending', pending?.status, 'PENDING');
  eq('amount from the price list', pending?.amountMillimes, PRO_YEAR);
  eq('reference trimmed', pending?.reference, 'VIR-2026-001');
  eq('a second one is refused', (await declare({ plan: 'PRO', months: 1, method: 'D17', reference: 'D17-9', amountMillimes: PRO_MONTH })).body?.code, 'PAYMENT_ALREADY_PENDING');
}

section('Only platform admins review payments');
{
  eq('merchant cannot list', (await api('GET', '/admin/payments', undefined, me)).status, 403);
  eq('merchant cannot confirm', (await api('POST', `/admin/payments/${pending.id}/confirm`, undefined, me)).status, 403);
  const list = await asAdmin('GET', '/admin/payments');
  eq('admin lists', list.status, 200);
  const listed = list.body?.find((p) => p.id === pending.id);
  check('the pending payment is listed', Boolean(listed));
  check('with the end date confirming will give', near(Date.parse(listed?.paidUntilAfter), plusMonths(await paidUntil(), 12)));
}

section('Confirming extends from the end of the paid time, exactly once');
{
  const before = await paidUntil();
  const [a, b] = await Promise.all([
    asAdmin('POST', `/admin/payments/${pending.id}/confirm`),
    asAdmin('POST', `/admin/payments/${pending.id}/confirm`),
  ]);
  eq('one of two confirms succeeds', [a.status, b.status].filter((s) => s === 201).length, 1);
  check('the other is told it was reviewed', [a.body?.code, b.body?.code].includes('PAYMENT_NOT_PENDING'));
  check('paid until moved 12 months on', near(await paidUntil(), plusMonths(before, 12)));
  const res = await api('GET', '/billing', undefined, me);
  eq('plan is now PRO', res.body?.plan, 'PRO');
  eq('history shows it confirmed', res.body?.payments[0]?.status, 'CONFIRMED');
}

section('Rejecting changes nothing');
{
  const other = { plan: 'UNLIMITED', months: 1 };
  eq('another plan waits while paid time is left', (await declare({ ...other, method: 'D17', reference: 'D17-UP', amountMillimes: priceOf('UNLIMITED', 1) })).body?.code, 'PLAN_CHANGE_TOO_EARLY');
  eq('for cash too', (await asAdmin('POST', `/admin/workspaces/${store.workspaceId}/payments`, other)).body?.code, 'PLAN_CHANGE_TOO_EARLY');
  const shown = (await api('GET', '/billing', undefined, me)).body;
  eq('only the current plan is offered', shown?.prices.map((p) => p.plan).join(), 'PRO');
  eq('and the page is told why', shown?.planLocked, true);
  // Declared before the paid time existed, reviewed after.
  const stale = await prisma.subscriptionPayment.create({
    data: { workspaceId: store.workspaceId, plan: 'STARTER', months: 1, amountMillimes: 1000, method: 'D17', reference: 'D17-STALE', declaredById: ADMIN },
  });
  eq('confirming an old payment cannot switch the plan', (await asAdmin('POST', `/admin/payments/${stale.id}/confirm`)).body?.code, 'PLAN_CHANGE_TOO_EARLY');
  eq('it still waits for review', (await prisma.subscriptionPayment.findUnique({ where: { id: stale.id } })).status, 'PENDING');
  await prisma.subscriptionPayment.delete({ where: { id: stale.id } });
  const declared = await declare({ plan: 'PRO', months: 1, method: 'D17', reference: 'D17-404', amountMillimes: PRO_MONTH });
  const before = await paidUntil();
  const res = await asAdmin('POST', `/admin/payments/${declared.body?.id}/reject`);
  eq('rejected', res.body?.status, 'REJECTED');
  eq('paid until unchanged', await paidUntil(), before);
  eq('plan unchanged', (await api('GET', '/billing', undefined, me)).body?.plan, 'PRO');
}

section('Within the grace period everything still works');
{
  await setPaidUntil(Date.now() - 3 * DAY);
  eq('state is GRACE', (await api('GET', '/billing', undefined, me)).body?.state, 'GRACE');
  eq('a product can still be added', (await api('POST', '/products', { name: 'Grace' }, me)).status, 201);
}

section('After the grace period the account is read-only, billing aside');
{
  await setPaidUntil(Date.now() - 8 * DAY);
  eq('state is READ_ONLY', (await api('GET', '/billing', undefined, me)).body?.state, 'READ_ONLY');
  const write = await api('POST', '/products', { name: 'Blocked' }, me);
  eq('writes refused with 402', write.status, 402);
  eq('coded SUBSCRIPTION_EXPIRED', write.body?.code, 'SUBSCRIPTION_EXPIRED');
  eq('reads still work', (await api('GET', '/products', undefined, me)).status, 200);
  eq('a payment can still be declared', (await declare({ plan: 'STARTER', months: 1, method: 'D17', reference: 'D17-LATE', amountMillimes: priceOf('STARTER', 1) })).status, 201);
}

section('Cash on an expired account counts from today');
{
  await prisma.subscriptionPayment.deleteMany({ where: { workspaceId: store.workspaceId, status: 'PENDING' } });
  const search = await asAdmin('GET', `/admin/subscriptions?q=${SLUG}&view=readonly`);
  check('admin finds the workspace among read-only ones', search.body?.rows?.some((w) => w.id === store.workspaceId));
  const res = await asAdmin('POST', `/admin/workspaces/${store.workspaceId}/payments`, { plan: 'STARTER', months: 3 });
  eq('recorded', res.status, 201);
  eq('confirmed at once', res.body?.payments[0]?.status, 'CONFIRMED');
  eq('method cash', res.body?.payments[0]?.method, 'CASH');
  check('paid until is 3 months from now', near(await paidUntil(), plusMonths(Date.now(), 3)));
  eq('writes work again', (await api('POST', '/products', { name: 'Back' }, me)).status, 201);
  eq('unknown workspace', (await asAdmin('POST', '/admin/workspaces/nope/payments', { plan: 'STARTER', months: 1 })).status, 404);
}

section('Changes without a payment are kept, and audited with a reason');
{
  eq('a reason is required', (await asAdmin('POST', `/admin/workspaces/${store.workspaceId}/extend`, { days: 5, reason: '' })).body?.code, 'REASON_REQUIRED');
  const before = await paidUntil();
  const ext = await asAdmin('POST', `/admin/workspaces/${store.workspaceId}/extend`, { days: 5, reason: 'Late transfer, bank holiday' });
  eq('extended', ext.status, 201);
  check('5 days added', near(await paidUntil(), before + 5 * DAY));
  const daysOff = (days) => asAdmin('POST', `/admin/workspaces/${store.workspaceId}/extend`, { days, reason: 'Given by mistake' });
  eq('days taken back', (await daysOff(-5)).status, 201);
  check('back where it was', near(await paidUntil(), before));
  eq('zero days is refused', (await daysOff(0)).status, 400);
  await setPaidUntil(Date.now() - 20 * DAY);
  await daysOff(-5);
  check('taking days from an ended subscription never extends it', near(await paidUntil(), Date.now() - 25 * DAY));
  await setPaidUntil(before);
  eq('plan changed', (await asAdmin('POST', `/admin/workspaces/${store.workspaceId}/plan`, { plan: 'UNLIMITED', reason: 'Trying the big plan' })).body?.plan, 'UNLIMITED');
  eq('note saved', (await asAdmin('PUT', `/admin/workspaces/${store.workspaceId}/note`, { note: 'Prefers a call after 6 pm' })).body?.adminNote, 'Prefers a call after 6 pm');
  const log = await asAdmin('GET', `/admin/audit?workspaceId=${store.workspaceId}`);
  const actions = (log.body ?? []).map((a) => a.action);
  for (const a of ['PAYMENT_CONFIRMED', 'PAYMENT_REJECTED', 'CASH_RECORDED', 'DAYS_EXTENDED', 'PLAN_CHANGED', 'NOTE_SAVED'])
    check(`audit has ${a}`, actions.includes(a));
  eq('the reason is kept', log.body?.findLast((a) => a.action === 'DAYS_EXTENDED')?.reason, 'Late transfer, bank holiday');
  eq('merchant cannot read the audit log', (await api('GET', '/admin/audit', undefined, me)).status, 403);
}

section('A custom price covers the current plan only, and ends with it');
{
  const before = await paidUntil();
  await setPaidUntil(Date.now() + 2 * DAY); // the last days: every plan is offered
  const priced = async (plan, months) =>
    (await api('GET', '/billing', undefined, me)).body?.prices.find((p) => p.plan === plan)?.periods.find((p) => p.months === months)?.amountMillimes;
  await asAdmin('POST', `/admin/workspaces/${store.workspaceId}/custom-price`, { monthlyMillimes: 60_000, reason: 'Launch partner' });
  eq('1 month at the custom price', await priced('UNLIMITED', 1), 60_000);
  eq('12 months keeps the period discount', await priced('UNLIMITED', 12), 576_000);
  eq('other plans keep their price', await priced('PRO', 1), PRO_MONTH);
  const changePlan = (plan) => asAdmin('POST', `/admin/workspaces/${store.workspaceId}/plan`, { plan, reason: 'Trying plans' });
  eq('same plan keeps it', (await changePlan('UNLIMITED')).body?.customMonthlyMillimes, 60_000);
  eq('another plan ends it', (await changePlan('PRO')).body?.customMonthlyMillimes, null);
  await asAdmin('POST', `/admin/workspaces/${store.workspaceId}/custom-price`, { monthlyMillimes: 60_000, reason: 'Launch partner' });
  eq('paying for another plan ends it too', (await asAdmin('POST', `/admin/workspaces/${store.workspaceId}/payments`, { plan: 'UNLIMITED', months: 1 })).body?.customMonthlyMillimes, null);
  await setPaidUntil(before);
}

section('Subscriptions list and overview');
{
  const res = await asAdmin('GET', `/admin/subscriptions?q=${SLUG}`);
  eq('listed', res.status, 200);
  const row = res.body?.rows.find((r) => r.id === store.workspaceId);
  check('the workspace is found by slug', Boolean(row));
  eq('lifecycle active', row?.lifecycle, 'ACTIVE');
  check('lifetime counts confirmed payments', row?.lifetimeMillimes >= PRO_YEAR + priceOf('STARTER', 3));
  check('counts per view', typeof res.body?.counts?.trial === 'number');
  eq('merchant cannot list', (await api('GET', '/admin/subscriptions', undefined, me)).status, 403);
  const detail = await asAdmin('GET', `/admin/workspaces/${store.workspaceId}`);
  eq('detail', detail.status, 200);
  check('detail has payments and actions', detail.body?.payments.length >= 3 && detail.body?.adminActions.length >= 3);
  const ov = await asAdmin('GET', '/admin/overview');
  eq('overview', ov.status, 200);
  check('collected this month includes ours', ov.body?.collectedMillimes >= PRO_YEAR);
}

section('A new price list applies to new payments only: paid and declared time keeps its price');
const created = [];
const draftBefore = await prisma.priceList.findFirst({ where: { effectiveFrom: null } });
if (draftBefore) {
  console.log('  skip  a draft price list already exists; not touching it');
} else {
  const live = await asAdmin('GET', '/admin/pricing');
  const current = live.body?.find((v) => v.status === 'LIVE');
  check('a live version exists', Boolean(current));
  await prisma.subscriptionPayment.deleteMany({ where: { workspaceId: store.workspaceId, status: 'PENDING' } });
  // In its last days, so moving to another plan is open.
  await setPaidUntil(Date.now() + 2 * DAY);
  const old = await declare({ plan: 'PRO', months: 1, method: 'D17', reference: 'D17-OLD', amountMillimes: PRO_MONTH });
  eq('declared at the old price', old.body?.amountMillimes, PRO_MONTH);

  const draft = {
    plans: current.plans.map((p) => (p.plan === 'PRO' ? { ...p, monthlyMillimes: NEW_PRO_MONTH } : p.plan === 'UNLIMITED' ? { ...p, visible: false } : p)),
    periods: current.periods,
    trialDays: current.trialDays,
    graceDays: current.graceDays,
    warnDays: current.warnDays,
  };
  eq('a plan given twice is refused', (await asAdmin('PUT', '/admin/pricing/draft', { ...draft, plans: [draft.plans[0], draft.plans[0], draft.plans[2]] })).body?.code, 'PRICE_LIST_PLANS_INVALID');
  const saved = await asAdmin('PUT', '/admin/pricing/draft', draft);
  eq('draft saved', saved.status, 200);
  created.push(saved.body?.id);
  eq('a past date is refused', (await asAdmin('POST', '/admin/pricing/draft/schedule', { effectiveFrom: new Date(Date.now() - DAY).toISOString() })).body?.code, 'PRICE_LIST_DATE_PAST');
  eq('scheduled now', (await asAdmin('POST', '/admin/pricing/draft/schedule', { effectiveFrom: new Date().toISOString(), reason: 'e2e' })).status, 201);

  eq('the merchant now sees the new price', (await api('GET', '/billing', undefined, me)).body?.prices.find((p) => p.plan === 'PRO')?.periods.find((p) => p.months === 1)?.amountMillimes, NEW_PRO_MONTH);
  // The store is on UNLIMITED, which this version hides.
  const offered = async () => (await api('GET', '/billing', undefined, me)).body?.prices.map((p) => p.plan).join();
  eq('a hidden plan is not offered in the last days', await offered(), 'STARTER,PRO');
  await setPaidUntil(Date.now() + 60 * DAY);
  eq('with paid time left, its customers can still renew it', await offered(), 'UNLIMITED');
  await prisma.subscriptionPayment.update({ where: { id: old.body.id }, data: { status: 'REJECTED' } });
  const renewed = await declare({ plan: 'UNLIMITED', months: 1, method: 'D17', reference: 'D17-HIDDEN', amountMillimes: priceOf('UNLIMITED', 1) });
  eq('and the payment is accepted', renewed.status, 201);
  await prisma.subscriptionPayment.delete({ where: { id: renewed.body.id } });
  await prisma.subscriptionPayment.update({ where: { id: old.body.id }, data: { status: 'PENDING' } });
  await setPaidUntil(Date.now() + 2 * DAY);
  const confirmed = await asAdmin('POST', `/admin/payments/${old.body?.id}/confirm`);
  eq('the payment declared before keeps its price', confirmed.body?.amountMillimes, PRO_MONTH);
  eq('the old total is refused now', (await declare({ plan: 'PRO', months: 1, method: 'D17', reference: 'D17-NEW', amountMillimes: PRO_MONTH })).body?.code, 'PRICE_CHANGED');
  const fresh = await declare({ plan: 'PRO', months: 1, method: 'D17', reference: 'D17-NEW', amountMillimes: NEW_PRO_MONTH });
  eq('a new payment uses the new price', fresh.body?.amountMillimes, NEW_PRO_MONTH);

  // Put the prices back as they were, then remove what the test made.
  await prisma.subscriptionPayment.deleteMany({ where: { workspaceId: store.workspaceId } });
  await prisma.priceList.deleteMany({ where: { id: { in: created } } });
  await prisma.adminAction.deleteMany({ where: { action: { startsWith: 'PRICE_LIST_' }, detail: { path: ['version'], equals: saved.body?.version } } });
  const backTo = await prisma.priceList.findFirst({ where: { effectiveFrom: { lte: new Date() } }, orderBy: { effectiveFrom: 'desc' } });
  eq('the earlier version is live again', backTo?.id, current.id);
}

section('Revoking shuts the admin out at once');
await platformAdmin('revoke');
eq('the pass no longer works', (await asAdmin('GET', '/admin/me')).body?.code, 'INSUFFICIENT_PERMISSIONS');

finish();
await prisma.adminAction.deleteMany({ where: { workspaceId: store.workspaceId } });
await prisma.$disconnect();
