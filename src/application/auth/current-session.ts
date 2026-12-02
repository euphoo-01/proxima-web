import { cache } from 'react';
import { container } from '@/composition/container';
import type { AuthSession } from '@/domain/auth/types';
import { AuthError, DatabaseUnavailableError } from '@/domain/errors';
import { readSessionCookie } from '@/infrastructure/auth/session-cookie';

export type VerifiedSessionResult =
  | { status: 'authenticated'; session: AuthSession }
  | { status: 'unauthenticated'; reason?: 'revoked' | 'missing' }
  | { status: 'db_unavailable'; message: string };

// дедуплицируем проверку сессии в рамках одного серверного запроса через React.cache
export const getVerifiedSession = cache(async (): Promise<VerifiedSessionResult> => {
  const cookieSession = await readSessionCookie();
  if (!cookieSession) {
    return { status: 'unauthenticated', reason: 'missing' };
  }

  try {
    const verified = await container.authService.verifyActiveSession(cookieSession);
    return { status: 'authenticated', session: verified };
  } catch (error) {
    if (error instanceof AuthError) {
      return { status: 'unauthenticated', reason: 'revoked' };
    }
    if (error instanceof DatabaseUnavailableError) {
      return { status: 'db_unavailable', message: error.message };
    }
    return { status: 'unauthenticated', reason: 'revoked' };
  }
});
