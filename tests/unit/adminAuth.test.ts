import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { authConfig, authorizeUrl, createPkce, logoutUrl } from '@/lib/admin/auth';

const cfg = { userPoolId: 'us-east-1_abc', clientId: 'client1', domain: 'vinclo-ops.auth.us-east-1.amazoncognito.com' };

describe('authConfig', () => {
  it('is null unless all three variables are set (fail closed)', () => {
    expect(authConfig({})).toBeNull();
    expect(authConfig({ COGNITO_USER_POOL_ID: 'a', COGNITO_CLIENT_ID: 'b' })).toBeNull();
    expect(authConfig({ COGNITO_USER_POOL_ID: 'a', COGNITO_CLIENT_ID: 'b', COGNITO_DOMAIN: 'c' })).toEqual({
      userPoolId: 'a',
      clientId: 'b',
      domain: 'c',
    });
  });
});

describe('createPkce', () => {
  it('derives the S256 challenge from the verifier and never repeats', () => {
    const a = createPkce();
    expect(a.challenge).toBe(createHash('sha256').update(a.verifier).digest('base64url'));
    expect(a.verifier.length).toBeGreaterThanOrEqual(43);
    const b = createPkce();
    expect(b.verifier).not.toBe(a.verifier);
    expect(b.state).not.toBe(a.state);
  });
});

describe('urls', () => {
  it('builds the authorize url with PKCE and the callback', () => {
    const url = new URL(
      authorizeUrl(cfg, { redirectUri: 'https://x.test/admin/callback', state: 's1', challenge: 'c1' }),
    );
    expect(url.origin + url.pathname).toBe(`https://${cfg.domain}/oauth2/authorize`);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      response_type: 'code',
      client_id: 'client1',
      redirect_uri: 'https://x.test/admin/callback',
      scope: 'openid email',
      state: 's1',
      code_challenge: 'c1',
      code_challenge_method: 'S256',
    });
  });

  it('builds the logout url', () => {
    const url = new URL(logoutUrl(cfg, 'https://x.test/admin/login'));
    expect(url.pathname).toBe('/logout');
    expect(url.searchParams.get('logout_uri')).toBe('https://x.test/admin/login');
  });
});
