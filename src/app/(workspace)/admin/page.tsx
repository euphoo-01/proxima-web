import { redirect } from 'next/navigation';
import { getVerifiedSession } from '@/application/auth/current-session';
import { AdminArchivePanel } from '@/components/admin/admin-archive-panel';
import { AdminAuditPanel } from '@/components/admin/admin-audit-panel';
import { AdminUsersPanel } from '@/components/admin/admin-users-panel';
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
  const [catalog, stats, users, archivedPortfolios, auditEntries, readiness, runs] =
    await Promise.all([
      container.catalogService.getSnapshot(),
      container.adminService.getStatistics(token),
      container.adminService.listUsers(token),
      container.adminService.listArchivedPortfolios(token),
      container.adminService.listFilteredAudit(token, { offset: 0, limit: 20 }),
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
            {identity.displayName} (@{identity.login}) · Роль подтверждена через{' '}
            <code className="font-mono-tabular text-[var(--ink)]">pkg_auth.require_admin</code> ·{' '}
            <code className="font-mono-tabular text-[var(--ink)]">
              {catalog.server.databaseName} / {catalog.server.sessionUser}
            </code>
          </p>
        </div>
        <StatusBadge tone="accent">UC19–UC23 · UC27–UC28</StatusBadge>
      </div>

      {/* статистика системы UC22 */}
      <section className="grid grid-cols-1 border border-[var(--border)] bg-[var(--surface)] sm:grid-cols-2 lg:grid-cols-4">
        <div className="border-b border-[var(--border)] p-5 sm:border-r lg:border-b-0">
          <div className="text-xs text-[var(--ink-muted)] uppercase">Пользователи</div>
          <div className="font-mono-tabular mt-2 text-xl font-semibold">
            {stats.activeUserCount} / {stats.userCount}
          </div>
          <div className="mt-1 text-xs text-[var(--ink-muted)]">активных / всего</div>
        </div>

        <div className="border-b border-[var(--border)] p-5 lg:border-r lg:border-b-0">
          <div className="text-xs text-[var(--ink-muted)] uppercase">Портфели</div>
          <div className="font-mono-tabular mt-2 text-xl font-semibold">
            {stats.activePortfolioCount} / {stats.archivedPortfolioCount}
          </div>
          <div className="mt-1 text-xs text-[var(--ink-muted)]">активных / в архиве</div>
        </div>

        <div className="border-b border-[var(--border)] p-5 sm:border-r sm:border-b-0">
          <div className="text-xs text-[var(--ink-muted)] uppercase">Операции и аудит</div>
          <div className="font-mono-tabular mt-2 text-xl font-semibold">
            {stats.transactionCount} / {stats.auditCount}
          </div>
          <div className="mt-1 text-xs text-[var(--ink-muted)]">операций / записей аудита</div>
        </div>

        <div className="p-5">
          <div className="text-xs text-[var(--ink-muted)] uppercase">Справочники каталога</div>
          <div className="font-mono-tabular mt-2 text-xl font-semibold">
            {catalog.currencies.length} валют · {catalog.instruments.length} инстр.
          </div>
          <div className="font-mono-tabular mt-1 text-[11px] text-[var(--ink-muted)]">
            {catalog.server.serverTime}
          </div>
        </div>
      </section>

      <AdminUsersPanel initialUsers={users} currentAdminLogin={identity.login} />

      <AdminArchivePanel initialArchived={archivedPortfolios} />

      <AdminAuditPanel initialEntries={auditEntries} users={users} />

      <AdminMarketSync />

      <AdminMlPanel initialReadiness={readiness} initialRuns={runs} />
    </div>
  );
}
