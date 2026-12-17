import { createHash, randomBytes } from 'node:crypto';
import { CognitoJwtVerifier } from 'aws-jwt-verify';

// Admin sign-in: Cognito hosted login with the authorization code flow and PKCE.
// The code is exchanged on the server and the ID token is kept in an httpOnly cookie.

export const SESSION_COOKIE = 'vinclo_admin_session';
export const OAUTH_COOKIE = 'vinclo_admin_oauth';
export const THEME_COOKIE = 'vinclo_admin_theme';

export interface AuthConfig {
  userPoolId: string;
  clientId: string;
  domain: string;
}

/** Returns null when Cognito is not configured; callers must then refuse access (fail closed). */
export function authConfig(env: Record<string, string | undefined> = process.env): AuthConfig | null {
  const userPoolId = env.COGNITO_USER_POOL_ID;
  const clientId = env.COGNITO_CLIENT_ID;
  const domain = env.COGNITO_DOMAIN;
  if (!userPoolId || !clientId || !domain) return null;
  return { userPoolId, clientId, domain };
}

function base64url(buf: Buffer): string {
  return buf.toString('base64url');
}

export function createPkce(): { verifier: string; challenge: string; state: string } {
  const verifier = base64url(randomBytes(32));
  return {
    verifier,
    challenge: base64url(createHash('sha256').update(verifier).digest()),
    state: base64url(randomBytes(16)),
  };
}

export function authorizeUrl(
  cfg: AuthConfig,
  p: { redirectUri: string; state: string; challenge: string },
): string {
  const q = new URLSearchParams({
    response_type: 'code',
    client_id: cfg.clientId,
    redirect_uri: p.redirectUri,
    scope: 'openid email',
    state: p.state,
    code_challenge: p.challenge,
    code_challenge_method: 'S256',
  });
  return `https://${cfg.domain}/oauth2/authorize?${q}`;
}

export function logoutUrl(cfg: AuthConfig, logoutUri: string): string {
  const q = new URLSearchParams({ client_id: cfg.clientId, logout_uri: logoutUri });
  return `https://${cfg.domain}/logout?${q}`;
}

/** Trades the authorization code for tokens and returns the ID token. */
export async function exchangeCode(
  cfg: AuthConfig,
  p: { code: string; verifier: string; redirectUri: string },
): Promise<string> {
  const res = await fetch(`https://${cfg.domain}/oauth2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: cfg.clientId,
      code: p.code,
      code_verifier: p.verifier,
      redirect_uri: p.redirectUri,
    }),
  });
  if (!res.ok) throw new Error(`token exchange failed (${res.status})`);
  const data = (await res.json()) as { id_token?: string };
  if (!data.id_token) throw new Error('token exchange returned no id_token');
  return data.id_token;
}

export interface Session {
  email: string;
  expiresAt: number; // epoch seconds
}

/** Verifies an ID token (signature, issuer, audience, expiry). Returns null when invalid. */
export async function verifySession(token: string | undefined): Promise<Session | null> {
  const cfg = authConfig();
  if (!token || !cfg) return null;
  try {
    const verifier = CognitoJwtVerifier.create({
      userPoolId: cfg.userPoolId,
      clientId: cfg.clientId,
      tokenUse: 'id',
    });
    const payload = await verifier.verify(token);
    return { email: String(payload.email ?? ''), expiresAt: Number(payload.exp) };
  } catch {
    return null;
  }
}

export function cookieOptions(maxAge: number, path = '/') {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path,
    maxAge,
  };
}
