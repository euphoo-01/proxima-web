import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getVerifiedSession } from '@/application/auth/current-session';
import { RegisterForm } from '@/components/auth/auth-forms';
import { ProximaMark } from '@/components/ui/proxima-mark';
import { ThemeToggle } from '@/components/ui/theme-toggle';

export const dynamic = 'force-dynamic';

export default async function RegisterPage() {
  const sessionState = await getVerifiedSession();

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
        <div className="grid w-full max-w-[920px] grid-cols-1 border border-[var(--border)] bg-[var(--surface)] md:grid-cols-12">
          <div className="flex flex-col justify-between border-b border-[var(--border)] p-8 md:col-span-5 md:border-r md:border-b-0">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">Регистрация инвестора</h1>
              <p className="mt-3 text-sm leading-relaxed text-[var(--ink-muted)]">
                Новому пользователю автоматически назначается роль{' '}
                <strong className="font-medium text-[var(--ink)]">Частный инвестор</strong>.
                Права финансового консультанта или администратора выдаются только через
                панель администратора в Oracle.
              </p>
            </div>
            <div className="mt-8 border-t border-[var(--border)] pt-4 text-xs text-[var(--ink-muted)]">
              Уже есть аккаунт?{' '}
              <Link
                href="/login"
                className="font-medium text-[var(--ink)] underline underline-offset-4 hover:text-[var(--accent)]"
              >
                Войти
              </Link>
            </div>
          </div>

          <div className="p-8 md:col-span-7">
            <RegisterForm />
          </div>
        </div>
      </main>
    </div>
  );
}
