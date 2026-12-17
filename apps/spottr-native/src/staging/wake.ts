const staging = 'https://api-staging.spottr.ro';
const cognito = 'https://cognito-idp.eu-central-1.amazonaws.com/';
export type WakeConfig = { clientId: string; start: string; health: string };

export function wakeConfig(remote: string, api: string, apiId?: string, clientId?: string): WakeConfig | null {
  if (
    remote !== staging + '/api/v1' ||
    (api !== remote && api !== '/api/v1') ||
    !apiId ||
    !/^[a-z0-9]{10}$/.test(apiId) ||
    !clientId ||
    !/^[a-z0-9]{1,128}$/.test(clientId)
  )
    return null;
  return {
    clientId,
    start: 'https://' + apiId + '.execute-api.eu-central-1.amazonaws.com/start',
    // Metro only proxies /api/v1. Use the same public read as Home on that path.
    health: api === remote ? staging + '/health' : '/api/v1/events?page=1',
  };
}

export type WakeIssue = 'credentials' | 'limit' | 'deploying' | 'transitioning' | 'unavailable' | 'timeout';
export class WakeError extends Error {
  constructor(readonly issue: WakeIssue) {
    super(issue);
  }
}

type Payload = {
  __type?: string;
  ChallengeName?: string;
  Session?: string;
  AuthenticationResult?: { AccessToken?: string };
  status?: string;
};

// Never use the SPOTTR session, request logging or retry middleware here.
async function request(url: string, options: RequestInit, signal: AbortSignal, timeout: number) {
  if (signal.aborted) throw new WakeError('unavailable');
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal.addEventListener('abort', cancel, { once: true });
  const timer = setTimeout(cancel, timeout);
  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
      credentials: 'omit',
      redirect: 'error',
    });
    const data: Payload = await response.json().catch(() => null);
    if (!response.ok) {
      if (response.status === 429 || /TooManyRequests|LimitExceeded/.test(data?.__type ?? ''))
        throw new WakeError('limit');
      if (response.status === 409 && data?.status === 'deploying') throw new WakeError('deploying');
      if (response.status === 409 && data?.status === 'transitioning') throw new WakeError('transitioning');
      if ([400, 401, 403].includes(response.status)) throw new WakeError('credentials');
      throw new WakeError('unavailable');
    }
    return data;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', cancel);
  }
}

function auth(config: WakeConfig, operation: string, params: object, signal: AbortSignal) {
  return request(
    cognito,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-amz-json-1.1',
        'X-Amz-Target': 'AWSCognitoIdentityProviderService.' + operation,
      },
      body: JSON.stringify({ ClientId: config.clientId, ...params }),
    },
    signal,
    12000,
  );
}

export async function sendCode(config: WakeConfig, email: string, signal: AbortSignal) {
  const challenge = await auth(
    config,
    'InitiateAuth',
    {
      AuthFlow: 'USER_AUTH',
      AuthParameters: { USERNAME: email, PREFERRED_CHALLENGE: 'EMAIL_OTP' },
    },
    signal,
  );
  if (challenge?.ChallengeName !== 'EMAIL_OTP' || !challenge.Session) throw new WakeError('credentials');
  return challenge.Session;
}

export async function startServer(
  config: WakeConfig,
  email: string,
  session: string,
  code: string,
  signal: AbortSignal,
) {
  const result = await auth(
    config,
    'RespondToAuthChallenge',
    {
      ChallengeName: 'EMAIL_OTP',
      Session: session,
      ChallengeResponses: { USERNAME: email, EMAIL_OTP_CODE: code },
    },
    signal,
  );
  const token = result?.AuthenticationResult?.AccessToken;
  if (!token) throw new WakeError('credentials');
  const ack = await request(
    config.start,
    { method: 'POST', headers: { Authorization: 'Bearer ' + token } },
    signal,
    23000,
  );
  if (ack?.status !== 'starting' && ack?.status !== 'active') throw new WakeError('unavailable');
}

export async function isReady(config: WakeConfig, signal: AbortSignal) {
  try {
    const result = await request(config.health, { cache: 'no-store' }, signal, 5000);
    return config.health.startsWith('/') ? Array.isArray(result) : result?.status === 'healthy';
  } catch {
    return false;
  }
}
