import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from './route';

const mocks = vi.hoisted(() => ({
  event: vi.fn(), persist: vi.fn(), findDonation: vi.fn(), updateStatus: vi.fn(), capture: vi.fn(),
}));
vi.mock('stripe', () => ({ default: class {
  webhooks = { constructEvent: mocks.event };
} }));
vi.mock('@/lib/support-donations', () => ({ upsertSupportDonation: mocks.persist }));
vi.mock('@/lib/prisma', () => ({ prisma: { supportDonation: {
  findFirst: mocks.findDonation, updateMany: mocks.updateStatus,
} } }));
vi.mock('@/lib/with-request-context', () => ({ withRouteContext: (handler: unknown) => handler }));
vi.mock('@/lib/logger', () => ({ default: { info: vi.fn(), error: vi.fn(), warn: vi.fn() } }));
vi.mock('@/lib/observability/server', () => ({ captureServerEvent: mocks.capture }));

const request = () => new NextRequest('https://cerebro.example/api/support/webhook', {
  method: 'POST', body: 'signed-test-payload', headers: { 'stripe-signature': 'test-signature' },
});
function invoice(overrides: Record<string, unknown> = {}) {
  return {
    id: 'in_renewal', status: 'paid', billing_reason: 'subscription_cycle',
    amount_paid: 500, currency: 'eur', customer: 'cus_test', customer_email: null,
    parent: { subscription_details: { subscription: 'sub_test', metadata: {
      playerId: 'player-one', botUserId: 'account-one', discordId: 'discord-one',
    } } },
    ...overrides,
  };
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('STRIPE_SECRET_KEY', 'unit-test-key');
  vi.stubEnv('STRIPE_WEBHOOK_SECRET', 'unit-test-signing-secret');
  mocks.persist.mockResolvedValue({ id: 'recorded-donation' });
  mocks.updateStatus.mockResolvedValue({ count: 1 });
});
afterEach(() => vi.unstubAllEnvs());

describe('roster checkout conversion', () => {
  const session = {
    id: 'cs_example', currency: 'eur', payment_status: 'paid', amount_total: 500, mode: 'payment',
    metadata: { source: 'roster_screenshots', userId: 'web-user', discordId: 'discord' },
  };
  const persisted = { retentionState: 'ACTIVE', firstSupporterPaymentEvent: true };

  it('classifies a verified top-up separately and acknowledges it even when analytics fails', async () => {
    const cohort = 'a'.repeat(64);
    const checkout = { ...session, metadata: { ...session.metadata, source: 'alliance_support', allianceCohort: cohort } };
    mocks.event.mockReturnValue({ type: 'checkout.session.completed', data: { object: checkout } });
    mocks.persist.mockResolvedValue(persisted);
    mocks.capture.mockImplementation(() => { throw new Error('offline'); });
    expect((await POST(request())).status).toBe(200);
    expect(mocks.capture).toHaveBeenLastCalledWith('alliance_funding_confirmed', {
      source: 'alliance_support', funding_kind: 'one_time', alliance_cohort: cohort, $process_person_profile: false,
    }, { distinctId: `alliance-funding:${cohort}` });
  });

  it('does not infer an alliance from a payer, unrelated checkout, proration or hidden receipt', async () => {
    const metadata = { ...session.metadata, source: 'alliance_support', allianceCohort: 'b'.repeat(64), playerId: 'player' };
    const renewal = (billing_reason: string, meta: Record<string, string>) => ({
      type: 'invoice.payment_succeeded', data: { object: invoice({
        billing_reason, parent: { subscription_details: { subscription: 'sub_test', metadata: meta } },
      }) },
    });
    mocks.persist.mockResolvedValue(persisted);
    for (const event of [
      renewal('subscription_update', metadata),
      renewal('subscription_cycle', { ...metadata, source: 'roster_screenshots' }),
      renewal('subscription_cycle', { ...metadata, allianceCohort: 'not-a-cohort' }),
      renewal('subscription_cycle', { source: 'alliance_support', playerId: 'player', discordId: 'discord' }),
    ]) {
      mocks.event.mockReturnValueOnce(event);
      expect((await POST(request())).status).toBe(200);
    }
    mocks.event.mockReturnValueOnce(renewal('subscription_cycle', metadata));
    mocks.persist.mockResolvedValueOnce({ ...persisted, deletedAt: new Date() });
    expect((await POST(request())).status).toBe(200);
    expect(mocks.capture).not.toHaveBeenCalled();
  });

  it('attributes the first settled alliance subscription without disclosing membership or payment identifiers', async () => {
    const checkout = {
      ...session, mode: 'subscription', amount_total: 2500, subscription: 'sub_alliance',
      metadata: { ...session.metadata, source: 'alliance_support', playerId: 'player' },
    };
    mocks.event.mockReturnValue({ type: 'checkout.session.completed', data: { object: checkout } });
    mocks.persist.mockResolvedValueOnce(persisted).mockResolvedValueOnce({ ...persisted, firstSupporterPaymentEvent: false });
    expect((await POST(request())).status).toBe(200);
    expect((await POST(request())).status).toBe(200);
    expect(mocks.persist).toHaveBeenCalledWith(expect.objectContaining({ playerId: 'player', stripeSubscriptionId: 'sub_alliance' }));
    expect(mocks.capture).toHaveBeenCalledExactlyOnceWith(
      'support_webhook_completed', { source: 'alliance_support', mode: 'subscription' }, { distinctId: 'web-user' },
    );
  });

  it('only captures the first recorded success with no payment or Discord identifiers', async () => {
    mocks.event.mockReturnValue({ type: 'checkout.session.completed', data: { object: session } });
    mocks.persist.mockResolvedValueOnce(persisted).mockResolvedValueOnce({ ...persisted, firstSupporterPaymentEvent: false });
    expect((await POST(request())).status).toBe(200);
    expect((await POST(request())).status).toBe(200);
    expect(mocks.capture).toHaveBeenCalledExactlyOnceWith(
      'support_webhook_completed', { source: 'roster_screenshots', mode: 'payment' }, { distinctId: 'web-user' },
    );
  });

  it('waits for asynchronous confirmation and does not retry the webhook if telemetry fails', async () => {
    const data = { object: { ...session, payment_status: 'unpaid', mode: 'subscription', subscription: 'sub_test' } };
    mocks.event.mockReturnValueOnce({ type: 'checkout.session.completed', data })
      .mockReturnValueOnce({ type: 'checkout.session.async_payment_succeeded', data });
    mocks.persist.mockResolvedValue(persisted);
    mocks.capture.mockImplementation(() => { throw new Error('offline'); });
    expect((await POST(request())).status).toBe(200);
    expect(mocks.capture).not.toHaveBeenCalled();
    expect((await POST(request())).status).toBe(200);
    expect(mocks.capture).toHaveBeenCalledExactlyOnceWith(
      'support_webhook_completed', { source: 'roster_screenshots', mode: 'subscription' }, { distinctId: 'web-user' },
    );
  });

  it('skips ordinary support, anonymized payments and renewal invoices', async () => {
    mocks.persist.mockResolvedValueOnce(persisted)
      .mockResolvedValueOnce({ ...persisted, retentionState: 'ANONYMIZED' })
      .mockResolvedValueOnce(persisted);
    mocks.event.mockReturnValueOnce({ type: 'checkout.session.completed', data: { object: {
      ...session, metadata: { ...session.metadata, source: 'cerebro_support_page' },
    } } }).mockReturnValueOnce({ type: 'checkout.session.completed', data: { object: session } })
      .mockReturnValueOnce({ type: 'invoice.payment_succeeded', data: { object: invoice() } });
    for (let i = 0; i < 3; i++) expect((await POST(request())).status).toBe(200);
    expect(mocks.capture).not.toHaveBeenCalled();
  });
});

describe('support subscription webhook processing', () => {
  it('records a paid renewal under a stable invoice ID with the supporter identity', async () => {
    mocks.event.mockReturnValue({ type: 'invoice.payment_succeeded', data: { object: invoice() } });
    expect((await POST(request())).status).toBe(200);
    expect(mocks.persist).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      amountMinor: 500, currency: 'eur', status: 'succeeded', stripeCheckoutSessionId: 'in_renewal',
      stripeSubscriptionId: 'sub_test', stripeSubscriptionStatus: 'active',
      playerId: 'player-one', botUserId: 'account-one', discordId: 'discord-one',
    }));
  });

  it('resolves a legacy renewal through the existing subscription when metadata is missing', async () => {
    mocks.event.mockReturnValue({ type: 'invoice.payment_succeeded', data: { object: invoice({ parent: undefined, subscription: 'sub_test' }) } });
    mocks.findDonation.mockResolvedValue({ playerId: 'linked-player', botUserId: 'linked-account', discordId: 'linked-discord' });
    expect((await POST(request())).status).toBe(200);
    expect(mocks.findDonation).toHaveBeenCalledWith(expect.objectContaining({
      where: { stripeCustomerId: 'cus_test', stripeSubscriptionId: 'sub_test' },
    }));
    expect(mocks.persist).toHaveBeenCalledWith(expect.objectContaining({
      playerId: 'linked-player', botUserId: 'linked-account', discordId: 'linked-discord',
    }));
  });

  it('uses the same persistence key when a renewal is delivered again', async () => {
    mocks.event.mockReturnValue({ type: 'invoice.payment_succeeded', data: { object: invoice() } });
    await POST(request());
    await POST(request());
    expect(mocks.persist.mock.calls.map(([data]) => data.stripeCheckoutSessionId)).toEqual(['in_renewal', 'in_renewal']);
  });

  it('does not count the initial invoice again after checkout', async () => {
    mocks.event.mockReturnValue({ type: 'invoice.payment_succeeded', data: { object: invoice({ billing_reason: 'subscription_create' }) } });
    expect((await POST(request())).status).toBe(200);
    expect(mocks.persist).not.toHaveBeenCalled();
  });

  it.each(['customer.subscription.updated', 'customer.subscription.deleted'])('updates stored subscription eligibility on %s', async type => {
    mocks.event.mockReturnValue({ type, data: { object: { id: 'sub_test', status: 'canceled' } } });
    expect((await POST(request())).status).toBe(200);
    expect(mocks.updateStatus).toHaveBeenCalledExactlyOnceWith({
      where: { stripeSubscriptionId: 'sub_test' }, data: { stripeSubscriptionStatus: 'canceled' },
    });
    expect(mocks.persist).not.toHaveBeenCalled();
  });

  it('does not record an unpaid invoice', async () => {
    mocks.event.mockReturnValue({ type: 'invoice.payment_succeeded', data: { object: invoice({ status: 'open' }) } });
    expect((await POST(request())).status).toBe(200);
    expect(mocks.persist).not.toHaveBeenCalled();
  });

  it('rejects an invalid signature before changing support records', async () => {
    mocks.event.mockImplementation(() => { throw new Error('Invalid signature'); });
    expect((await POST(request())).status).toBe(400);
    expect(mocks.persist).not.toHaveBeenCalled();
    expect(mocks.updateStatus).not.toHaveBeenCalled();
  });
});
