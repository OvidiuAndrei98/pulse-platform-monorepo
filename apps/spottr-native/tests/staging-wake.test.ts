import test from 'node:test';
import assert from 'node:assert/strict';
import { isReady, sendCode, startServer, wakeConfig, WakeError } from '../src/staging/wake';

const api = 'https://api-staging.spottr.ro/api/v1';
const config = wakeConfig(api, api, 'abc123test', 'phone')!;
const signal = new AbortController().signal;
const email = 'operator@example.test';

test('only an explicitly configured staging build can offer wake', () => {
  for (const host of ['https://api.spottr.ro/api/v1', api + '.example.test', 'http://localhost:8091/api/v1']) {
    assert.equal(wakeConfig(host, '/api/v1', 'abc123test', 'phone'), null);
  }
  assert.equal(wakeConfig(api, 'http://localhost:8091/api/v1', 'abc123test', 'phone'), null);
  assert.equal(wakeConfig(api, api), null);
  assert.equal(wakeConfig(api, api, 'example.org', 'phone'), null);
  assert.equal(config.health, 'https://api-staging.spottr.ro/health');
  assert.equal(config.start, 'https://abc123test.execute-api.eu-central-1.amazonaws.com/start');
});

test('one-time challenge uses only the operator access token and health requires a healthy body', async (t) => {
  const calls: { url: string; headers: Headers; body: any }[] = [];
  const replies = [
    { ChallengeName: 'EMAIL_OTP', Session: 'opaque' },
    { AuthenticationResult: { AccessToken: 'access', RefreshToken: 'other' } },
    { status: 'starting' },
    { status: 'unhealthy' },
    { status: 'healthy' },
  ];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    calls.push({ url, headers: new Headers(init.headers), body: init.body && JSON.parse(String(init.body)) });
    return Response.json(replies.shift());
  });
  const challenge = await sendCode(config, email, signal);
  await startServer(config, email, challenge, '12345678', signal);
  assert.equal(await isReady(config, signal), false);
  assert.equal(await isReady(config, signal), true);
  assert.deepEqual(calls[0]!.body.AuthParameters, { USERNAME: email, PREFERRED_CHALLENGE: 'EMAIL_OTP' });
  assert.equal(calls[1]!.body.Session, 'opaque');
  assert.equal(calls[1]!.body.ChallengeResponses.EMAIL_OTP_CODE, '12345678');
  assert.equal(calls[2]!.url, config.start);
  assert.equal(calls[2]!.body, undefined);
  assert.deepEqual(
    calls.map((c) => c.headers.get('Authorization')),
    [null, null, 'Bearer access', null, null],
  );
});

test('aborted, wrong and expired credentials never submit a start or retry', async (t) => {
  const abort = new AbortController();
  const mock = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ __type: 'CodeMismatchException' }, { status: 400 }),
  );
  await assert.rejects(
    startServer(config, email, 'challenge', '000000', signal),
    (e) => e instanceof WakeError && e.issue === 'credentials',
  );
  abort.abort();
  await assert.rejects(sendCode(config, email, abort.signal));
  assert.equal(mock.mock.callCount(), 1);
});

test('deployment conflicts, failed schedules and throttling are not successful starts', async (t) => {
  let reply: Response;
  t.mock.method(globalThis, 'fetch', async (url: string) =>
    url === config.start ? reply : Response.json({ AuthenticationResult: { AccessToken: 'access' } }),
  );
  for (const [status, kind, expected] of [
    [409, 'deploying', 'deploying'],
    [409, 'schedule_conflict', 'unavailable'],
    [429, 'limited', 'limit'],
    [200, 'unknown', 'unavailable'],
  ] as const) {
    reply = Response.json({ status: kind }, { status });
    await assert.rejects(
      startServer(config, email, 'challenge', '123456', signal),
      (error) => error instanceof WakeError && error.issue === expected,
    );
  }
});
