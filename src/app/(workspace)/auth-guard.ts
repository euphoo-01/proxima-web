import { redirect } from 'next/navigation';
import { getVerifiedSession } from '@/application/auth/current-session';
import type { AuthSession } from '@/domain/auth/types';
import { AuthError } from '@/domain/errors';
import { readSessionCookie } from '@/infrastructure/auth/session-cookie';

// для server components: проверяет живую сессию в oracle и перекидывает на вход/админку
export async function requirePortfolioPageSession(): Promise<AuthSession> {
  const sessionState = await getVerifiedSession();
  if (sessionState.status !== 'authenticated') {
    const suffix =
      sessionState.status === 'unauthenticated' && sessionState.reason === 'revoked'
        ? '?reason=revoked'
        : '';
    redirect(`/login${suffix}`);
  }
  if (sessionState.session.identity.role === 'Admin') {
    redirect('/admin');
  }
  return sessionState.session;
}

// для server actions: читает токен из куки (oracle сам проверит токен и роль внутри процедуры)
export async function requireActionSession(): Promise<AuthSession> {
  const session = await readSessionCookie();
  if (!session) {
    throw new AuthError('Сессия не найдена. Выполните вход заново.');
  }
  return session;
}
