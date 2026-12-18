import { authConfig, type AuthConfig } from './auth';

// Minimal client for the public Cognito user-pool API (sign in, first-login password, reset).
// These calls need no AWS credentials: the app client has no secret and only the user's own
// credentials authorize them. Passwords are never logged.

export type FailureReason =
  | 'invalid_credentials'
  | 'weak_password'
  | 'bad_code'
  | 'too_many_attempts'
  | 'not_configured'
  | 'unknown';

export const FAILURE_MESSAGES: Record<FailureReason, string> = {
  invalid_credentials: 'Incorrect email or password.',
  weak_password: 'Use at least 12 characters, with upper and lower case letters and a number.',
  bad_code: 'That code is wrong or has expired. Request a new one.',
  too_many_attempts: 'Too many attempts. Wait a few minutes and try again.',
  not_configured: 'Sign-in is not configured.',
  unknown: 'Something went wrong. Try again.',
};

export type SignInResult =
  | { ok: true; idToken: string }
  | { ok: false; challenge: 'NEW_PASSWORD_REQUIRED'; session: string }
  | { ok: false; reason: FailureReason };

class CognitoError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

async function call(cfg: AuthConfig, target: string, body: Record<string, unknown>) {
  const res = await fetch(`https://cognito-idp.${cfg.region}.amazonaws.com/`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-amz-json-1.1',
      'X-Amz-Target': `AWSCognitoIdentityProviderService.${target}`,
    },
    body: JSON.stringify({ ClientId: cfg.clientId, ...body }),
    cache: 'no-store',
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, any>;
  if (!res.ok) throw new CognitoError(String(data.__type ?? 'unknown').split('#').pop()!);
  return data;
}

export function reasonFor(code: string): FailureReason {
  switch (code) {
    case 'NotAuthorizedException':
    case 'UserNotFoundException':
    case 'PasswordResetRequiredException':
    case 'UserNotConfirmedException':
      return 'invalid_credentials';
    case 'InvalidPasswordException':
    case 'InvalidParameterException':
      return 'weak_password';
    case 'CodeMismatchException':
    case 'ExpiredCodeException':
      return 'bad_code';
    case 'TooManyRequestsException':
    case 'LimitExceededException':
      return 'too_many_attempts';
    default:
      return 'unknown';
  }
}

function fail(err: unknown): { ok: false; reason: FailureReason } {
  const code = err instanceof CognitoError ? err.code : 'unknown';
  if (code === 'unknown') console.error('[admin] cognito call failed');
  return { ok: false, reason: reasonFor(code) };
}

function toResult(data: Record<string, any>): SignInResult {
  if (data.AuthenticationResult?.IdToken) return { ok: true, idToken: data.AuthenticationResult.IdToken };
  if (data.ChallengeName === 'NEW_PASSWORD_REQUIRED' && data.Session) {
    return { ok: false, challenge: 'NEW_PASSWORD_REQUIRED', session: data.Session };
  }
  return { ok: false, reason: 'unknown' };
}

export async function signIn(email: string, password: string): Promise<SignInResult> {
  const cfg = authConfig();
  if (!cfg) return { ok: false, reason: 'not_configured' };
  try {
    return toResult(
      await call(cfg, 'InitiateAuth', {
        AuthFlow: 'USER_PASSWORD_AUTH',
        AuthParameters: { USERNAME: email, PASSWORD: password },
      }),
    );
  } catch (err) {
    return fail(err);
  }
}

/** First sign-in: replaces the temporary password the invitation email carried. */
export async function setNewPassword(email: string, newPassword: string, session: string): Promise<SignInResult> {
  const cfg = authConfig();
  if (!cfg) return { ok: false, reason: 'not_configured' };
  try {
    return toResult(
      await call(cfg, 'RespondToAuthChallenge', {
        ChallengeName: 'NEW_PASSWORD_REQUIRED',
        Session: session,
        ChallengeResponses: { USERNAME: email, NEW_PASSWORD: newPassword },
      }),
    );
  } catch (err) {
    return fail(err);
  }
}

/**
 * Emails a reset code. Always reports success so the form does not reveal which emails exist.
 * Cognito sends no code (NotAuthorizedException) to users who have not replaced their temporary
 * password yet; they need the invitation email, so the form says so to everyone.
 */
export async function requestReset(email: string): Promise<{ ok: true } | { ok: false; reason: FailureReason }> {
  const cfg = authConfig();
  if (!cfg) return { ok: false, reason: 'not_configured' };
  try {
    await call(cfg, 'ForgotPassword', { Username: email });
    return { ok: true };
  } catch (err) {
    const reason = fail(err).reason;
    // The form hides this failure, so leave a trace of it. The code carries no user data.
    if (err instanceof CognitoError) console.warn('[admin] reset code not sent:', err.code);
    return reason === 'too_many_attempts' ? { ok: false, reason } : { ok: true };
  }
}

export async function confirmReset(
  email: string,
  code: string,
  newPassword: string,
): Promise<{ ok: true } | { ok: false; reason: FailureReason }> {
  const cfg = authConfig();
  if (!cfg) return { ok: false, reason: 'not_configured' };
  try {
    await call(cfg, 'ConfirmForgotPassword', { Username: email, ConfirmationCode: code, Password: newPassword });
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
