import { CognitoJwtVerifier } from 'aws-jwt-verify';

// Admin sessions: the user signs in on our own login page (lib/admin/cognito.ts talks to Cognito),
// and the Cognito ID token is kept in an httpOnly cookie that is verified on every request.

export const SESSION_COOKIE = 'vinclo_admin_session';
export const THEME_COOKIE = 'vinclo_admin_theme';

export interface AuthConfig {
  userPoolId: string;
  clientId: string;
  region: string;
}

/** Returns null when Cognito is not configured; callers must then refuse access (fail closed). */
export function authConfig(env: Record<string, string | undefined> = process.env): AuthConfig | null {
  const userPoolId = env.COGNITO_USER_POOL_ID;
  const clientId = env.COGNITO_CLIENT_ID;
  if (!userPoolId || !clientId) return null;
  const region = userPoolId.split('_')[0]; // pool ids look like us-east-1_AbCdEf
  return { userPoolId, clientId, region };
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
