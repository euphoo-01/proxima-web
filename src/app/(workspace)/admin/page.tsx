import { redirect } from 'next/navigation';
import { getVerifiedSession } from '@/application/auth/current-session';
import { AdminMarketSync } from '@/components/market/admin-market-sync';
import { AdminMlPanel } from '@/components/ml/admin-ml-panel';
import { StatusBadge } from '@/components/ui/status-badge';
import { container } from '@/composition/container';

export const dynamic = 'force-dynamic';

export default async function AdminPage() {
  const sessionState = await getVerifiedSession();

  if (sessionState.status !== 'authenticated') {
    redirect('/login');
  }

  // неадмина сразу разворачиваем обратно в инвесторский кабинет
  if (sessionState.session.identity.role !== 'Admin') {
    redirect('/dashboard');
  }

  const { identity, token } = sessionState.session;
  const [catalog, readiness, runs] = await Promise.all([
    container.catalogService.getSnapshot(),
    container.mlService.listInstrumentReadiness(token),
    container.mlService.listTrainingRuns(token, 30),
  ]);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border)] pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
            Панель администратора
          </h1>
          <p className="mt-1.5 text-sm text-[var(--ink-muted)]">
            Роль подтверждена через{' '}
            <code className="font-mono-tabular text-[var(--ink)]">pkg_auth.user_role</code>.
          </p>
        </div>
        <StatusBadge tone="accent">ADMIN ACCESS</StatusBadge>
      </div>

      <section className="grid grid-cols-1 border border-[var(--border)] bg-[var(--surface)] md:grid-cols-3">
        <div className="border-b border-[var(--border)] p-5 md:border-r md:border-b-0">
          <div className="text-xs text-[var(--ink-muted)] uppercase">Администратор</div>
          <div className="mt-2 text-lg font-semibold">{identity.displayName}</div>
          <div className="font-mono-tabular mt-1 text-xs text-[var(--ink-muted)]">
            @{identity.login}
          </div>
        </div>

        <div className="border-b border-[var(--border)] p-5 md:border-r md:border-b-0">
          <div className="text-xs text-[var(--ink-muted)] uppercase">СУБД Oracle</div>
          <div className="font-mono-tabular mt-2 text-lg font-semibold">
            {catalog.server.databaseName}
          </div>
          <div className="font-mono-tabular mt-1 text-xs text-[var(--ink-muted)]">
            Сессия: {catalog.server.sessionUser}
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs text-[var(--ink-muted)] uppercase">Справочники</div>
          <div className="font-mono-tabular mt-2 text-lg font-semibold">
            {catalog.currencies.length} валют · {catalog.instruments.length} инстр.
          </div>
          <div className="font-mono-tabular mt-1 text-xs text-[var(--ink-muted)]">
            {catalog.server.serverTime}
          </div>
        </div>
      </section>

      <AdminMarketSync />

      <AdminMlPanel initialReadiness={readiness} initialRuns={runs} />

      <section className="border border-[var(--border)] bg-[var(--surface)] p-5">
        <h2 className="text-sm font-semibold tracking-wider uppercase">
          Контур администрирования (T08)
        </h2>
        <p className="mt-2 text-sm text-[var(--ink-muted)]">
          На этапе T08 здесь откроются управление пользователями/ролями, блокировка с отзывом
          сессий, журнал аудита и управление архивом портфелей.
        </p>
      </section>
    </div>
  );
}
