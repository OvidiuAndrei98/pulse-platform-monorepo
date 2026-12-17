'use strict';

// Independent of the staging task. No request parameter selects an AWS target.
const cluster = 'pulse-cluster';
const service = 'pulse-api-staging-service';
const schedule = { Name: 'spottr-staging-auto-stop', GroupName: 'default' };
const lock = '/spottr/deploy-locks/api-staging';
const fourHours = 4 * 60 * 60 * 1000;
const targetArn = 'arn:aws:scheduler:::aws-sdk:ecs:updateService';

function reply(statusCode, status) {
  return {
    statusCode,
    headers: { 'cache-control': 'no-store', 'content-type': 'application/json' },
    body: JSON.stringify({ status }),
  };
}

async function deploying(aws) {
  try {
    await aws.parameter({ Name: lock });
    return true;
  } catch (error) {
    if (error.name === 'ParameterNotFound') return false;
    throw error; // No access to the lock is not permission to start.
  }
}

// Match Set-SpottrStagingCapacity.ps1. Create only: a concurrent phone or CLI
// start must never reset another session's deadline.
async function ensureStop(aws, now, config) {
  const end = new Date(now + fourHours).toISOString().slice(0, 19);
  const target = {
    Arn: targetArn,
    RoleArn: config.STOP_ROLE,
    Input: JSON.stringify({ Cluster: cluster, Service: service, DesiredCount: 0 }),
    DeadLetterConfig: { Arn: config.STOP_DLQ },
    RetryPolicy: { MaximumEventAgeInSeconds: 3600, MaximumRetryAttempts: 5 },
  };
  try {
    await aws.schedule({
      ...schedule,
      ScheduleExpression: 'at(' + end + ')',
      ScheduleExpressionTimezone: 'UTC',
      Description: 'Automatically stop the SPOTTR staging API after a test session.',
      FlexibleTimeWindow: { Mode: 'OFF' },
      ActionAfterCompletion: 'DELETE',
      State: 'ENABLED',
      Target: target,
    });
    return true;
  } catch (error) {
    if (error.name !== 'ConflictException') throw error;
  }

  // A retry after a transient UpdateService failure can use the same recent,
  // verified stop. Never replace, delete or rely on a stale/unknown schedule.
  const existing = await aws.getSchedule(schedule);
  const at = /^at\((\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)\)$/.exec(existing.ScheduleExpression);
  const remaining = at && Date.parse(at[1] + 'Z') - now;
  const t = existing.Target;
  if (
    !remaining ||
    remaining < fourHours - 300000 ||
    remaining > fourHours ||
    existing.ScheduleExpressionTimezone !== 'UTC' ||
    existing.State !== 'ENABLED' ||
    existing.FlexibleTimeWindow?.Mode !== 'OFF' ||
    existing.ActionAfterCompletion !== 'DELETE' ||
    t?.Arn !== target.Arn ||
    t.RoleArn !== target.RoleArn ||
    t.DeadLetterConfig?.Arn !== config.STOP_DLQ
  )
    return false;
  const input = JSON.parse(t.Input);
  return (
    Object.keys(input).length === 3 &&
    input.Cluster === cluster &&
    input.Service === service &&
    input.DesiredCount === 0
  );
}

async function start(event, aws, config, now = Date.now()) {
  const claims = event.requestContext?.authorizer?.jwt?.claims;
  const age = now / 1000 - Number(claims?.auth_time);
  if (
    event.routeKey !== 'POST /start' ||
    !claims?.sub ||
    claims.token_use !== 'access' ||
    claims.client_id !== config.CLIENT_ID ||
    !(age >= -30 && age <= 300)
  )
    return reply(403, 'denied');
  if (event.body || event.rawQueryString) return reply(400, 'invalid');
  try {
    // API Gateway validates issuer, signature, audience, expiry and scope.
    // Re-check enrollment so disabling an operator takes effect immediately.
    const user = await aws.operator({ UserPoolId: config.POOL_ID, Username: claims.sub });
    const has = (name, value) => user.UserAttributes?.some((a) => a.Name === name && a.Value === value);
    if (
      !user.Enabled ||
      user.UserStatus !== 'CONFIRMED' ||
      !has('sub', claims.sub) ||
      !has('email_verified', 'true')
    )
      return reply(403, 'denied');

    if (await deploying(aws)) return reply(409, 'deploying');
    const result = await aws.describe({ cluster, services: [service] });
    const current = result.services?.[0];
    if (
      result.failures?.length ||
      result.services?.length !== 1 ||
      current?.serviceName !== service ||
      current.status !== 'ACTIVE'
    )
      return reply(503, 'unavailable');
    if (current.desiredCount === 1) return reply(200, 'active');
    if (current.desiredCount !== 0 || current.runningCount !== 0 || current.pendingCount !== 0)
      return reply(409, 'transitioning');
    if (!(await ensureStop(aws, now, config))) return reply(409, 'schedule_conflict');
    if (await deploying(aws)) return reply(409, 'deploying');
    await aws.update({ cluster, service, desiredCount: 1 });
    console.info('Staging start requested', event.requestContext.requestId);
    return reply(202, 'starting');
  } catch (error) {
    if (error.name === 'UserNotFoundException') return reply(403, 'denied');
    console.error('Staging wake failed', event.requestContext.requestId, error.name);
    return reply(503, 'unavailable');
  }
}

// The Node Lambda runtime includes AWS SDK v3. Keep the adapters thin so
// fixtures exercise the exact production handler without AWS credentials.
let clients;
function runtime() {
  const { ECSClient, DescribeServicesCommand, UpdateServiceCommand } = require('@aws-sdk/client-ecs');
  const { SchedulerClient, CreateScheduleCommand, GetScheduleCommand } = require('@aws-sdk/client-scheduler');
  const { SSMClient, GetParameterCommand } = require('@aws-sdk/client-ssm');
  const {
    CognitoIdentityProviderClient,
    AdminGetUserCommand,
  } = require('@aws-sdk/client-cognito-identity-provider');
  const options = { maxAttempts: 2 };
  const ecs = new ECSClient(options),
    scheduler = new SchedulerClient(options);
  const ssm = new SSMClient(options),
    cognito = new CognitoIdentityProviderClient(options);
  return {
    operator: (input) => cognito.send(new AdminGetUserCommand(input)),
    parameter: (input) => ssm.send(new GetParameterCommand(input)),
    describe: (input) => ecs.send(new DescribeServicesCommand(input)),
    schedule: (input) => scheduler.send(new CreateScheduleCommand(input)),
    getSchedule: (input) => scheduler.send(new GetScheduleCommand(input)),
    update: (input) => ecs.send(new UpdateServiceCommand(input)),
  };
}

exports.start = start;
exports.handler = (event) => start(event, (clients ??= runtime()), process.env);
