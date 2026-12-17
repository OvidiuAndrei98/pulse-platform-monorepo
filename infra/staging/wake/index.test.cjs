const assert = require('node:assert/strict');
const test = require('node:test');
const { start } = require('./index.cjs');
const { template } = require('./manage.cjs');

const now = Date.parse('2026-12-16T22:34:12.000Z');
const config = { CLIENT_ID: 'app', POOL_ID: 'pool', STOP_ROLE: 'role', STOP_DLQ: 'queue' };
const missing = async () => {
  throw Object.assign(new Error(), { name: 'ParameterNotFound' });
};
const conflict = async () => {
  throw Object.assign(new Error(), { name: 'ConflictException' });
};

function fixture() {
  const claims = { sub: 'op', token_use: 'access', auth_time: String(now / 1000), client_id: 'app' };
  const event = {
    routeKey: 'POST /start',
    requestContext: { requestId: 'fixture', authorizer: { jwt: { claims } } },
  };
  const user = {
    Enabled: true,
    UserStatus: 'CONFIRMED',
    UserAttributes: [
      { Name: 'sub', Value: 'op' },
      { Name: 'email_verified', Value: 'true' },
    ],
  };
  const current = {
    serviceName: 'pulse-api-staging-service',
    status: 'ACTIVE',
    desiredCount: 0,
    runningCount: 0,
    pendingCount: 0,
  };
  const stops = [],
    updates = [];
  const aws = {
    operator: async () => user,
    describe: async () => ({ services: [current] }),
    parameter: missing,
    schedule: async (input) => stops.push(input),
    update: async (input) => {
      updates.push(input);
      current.desiredCount = 1;
    },
  };
  return { claims, user, event, current, aws, stops, updates, run: () => start(event, aws, config, now) };
}

test('only recently signed-in, enabled, verified operators on the dedicated client may start', async () => {
  for (const change of [
    (f) => delete f.event.requestContext.authorizer,
    (f) => (f.claims.token_use = 'id'),
    (f) => (f.claims.client_id = 'other'),
    (f) => (f.claims.auth_time -= 301),
    (f) => (f.user.Enabled = false),
    (f) => (f.user.UserStatus = 'UNCONFIRMED'),
    (f) => f.user.UserAttributes.pop(),
    (f) => (f.claims.sub = 'other'),
  ]) {
    const f = fixture();
    change(f);
    assert.equal((await f.run()).statusCode, 403);
    assert.deepEqual(f.stops, []);
    assert.deepEqual(f.updates, []);
  }
});

test('rejects request overrides before accessing ECS', async () => {
  const f = fixture();
  f.event.body = '{"service":"other"}';
  assert.equal((await f.run()).statusCode, 400);
  assert.equal(f.stops.length, 0);
  f.event.body = '';
  f.event.rawQueryString = 'hours=24';
  assert.equal((await f.run()).statusCode, 400);
  assert.equal(f.updates.length, 0);
});

test('sets a UTC stop before starting a single staging task, retries do not extend it', async () => {
  const f = fixture();
  f.aws.schedule = async (input) => {
    assert.equal(f.updates.length, 0);
    f.stops.push(input);
  };
  assert.equal((await f.run()).statusCode, 202);
  assert.equal((await f.run()).statusCode, 200);
  assert.equal(f.stops.length, 1);
  const stop = f.stops[0];
  assert.equal(stop.ScheduleExpression, 'at(2026-12-17T02:34:12)');
  assert.equal(stop.ScheduleExpressionTimezone, 'UTC');
  assert.equal(stop.Name, 'spottr-staging-auto-stop');
  assert.equal(stop.ActionAfterCompletion, 'DELETE');
  assert.equal(stop.Target.DeadLetterConfig.Arn, 'queue');
  assert.deepEqual(JSON.parse(stop.Target.Input), {
    Cluster: 'pulse-cluster',
    Service: 'pulse-api-staging-service',
    DesiredCount: 0,
  });
  assert.deepEqual(f.updates, [
    { cluster: 'pulse-cluster', service: 'pulse-api-staging-service', desiredCount: 1 },
  ]);
});

test('deployment before or during a request, unreadable lock and schedule failures all prevent startup', async () => {
  const f = fixture();
  f.aws.parameter = async () => ({});
  assert.equal((await f.run()).statusCode, 409);
  assert.equal(f.stops.length, 0);
  let calls = 0;
  f.aws.parameter = async () => (++calls === 1 ? missing() : {});
  assert.equal((await f.run()).statusCode, 409);
  f.aws.parameter = async () => {
    throw new Error('inaccessible');
  };
  assert.equal((await f.run()).statusCode, 503);
  f.aws.parameter = missing;
  f.aws.schedule = async () => {
    throw new Error('unavailable');
  };
  assert.equal((await f.run()).statusCode, 503);
  assert.equal(f.updates.length, 0);
});

test('stopping, missing and unexpected services are never scaled', async () => {
  const f = fixture();
  f.current.runningCount = 1;
  assert.equal((await f.run()).statusCode, 409);
  f.current.runningCount = 0;
  f.current.serviceName = 'other';
  assert.equal((await f.run()).statusCode, 503);
  f.aws.describe = async () => ({ failures: [{}], services: [] });
  assert.equal((await f.run()).statusCode, 503);
  assert.equal(f.stops.length + f.updates.length, 0);
});

test('retry after partial failure uses only a recent verified schedule and never changes its deadline', async () => {
  const f = fixture();
  const update = f.aws.update;
  f.aws.update = async () => {
    throw new Error('transient');
  };
  assert.equal((await f.run()).statusCode, 503);
  f.aws.update = update;
  f.aws.schedule = conflict;
  f.aws.getSchedule = async () => ({ ...f.stops[0], ScheduleExpression: 'at(2026-12-17T01:34:12)' });
  assert.equal((await f.run()).statusCode, 409);
  f.aws.getSchedule = async () => ({ ...f.stops[0], State: 'DISABLED' });
  assert.equal((await f.run()).statusCode, 409);
  f.aws.getSchedule = async () => f.stops[0];
  assert.equal((await f.run()).statusCode, 202);
  assert.equal(f.stops.length, 1);
  assert.equal(f.updates.length, 1);
});

test('simultaneous requests share a single stop without moving its deadline', async () => {
  const f = fixture();
  f.aws.schedule = async (input) => {
    if (f.stops.length) return conflict();
    f.stops.push(input);
  };
  f.aws.getSchedule = async () => f.stops[0];
  const replies = await Promise.all([f.run(), f.run()]);
  assert.ok(replies.every((response) => [200, 202].includes(response.statusCode)));
  assert.equal(f.stops.length, 1);
  assert.equal(f.current.desiredCount, 1);
  assert.ok(f.updates.every((input) => input.desiredCount === 1));
});

test('assembled stack embeds the tested entry point and restricts invocation to the JWT route', () => {
  const stack = template();
  assert.ok(!stack.includes('INSERT_STAGING_WAKE_HANDLER'));
  const embedded = stack.split(/ZipFile: \|\r?\n/)[1].split(/\r?\n  Api:/)[0].replace(/^ {10}/gm, '');
  const source = require('node:fs').readFileSync(require.resolve('./index.cjs'), 'utf8');
  assert.equal(embedded, source.trim().replaceAll('\r\n', '\n'));
  assert.equal(typeof require('./index.cjs').handler, 'function');
  assert.match(stack, /AuthorizationType: JWT/);
  assert.match(stack, /AllowAdminCreateUserOnly: true/);
  assert.match(stack, /service\/pulse-cluster\/pulse-api-staging-service/);
  assert.doesNotMatch(stack, /scheduler:UpdateSchedule|ssm:PutParameter|ssm:DeleteParameter/);
});
