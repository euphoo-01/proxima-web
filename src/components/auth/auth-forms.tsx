'use client';

import { useActionState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { loginAction, registerAction, type AuthActionState } from '@/app/(auth)/actions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

const INITIAL_STATE: AuthActionState = {};

export function LoginForm({ revokedNotice }: { revokedNotice?: boolean }) {
  const [state, formAction, isPending] = useActionState(loginAction, INITIAL_STATE);

  return (
    <form action={formAction} className="space-y-5">
      {revokedNotice ? (
        <div
          className="border border-[var(--warn)] bg-[var(--surface-elevated)] px-4 py-3 text-xs text-[var(--warn)]"
          role="status"
        >
          Сессия была завершена или заблокирована администратором. Выполните вход повторно.
        </div>
      ) : null}

      {state.error ? (
        <div
          className="border border-[var(--loss)] bg-[var(--surface-elevated)] px-4 py-3 text-xs text-[var(--loss)]"
          role="alert"
        >
          {state.error}
        </div>
      ) : null}

      <Input
        name="login"
        label="Логин"
        placeholder="ivan_investor"
        autoComplete="username"
        required
        minLength={3}
        maxLength={64}
      />

      <Input
        name="password"
        type="password"
        label="Пароль"
        placeholder="Минимум 12 символов"
        autoComplete="current-password"
        required
        minLength={12}
        maxLength={128}
      />

      <Button type="submit" loading={isPending} className="w-full">
        <span>Войти в систему</span>
        <ArrowUpRight className="h-4 w-4" />
      </Button>
    </form>
  );
}

export function RegisterForm() {
  const [state, formAction, isPending] = useActionState(registerAction, INITIAL_STATE);

  return (
    <form action={formAction} className="space-y-5">
      {state.error ? (
        <div
          className="border border-[var(--loss)] bg-[var(--surface-elevated)] px-4 py-3 text-xs text-[var(--loss)]"
          role="alert"
        >
          {state.error}
        </div>
      ) : null}

      <Input
        name="displayName"
        label="Отображаемое имя"
        placeholder="Иван Петров"
        autoComplete="name"
        required
        minLength={2}
        maxLength={255}
      />

      <Input
        name="login"
        label="Логин"
        placeholder="ivan_petrov"
        hint="От 3 до 64 символов: латиница, цифры, точка, дефис или _"
        autoComplete="username"
        required
        minLength={3}
        maxLength={64}
      />

      <Input
        name="password"
        type="password"
        label="Пароль"
        placeholder="От 12 до 128 символов"
        hint="Требование Oracle PBKDF2-SHA256: от 12 символов"
        autoComplete="new-password"
        required
        minLength={12}
        maxLength={128}
      />

      <Input
        name="confirmPassword"
        type="password"
        label="Подтверждение пароля"
        placeholder="Повторите пароль"
        autoComplete="new-password"
        required
        minLength={12}
        maxLength={128}
      />

      <Button type="submit" loading={isPending} className="w-full">
        <span>Создать аккаунт инвестора</span>
        <ArrowUpRight className="h-4 w-4" />
      </Button>
    </form>
  );
}
