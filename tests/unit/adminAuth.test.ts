import { afterEach, describe, expect, it, vi } from 'vitest';
import { authConfig } from '@/lib/admin/auth';
import { reasonFor, requestReset, signIn } from '@/lib/admin/cognito';

describe('authConfig', () => {
  it('is null unless the pool and client are set (fail closed) and reads the region from the pool id', () => {
    expect(authConfig({})).toBeNull();
    expect(authConfig({ COGNITO_USER_POOL_ID: 'us-east-1_abc' })).toBeNull();
    expect(authConfig({ COGNITO_USER_POOL_ID: 'us-east-1_abc', COGNITO_CLIENT_ID: 'cid' })).toEqual({
      userPoolId: 'us-east-1_abc',
      clientId: 'cid',
      region: 'us-east-1',
    });
  });
});

describe('reasonFor', () => {
  it('maps Cognito errors to safe reasons and never distinguishes unknown users', () => {
    expect(reasonFor('NotAuthorizedException')).toBe('invalid_credentials');
    expect(reasonFor('UserNotFoundException')).toBe('invalid_credentials');
    expect(reasonFor('InvalidPasswordException')).toBe('weak_password');
    expect(reasonFor('CodeMismatchException')).toBe('bad_code');
    expect(reasonFor('ExpiredCodeException')).toBe('bad_code');
    expect(reasonFor('LimitExceededException')).toBe('too_many_attempts');
    expect(reasonFor('Whatever')).toBe('unknown');
  });
});

describe('cognito calls', () => {
  const env = { COGNITO_USER_POOL_ID: 'us-east-1_abc', COGNITO_CLIENT_ID: 'cid' };
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  function stubFetch(status: number, body: unknown) {
    const fetchMock = vi.fn().mockResolvedValue({ ok: status < 400, status, json: async () => body });
    vi.stubGlobal('fetch', fetchMock);
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
    return fetchMock;
  }

  it('signs in with the password flow and returns the id token', async () => {
    const fetchMock = stubFetch(200, { AuthenticationResult: { IdToken: 'tok' } });
    expect(await signIn('a@b.co', 'pw')).toEqual({ ok: true, idToken: 'tok' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://cognito-idp.us-east-1.amazonaws.com/');
    expect(init.headers['X-Amz-Target']).toBe('AWSCognitoIdentityProviderService.InitiateAuth');
    expect(JSON.parse(init.body)).toEqual({
      ClientId: 'cid',
      AuthFlow: 'USER_PASSWORD_AUTH',
      AuthParameters: { USERNAME: 'a@b.co', PASSWORD: 'pw' },
    });
  });

  it('reports the first-login challenge with its session', async () => {
    stubFetch(200, { ChallengeName: 'NEW_PASSWORD_REQUIRED', Session: 'sess' });
    expect(await signIn('a@b.co', 'temp')).toEqual({ ok: false, challenge: 'NEW_PASSWORD_REQUIRED', session: 'sess' });
  });

  it('turns a wrong password into a generic failure', async () => {
    stubFetch(400, { __type: 'NotAuthorizedException', message: 'Incorrect username or password.' });
    expect(await signIn('a@b.co', 'bad')).toEqual({ ok: false, reason: 'invalid_credentials' });
  });

  it('answers a reset request the same way for unknown users', async () => {
    stubFetch(400, { __type: 'UserNotFoundException' });
    expect(await requestReset('nobody@b.co')).toEqual({ ok: true });
    stubFetch(400, { __type: 'LimitExceededException' });
    expect(await requestReset('a@b.co')).toEqual({ ok: false, reason: 'too_many_attempts' });
  });

  it('logs why no code was sent to a user who never signed in, without the email', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    stubFetch(400, { __type: 'NotAuthorizedException' });
    expect(await requestReset('invited@b.co')).toEqual({ ok: true });
    expect(warn).toHaveBeenCalledWith('[admin] reset code not sent:', 'NotAuthorizedException');
    warn.mockRestore();
  });

  it('fails closed when Cognito is not configured', async () => {
    expect(await signIn('a@b.co', 'pw')).toEqual({ ok: false, reason: 'not_configured' });
  });
});
