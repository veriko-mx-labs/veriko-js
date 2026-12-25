/** The `client.usage` family: the plan quota and the activity log. */

import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';

import { ConfigurationError, Veriko } from '../src/index.js';
import { RecordingServer, makeClient } from './harness.js';

describe('client.usage', () => {
  let server: RecordingServer;
  let client: Veriko;

  before(async () => {
    server = await RecordingServer.start();
  });

  after(async () => {
    await server.close();
  });

  beforeEach(() => {
    server.reset();
    client = makeClient(server, []);
  });

  /** The query of request `index`, already parsed. */
  function query(index: number): URLSearchParams {
    return new URL(server.request(index).url, 'http://localhost').searchParams;
  }

  it('the plan quota carries the warning level', async () => {
    server.enqueue('usage-summary');

    const summary = await client.usage.summary();

    assert.equal(server.request(0).url, '/v1/usage/summary');
    assert.equal(summary.attributes.plan_slug, 'basic');
    assert.equal(summary.attributes.limit, 1000);
    assert.equal(summary.attributes.remaining, 580);
    assert.equal(summary.attributes.tone, 'ok');
  });

  it('the monthly history, from newest to oldest', async () => {
    server.enqueue('usage-history');

    const history = await client.usage.history({ months: 6 });

    assert.equal(query(0).get('months'), '6');
    assert.equal(history.attributes.history.length, 2);
    assert.equal(history.attributes.history[0]?.period, '2026-04');
    assert.equal(history.attributes.history[0].used, 420);
  });

  it('without arguments, the history goes with no query', async () => {
    server.enqueue('usage-history');

    await client.usage.history();

    assert.equal(server.request(0).url, '/v1/usage/history');
  });

  it('the breakdown by operation', async () => {
    server.enqueue('usage-breakdown');

    const breakdown = await client.usage.breakdown({ period: '2026-04' });

    assert.equal(query(0).get('period'), '2026-04');
    assert.equal(breakdown.attributes.operations[0]?.operation, 'validation');
  });

  it('the rate limits by context', async () => {
    server.enqueue('usage-limits');

    const limits = await client.usage.limits();

    assert.equal(server.request(0).url, '/v1/usage/limits');
    assert.equal(limits.attributes.rate_limits['login'].ip_per_minute, 10);
    assert.equal(limits.attributes.notes.length, 1);
  });

  it('the heat map by day and hour', async () => {
    server.enqueue('usage-heatmap');

    const heatmap = await client.usage.heatmap({ days: 30 });

    assert.equal(query(0).get('days'), '30');
    assert.equal(heatmap.attributes.max_count, 48);
    assert.equal(heatmap.attributes.buckets[0]?.hour_of_day, 10);
  });

  it('the API usage metrics', async () => {
    server.enqueue('api-usage');

    const usage = await client.usage.apiUsage();

    assert.equal(server.request(0).url, '/v1/api/usage');
    assert.equal(usage.type, 'api_usage');
    assert.equal(usage.attributes.requests_today, 42);
    assert.equal(usage.attributes.quota.used, 420);
    assert.equal(usage.attributes.quota.threshold, 'ok');
    assert.equal(usage.attributes.recent_requests[0]?.endpoint, '/v1/validate');
    assert.equal(usage.attributes.usage_history[0]?.period, '2026-12');
  });

  it('the requests made with an API key, as a page', async () => {
    server.enqueue('api-requests');

    const page = await client.usage.apiRequests({ page: 1, perPage: 25 });

    assert.equal(server.request(0).url, '/v1/api/requests?page=1&per_page=25');
    assert.equal(page.total, 125);
    assert.equal(page.totalPages, 5);
    assert.equal(page.hasNext, true);
    assert.equal(page.items[0]?.response_status, 200);
    assert.equal(page.items[1]?.is_playground, true);
  });

  it('the requests are walked page by page', async () => {
    server.enqueue('api-requests', 2);

    const endpoints: string[] = [];
    for await (const request of client.usage.iterApiRequests({ maxPages: 2 })) {
      endpoints.push(request.endpoint);
    }

    assert.equal(endpoints.length, 4);
    assert.equal(query(0).get('page'), '1');
    assert.equal(query(1).get('page'), '2');
  });

  it('the subscription carries the checkout session and the pause', async () => {
    server.enqueue('billing-subscription-checkout');

    const subscription = await client.billing.getSubscription({ sessionId: 'cs_test_a1B2c3D4' });

    assert.equal(server.request(0).url, '/v1/billing/subscription?session_id=cs_test_a1B2c3D4');
    assert.equal(subscription.checkoutSession?.status, 'completed');
    assert.equal(subscription.checkoutSession.verified, true);
    assert.equal(subscription.pause?.status, 'pause_scheduled');
  });

  it('without a checkout session or a pause, the subscription carries neither', async () => {
    server.enqueue('billing-subscription');

    const subscription = await client.billing.getSubscription();

    assert.equal(server.request(0).url, '/v1/billing/subscription');
    assert.equal('checkoutSession' in subscription, false);
    assert.equal('pause' in subscription, false);
  });

  it('export the activity log as CSV', async () => {
    server.enqueue('api-usage-export-csv');

    const file = await client.usage.export({ from: '2026-05-01', to: '2026-05-16', limit: 500 });

    assert.equal(query(0).get('format'), 'csv');
    assert.equal(query(0).get('from'), '2026-05-01');
    assert.equal(query(0).get('to'), '2026-05-16');
    assert.equal(query(0).get('limit'), '500');
    assert.equal(file.filename, 'actividad_api_2026-05-16.csv');
    assert.equal(Buffer.from(file.content).toString('utf8').startsWith('fecha,hora'), true);
  });

  it('an export format outside the list does not reach the API', async () => {
    await assert.rejects(
      // @ts-expect-error `pdf` is not an export format
      () => client.usage.export({ format: 'pdf' }),
      ConfigurationError,
    );

    assert.equal(server.requests.length, 0);
  });
});
