import Link from 'next/link';
import { redirect } from 'next/navigation';
import { LogOut } from 'lucide-react';
import { logoutAction } from '@/app/(auth)/actions';
import { getVerifiedSession } from '@/application/auth/current-session';
import { formatRoleLabel, type UserRole } from '@/domain/auth/types';
import { ProximaMark } from '@/components/ui/proxima-mark';
import { StatusBadge } from '@/components/ui/status-badge';
import { ThemeToggle } from '@/components/ui/theme-toggle';

interface NavItem {
  label: string;
  href: string;
  available: boolean;
  sliceTag?: string;
}

function getNavigation(role: UserRole): NavItem[] {
  if (role === 'Admin') {
    return [
      { label: 'Администрирование', href: '/admin', available: true },
      { label: 'Пользователи и роли', href: '/admin#users', available: false, sliceTag: 'T08' },
      { label: 'Журнал аудита', href: '/admin#audit', available: false, sliceTag: 'T08' },
      { label: 'Архив и статистика', href: '/admin#archive', available: false, sliceTag: 'T08' },
      { label: 'Котировки и курсы НБРБ', href: '/admin#market', available: false, sliceTag: 'T08' },
      { label: 'Обучение ML-моделей', href: '/admin#ml', available: false, sliceTag: 'T07' },
    ];
  }

  return [
    { label: 'Обзор', href: '/dashboard', available: true },
    { label: 'Портфели', href: '/dashboard#portfolios', available: false, sliceTag: 'T02' },
    { label: 'Деньги и обмен валют', href: '/dashboard#cash', available: false, sliceTag: 'T02' },
    { label: 'Сделки FIFO', href: '/dashboard#trades', available: false, sliceTag: 'T02' },
    { label: 'Импорт / Экспорт CSV', href: '/dashboard#csv', available: false, sliceTag: 'T03' },
    { label: 'Налоги РБ', href: '/dashboard#taxes', available: false, sliceTag: 'T05' },
    { label: 'Финансовые цели', href: '/dashboard#goals', available: false, sliceTag: 'T06' },
    { label: 'ML-аналитика', href: '/dashboard#ml', available: false, sliceTag: 'T07' },
    { label: 'Отчёты PDF', href: '/dashboard#pdf', available: false, sliceTag: 'T09' },
    { label: 'Настройки', href: '/dashboard#settings', available: false, sliceTag: 'T08' },
  ];
}

export default async function WorkspaceLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const sessionState = await getVerifiedSession();

  if (sessionState.status === 'unauthenticated') {
    const suffix = sessionState.reason === 'revoked' ? '?reason=revoked' : '';
    redirect(`/login${suffix}`);
  }

  if (sessionState.status === 'db_unavailable') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg)] p-6 text-[var(--ink)]">
        <div className="w-full max-w-lg border border-[var(--loss)] bg-[var(--surface)] p-8">
          <h1 className="text-lg font-semibold">Oracle Database недоступна</h1>
          <p className="mt-3 text-sm text-[var(--ink-muted)]">{sessionState.message}</p>
        </div>
      </div>
    );
  }

  const { identity } = sessionState.session;
  const navItems = getNavigation(identity.role);
  const homeHref = identity.role === 'Admin' ? '/admin' : '/dashboard';

  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg)] text-[var(--ink)]">
      {/* ячейковый верхний бар рабочей среды */}
      <header className="border-b border-[var(--border)] bg-[var(--surface)]">
        <div className="flex flex-wrap items-stretch justify-between">
          <Link
            href={homeHref}
            className="flex items-center border-r border-[var(--border)] pr-5"
          >
            <ProximaMark size={52} />
            <div className="px-4 py-2">
              <span className="block text-sm font-semibold tracking-wider uppercase">
                PROXIMA
              </span>
              <span className="font-mono-tabular block text-[11px] text-[var(--ink-muted)]">
                WORKSPACE
              </span>
            </div>
          </Link>

          <div className="ml-auto flex flex-wrap items-stretch">
            <div className="flex items-center gap-3 border-l border-[var(--border)] px-4 py-2">
              <div className="text-right">
                <div className="text-sm font-medium">{identity.displayName}</div>
                <div className="font-mono-tabular text-[11px] text-[var(--ink-muted)]">
                  @{identity.login}
                </div>
              </div>
              <StatusBadge tone="accent">{formatRoleLabel(identity.role)}</StatusBadge>
            </div>

            <div className="flex items-center border-l border-[var(--border)] px-3">
              <ThemeToggle />
            </div>

            <form action={logoutAction} className="flex items-stretch">
              <button
                type="submit"
                className="inline-flex cursor-pointer items-center gap-2 border-l border-[var(--border)] px-5 text-xs font-medium tracking-wider uppercase transition-colors duration-150 hover:bg-[var(--surface-elevated)] hover:text-[var(--loss)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Выйти</span>
              </button>
            </form>
          </div>
        </div>
      </header>

      <div className="grid flex-1 grid-cols-1 lg:grid-cols-12">
        <aside className="border-b border-[var(--border)] bg-[var(--surface)] lg:col-span-3 lg:border-r lg:border-b-0 xl:col-span-2">
          <nav aria-label="Навигация рабочей области" className="divide-y divide-[var(--border)]">
            {navItems.map((item) =>
              item.available ? (
                <Link
                  key={item.label}
                  href={item.href}
                  className="flex items-center justify-between bg-[var(--surface-elevated)] px-5 py-3.5 text-sm font-medium text-[var(--ink)]"
                >
                  <span>{item.label}</span>
                  <span className="h-2 w-2 bg-[var(--accent)]" aria-hidden="true" />
                </Link>
              ) : (
                <div
                  key={item.label}
                  className="flex items-center justify-between px-5 py-3 text-sm text-[var(--ink-muted)]"
                >
                  <span>{item.label}</span>
                  {item.sliceTag ? (
                    <span className="font-mono-tabular border border-[var(--border)] px-1.5 py-0.5 text-[10px]">
                      {item.sliceTag}
                    </span>
                  ) : null}
                </div>
              )
            )}
          </nav>
        </aside>

        <main className="p-6 sm:p-8 lg:col-span-9 xl:col-span-10">{children}</main>
      </div>
    </div>
  );
}
