'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');

const stack = 'spottr-staging-wake';
const account = '959222626220';
const region = 'eu-central-1';

function template() {
  const source = fs.readFileSync(path.resolve(__dirname, '../../cloudformation/staging-wake.yml'), 'utf8');
  const code = fs.readFileSync(path.join(__dirname, 'index.cjs'), 'utf8').trim();
  const marker = '          # INSERT_STAGING_WAKE_HANDLER';
  if (!source.includes(marker)) throw new Error('Missing handler placeholder');
  return source.replace(marker, () =>
    code
      .split(/\r?\n/)
      .map((line) => '          ' + line)
      .join('\n'),
  );
}

function aws(...args) {
  return execFileSync('aws', [...args, '--region', region, '--no-cli-pager', '--output', 'json'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
    windowsHide: true,
  });
}

function outputs(name) {
  const data = JSON.parse(
    aws(
      'cloudformation',
      'describe-stacks',
      '--stack-name',
      name,
      '--query',
      'Stacks[0].{outputs:Outputs,status:StackStatus}',
    ),
  );
  if (!['CREATE_COMPLETE', 'UPDATE_COMPLETE'].includes(data.status))
    throw new Error('Stack is not ready: ' + name);
  return Object.fromEntries(data.outputs.map((item) => [item.OutputKey, item.OutputValue]));
}

function manage(action) {
  if (!['validate', 'deploy', 'config', 'enroll', 'disable'].includes(action)) {
    throw new Error('Choose validate, deploy, config, enroll or disable');
  }
  if (JSON.parse(aws('sts', 'get-caller-identity', '--query', 'Account')) !== account)
    throw new Error('Unexpected AWS account');
  if (action === 'validate' || action === 'deploy') {
    const current = outputs('spottr-staging-api');
    if (
      current.ServiceName !== 'pulse-api-staging-service' ||
      current.AutoStopSchedulerRoleArn !==
        'arn:aws:iam::' + account + ':role/pulse-staging-auto-stop-scheduler-role' ||
      current.AutoStopDeadLetterQueueArn !==
        'arn:aws:sqs:' + region + ':' + account + ':pulse-staging-auto-stop-dlq'
    )
      throw new Error('Staging deployment does not match the fixed wake target');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spottr-wake-'));
    const file = path.join(dir, 'staging-wake.yml');
    try {
      fs.writeFileSync(file, template());
      aws('cloudformation', 'validate-template', '--template-body', 'file://' + file);
      console.log('Validated staging wake template and target.');
      if (action === 'validate') return;
      console.log(
        aws(
          'cloudformation',
          'deploy',
          '--stack-name',
          stack,
          '--template-file',
          file,
          '--capabilities',
          'CAPABILITY_IAM',
          '--no-fail-on-empty-changeset',
        ),
      );
    } finally {
      fs.unlinkSync(file);
      fs.rmdirSync(dir);
    }
  }
  const { ApiId, ClientId, OperatorPoolId } = outputs(stack);
  if (!ApiId || !ClientId || !OperatorPoolId) throw new Error('Missing staging wake stack outputs');
  if (action === 'enroll' || action === 'disable') {
    const email = process.env.SPOTTR_WAKE_OPERATOR_EMAIL?.trim().toLowerCase();
    if (!email || !/^[a-z0-9._+%-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email) || email.length > 254)
      throw new Error('Set SPOTTR_WAKE_OPERATOR_EMAIL to a single approved address.');
    const args = ['--user-pool-id', OperatorPoolId, '--username', email];
    if (action === 'enroll') {
      aws(
        'cognito-idp',
        'admin-create-user',
        ...args,
        '--message-action',
        'SUPPRESS',
        '--user-attributes',
        'Name=email,Value=' + email,
      );
    } else {
      aws('cognito-idp', 'admin-disable-user', ...args);
    }
    console.log(action === 'enroll' ? 'Operator enrolled. No invitation sent.' : 'Operator disabled.');
    return;
  }
  console.log('EXPO_PUBLIC_STAGING_WAKE_API_ID=' + ApiId);
  console.log('EXPO_PUBLIC_STAGING_WAKE_CLIENT_ID=' + ClientId);
}

if (require.main === module) manage(process.argv[2]);
module.exports = { template };
