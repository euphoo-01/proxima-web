import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getVerifiedSession } from '@/application/auth/current-session';
import { LoginForm } from '@/components/auth/auth-forms';
import { ProximaMark } from '@/components/ui/proxima-mark';
import { ThemeToggle } from '@/components/ui/theme-toggle';

export const dynamic = 'force-dynamic';

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ reason?: string }>;
}) {
  const [sessionState, params] = await Promise.all([getVerifiedSession(), searchParams]);

  if (sessionState.status === 'authenticated') {
    redirect(sessionState.session.identity.role === 'Admin' ? '/admin' : '/dashboard');
  }

  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg)] text-[var(--ink)]">
      <header className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface)] px-6 py-3">
        <Link href="/" className="flex items-center gap-3">
          <ProximaMark size={32} />
          <span className="text-sm font-semibold tracking-wider uppercase">PROXIMA</span>
        </Link>
        <ThemeToggle />
      </header>

      <main className="mx-auto flex w-full max-w-[1120px] flex-1 items-center justify-center p-6">
        <div className="grid w-full max-w-[880px] grid-cols-1 border border-[var(--border)] bg-[var(--surface)] md:grid-cols-12">
          <div className="flex flex-col justify-between border-b border-[var(--border)] p-8 md:col-span-5 md:border-r md:border-b-0">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">Вход в рабочую среду</h1>
              <p className="mt-3 text-sm leading-relaxed text-[var(--ink-muted)]">
                Аутентификация выполняется напрямую через пакет{' '}
                <code className="font-mono-tabular text-[var(--ink)]">pkg_auth</code> в Oracle.
                Пароль проверяется серверным PBKDF2-SHA256, токен хранится в{' '}
                <code className="font-mono-tabular text-[var(--ink)]">httpOnly</code> cookie.
              </p>
            </div>
            <div className="mt-8 border-t border-[var(--border)] pt-4 text-xs text-[var(--ink-muted)]">
              Нет учётной записи?{' '}
              <Link
                href="/register"
                className="font-medium text-[var(--ink)] underline underline-offset-4 hover:text-[var(--accent)]"
              >
                Зарегистрироваться
              </Link>
            </div>
          </div>

          <div className="p-8 md:col-span-7">
            <LoginForm revokedNotice={params.reason === 'revoked'} />
          </div>
        </div>
      </main>
    </div>
  );
}
