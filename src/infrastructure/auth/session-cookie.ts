import crypto from 'node:crypto';
import { cookies } from 'next/headers';
import { isUserRole, type AuthSession } from '@/domain/auth/types';

export const SESSION_COOKIE_NAME = 'proxima_session';
// совпадает с 8-часовым ttl сессии в oracle (auth_sessions.expires_at)
const SESSION_MAX_AGE_SECONDS = 8 * 60 * 60;

interface CookiePayload {
  token: string;
  userId: string;
  login: string;
  displayName: string;
  role: string;
  issuedAt: number;
}

const globalForSecret = globalThis as typeof globalThis & {
  __proximaEphemeralCookieSecret?: string;
};

function resolveCookieSecret(): string {
  const configured = process.env.AUTH_COOKIE_SECRET?.trim();
  if (configured && configured.length >= 16) {
    return configured;
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error('AUTH_COOKIE_SECRET обязателен в production-режиме (минимум 16 символов).');
  }

  // в dev-режиме генеряем временный секрет на процесс, чтобы не падать при первом старте
  if (!globalForSecret.__proximaEphemeralCookieSecret) {
    globalForSecret.__proximaEphemeralCookieSecret = crypto.randomBytes(32).toString('hex');
  }
  return globalForSecret.__proximaEphemeralCookieSecret;
}

function signData(encodedPayload: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(encodedPayload).digest('base64url');
}

export function encodeSessionCookie(session: AuthSession, secret = resolveCookieSecret()): string {
  const payload: CookiePayload = {
    token: session.token,
    userId: session.identity.userId,
    login: session.identity.login,
    displayName: session.identity.displayName,
    role: session.identity.role,
    issuedAt: Date.now(),
  };

  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = signData(encoded, secret);
  return `${encoded}.${signature}`;
}

export function decodeSessionCookie(
  rawCookie: string | undefined,
  secret = resolveCookieSecret()
): AuthSession | null {
  if (!rawCookie) return null;
  const dotIndex = rawCookie.indexOf('.');
  if (dotIndex <= 0 || dotIndex === rawCookie.length - 1) return null;

  const encoded = rawCookie.slice(0, dotIndex);
  const signature = rawCookie.slice(dotIndex + 1);
  const expected = signData(encoded, secret);

  const sigBuf = Buffer.from(signature, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const json = Buffer.from(encoded, 'base64url').toString('utf8');
    const parsed = JSON.parse(json) as Partial<CookiePayload>;
    if (
      typeof parsed.token !== 'string' ||
      typeof parsed.userId !== 'string' ||
      typeof parsed.login !== 'string' ||
      typeof parsed.displayName !== 'string' ||
      typeof parsed.role !== 'string' ||
      typeof parsed.issuedAt !== 'number' ||
      !isUserRole(parsed.role)
    ) {
      return null;
    }

    if (Date.now() - parsed.issuedAt > SESSION_MAX_AGE_SECONDS * 1000) {
      return null;
    }

    return {
      token: parsed.token,
      identity: {
        userId: parsed.userId,
        login: parsed.login,
        displayName: parsed.displayName,
        role: parsed.role,
      },
    };
  } catch {
    return null;
  }
}

export async function readSessionCookie(): Promise<AuthSession | null> {
  const store = await cookies();
  return decodeSessionCookie(store.get(SESSION_COOKIE_NAME)?.value);
}

export async function writeSessionCookie(session: AuthSession): Promise<void> {
  const store = await cookies();
  const value = encodeSessionCookie(session);
  store.set(SESSION_COOKIE_NAME, value, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: process.env.NODE_ENV === 'production' && process.env.AUTH_COOKIE_SECURE !== 'false',
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const store = await cookies();
  store.delete(SESSION_COOKIE_NAME);
}
