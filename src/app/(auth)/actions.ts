'use server';

import { redirect } from 'next/navigation';
import { container } from '@/composition/container';
import { DomainError } from '@/domain/errors';
import {
  clearSessionCookie,
  readSessionCookie,
  writeSessionCookie,
} from '@/infrastructure/auth/session-cookie';

export interface AuthActionState {
  error?: string;
}

export async function loginAction(
  _prevState: AuthActionState,
  formData: FormData
): Promise<AuthActionState> {
  const login = String(formData.get('login') ?? '');
  const password = String(formData.get('password') ?? '');
  let targetPath: '/admin' | '/dashboard' = '/dashboard';

  try {
    const session = await container.authService.login({ login, password });
    await writeSessionCookie(session);
    targetPath = session.identity.role === 'Admin' ? '/admin' : '/dashboard';
  } catch (error) {
    if (error instanceof DomainError) {
      return { error: error.message };
    }
    return { error: 'Не удалось выполнить вход. Попробуйте ещё раз.' };
  }

  // redirect кидает служебное исключение next, дергаем строго после try/catch
  redirect(targetPath);
}

export async function registerAction(
  _prevState: AuthActionState,
  formData: FormData
): Promise<AuthActionState> {
  const login = String(formData.get('login') ?? '');
  const displayName = String(formData.get('displayName') ?? '');
  const password = String(formData.get('password') ?? '');
  const confirmPassword = String(formData.get('confirmPassword') ?? '');

  if (password !== confirmPassword) {
    return { error: 'Пароли не совпадают.' };
  }

  let targetPath: '/admin' | '/dashboard' = '/dashboard';

  try {
    await container.authService.register({ login, password, displayName });
    // сразу логиним нового инвестора, чтобы не гонять человека дважды в форму
    const session = await container.authService.login({ login, password });
    await writeSessionCookie(session);
    targetPath = session.identity.role === 'Admin' ? '/admin' : '/dashboard';
  } catch (error) {
    if (error instanceof DomainError) {
      return { error: error.message };
    }
    return { error: 'Не удалось завершить регистрацию. Попробуйте ещё раз.' };
  }

  redirect(targetPath);
}

export async function logoutAction(): Promise<void> {
  const existing = await readSessionCookie();
  if (existing) {
    try {
      await container.authService.logout(existing.token);
    } catch {
      // даже если бд уже недоступна, локальную куку чистим в любом случае
    }
  }
  await clearSessionCookie();
  redirect('/login');
}
