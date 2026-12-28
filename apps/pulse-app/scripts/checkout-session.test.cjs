const assert = require('node:assert/strict');
const { test } = require('node:test');
const { webcrypto } = require('node:crypto');
const { deferred, hooks, modules, settle } = require('./helpers/qaHarness.cjs');

const billing = {
  type: 'individual', name: 'First Buyer', address: 'Test Street 1',
  city: 'Cluj-Napoca', county: 'Cluj', sector: '', country: 'Romania',
  taxId: '', registrationNumber: '',
};
const event = {
  id: 'event', organizerId: 'organizer', endTime: '2099-01-01T00:00:00Z',
  startTime: '2098-12-31T20:00:00Z', ticketTypes: [{ id: 'tier', priceRon: 50 }],
};
class ApiError extends Error {
  constructor(status, title, data) {
    super(title);
    Object.assign(this, { status, title, data });
  }
}

async function checkout({ purchase = async () => ({}), saveBilling = async value => value,
  refreshEvent = async () => event, withOuting = true } = {}) {
  const host = hooks();
  const navigation = [], writes = [], billingWrites = [], notices = [], recovery = [], refreshes = [];
  const account = id => ({ properties: { id, username: id, email: `${id}@example.test` } });
  let user = account('first');
  let token = 'first-session';
  let open = true;
  const getToken = () => token;
  const translate = key => key;
  const motionValue = { set() {} };
  const { useTicketCheckout } = modules({
    react: { ...host.react, useLayoutEffect: host.react.useEffect },
    'react-dom': { flushSync: run => run() },
    'react-i18next': { useTranslation: () => ({ t: translate, i18n: { language: 'en' } }) },
    'framer-motion': { useMotionValue: () => motionValue },
    '@capacitor/core': { Capacitor: { isNativePlatform: () => false } },
    sonner: { toast: { error: message => notices.push(message) } },
    '@packages/api-client/client': { ApiError, ApiClient: { instance: { post: async (path, options) => {
      writes.push({ path, ...options });
      return purchase();
    } } } },
    '@/core/DataProvider': { User: { getPublicEventById: refreshEvent } },
    '@/core/DataProviderContext': { useDataProvider: () => ({ user, getToken }) },
    '@/components/ui/useDrawerViewport': { useDrawerViewport: () => null },
    '@/lib/navigation/useBackLayer': { useBackLayer() {} },
    '@/features/events/useEventPromoCode': { useEventPromoCode: () => ({ code: '' }) },
    '@/features/checkout/TicketTypeSelector': { isTicketSelectionAvailable: () => true },
    '@/features/checkout/InvoiceDetailsFields': modules().load('@packages/app-core/checkout/invoiceDetails'),
    './savedBillingDetails': { readSavedBillingDetails: async () => null, saveBillingDetails: async value => {
      billingWrites.push(value);
      return saveBilling(value);
    } },
  }, {
    crypto: webcrypto,
    window: { addEventListener() {}, removeEventListener() {}, setTimeout: () => 1, clearTimeout() {},
      location: { assign: url => navigation.push(url) } },
    document: { addEventListener() {}, removeEventListener() {}, activeElement: null },
  }).load('features/checkout/useTicketCheckout.ts');
  const render = () => host.render(() => useTicketCheckout({
    open, event, quantities: { tier: 1 }, onQuantitiesChange() {}, onClose() {},
    outing: withOuting ? { decisionRound: 1, recipientIds: ['first'] } : undefined,
    onOutingRecovery: issue => recovery.push(issue), onEventRefresh: value => refreshes.push(value),
  }));
  render();
  await settle();
  const initial = render();
  initial.setInvoiceDetails(billing);
  initial.changeStep('billing');
  return {
    render, writes, billingWrites, notices, recovery, refreshes, navigation,
    unmount: () => host.unmount(), close: () => { open = false; render(); },
    switchAccount: () => { token = 'second-session'; user = account('second'); },
  };
}

test('a late successful checkout cannot open payment after the live session changes', async () => {
  const reply = deferred();
  const screen = await checkout({ purchase: () => reply.promise });
  const pending = screen.render().handleCheckout();
  assert.equal(screen.writes.length, 1);
  screen.switchAccount();
  reply.resolve({ checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_test_original' });
  await pending;
  assert.deepEqual(screen.navigation, []);
  screen.unmount();
});

test('a closed drawer does not display the prior purchase recovery', async () => {
  const reply = deferred();
  const screen = await checkout({ purchase: () => reply.promise });
  const pending = screen.render().handleCheckout();
  screen.close();
  reply.reject(new ApiError(409, 'OUTING_RECIPIENTS_CHANGED', { reason: 'pending_access' }));
  await pending;
  assert.deepEqual(screen.recovery, []);
  assert.deepEqual(screen.notices, []);
  screen.unmount();
});

test('outing conflicts return to recipient review without reloading the public sale', async () => {
  const screen = await checkout({
    purchase: async () => { throw new ApiError(409, 'CHECKOUT_PRICE_CHANGED'); },
  });
  await screen.render().handleCheckout();
  assert.equal(screen.recovery[0]?.kind, 'review_selection');
  assert.deepEqual(screen.refreshes, []);
  assert.deepEqual(screen.navigation, []);
  screen.unmount();
});

test('a direct sale conflict refresh returning after unmount does not publish its event or notice', async () => {
  const reply = deferred();
  const reading = deferred();
  const screen = await checkout({
    withOuting: false,
    purchase: async () => { throw new ApiError(409, 'CHECKOUT_PRICE_CHANGED'); },
    refreshEvent: () => { reading.resolve(); return reply.promise; },
  });
  const pending = screen.render().handleCheckout();
  await Promise.race([reading.promise, pending.then(() => assert.fail('Checkout returned without a refresh'))]);
  screen.unmount();
  reply.resolve(event);
  await pending;
  assert.deepEqual(screen.refreshes, []);
  assert.deepEqual(screen.notices, []);
});

test('a timed-out purchase retries the same request identity', async () => {
  const screen = await checkout({ purchase: async () => { throw new ApiError(408, 'Timeout'); } });
  await screen.render().handleCheckout();
  await screen.render().handleCheckout();
  assert.equal(screen.writes.length, 2);
  assert.ok(screen.writes[0].idempotencyKey);
  assert.equal(screen.writes[1].idempotencyKey, screen.writes[0].idempotencyKey);
  screen.unmount();
});

test('rapid Continue presses save billing once and the old account cannot advance the new one', async () => {
  const reply = deferred();
  const screen = await checkout({ saveBilling: () => reply.promise });
  screen.render().setRememberBilling(true);
  const step = screen.render();
  const pending = step.continueStep();
  const repeated = step.continueStep();
  assert.equal(screen.billingWrites.length, 1);
  screen.switchAccount();
  screen.render();
  reply.resolve(billing);
  await Promise.all([pending, repeated]);
  const current = screen.render();
  assert.equal(current.step, 'tickets');
  assert.equal(current.invoiceDetails.name, 'second');
  assert.equal(current.busy, false);
  screen.unmount();
});
