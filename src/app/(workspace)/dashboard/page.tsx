import { redirect } from 'next/navigation';
import { getVerifiedSession } from '@/application/auth/current-session';
import { container } from '@/composition/container';
import { formatRoleLabel } from '@/domain/auth/types';
import { StatusBadge } from '@/components/ui/status-badge';

export const dynamic = 'force-dynamic';

export default async function DashboardPage() {
  // отрубаем кеш и параллельно забираем сессию и живые справочники из oracle
  const [sessionState, catalog] = await Promise.all([
    getVerifiedSession(),
    container.catalogService.getSnapshot(),
  ]);

  if (sessionState.status !== 'authenticated') {
    redirect('/login');
  }

  const { identity } = sessionState.session;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border)] pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
            Рабочая среда инвестора
          </h1>
          <p className="mt-1.5 text-sm text-[var(--ink-muted)]">
            Сессия подтверждена сервером Oracle. Все данные ниже загружены через{' '}
            <code className="font-mono-tabular text-[var(--ink)]">pkg_reference</code> под
            учётной записью{' '}
            <code className="font-mono-tabular text-[var(--ink)]">{catalog.server.sessionUser}</code>.
          </p>
        </div>
        <StatusBadge tone="gain">ORACLE CONNECTED</StatusBadge>
      </div>

      {/* срез идентичности и состояния сервера бд */}
      <section className="grid grid-cols-1 border border-[var(--border)] bg-[var(--surface)] md:grid-cols-3">
        <div className="border-b border-[var(--border)] p-5 md:border-r md:border-b-0">
          <div className="text-xs text-[var(--ink-muted)] uppercase">Активный пользователь</div>
          <div className="mt-2 text-lg font-semibold">{identity.displayName}</div>
          <div className="font-mono-tabular mt-1 text-xs text-[var(--ink-muted)]">
            @{identity.login} · {formatRoleLabel(identity.role)}
          </div>
        </div>

        <div className="border-b border-[var(--border)] p-5 md:border-r md:border-b-0">
          <div className="text-xs text-[var(--ink-muted)] uppercase">База и сессия</div>
          <div className="font-mono-tabular mt-2 text-lg font-semibold">
            {catalog.server.databaseName} / {catalog.server.sessionUser}
          </div>
          <div className="font-mono-tabular mt-1 text-xs text-[var(--ink-muted)]">
            ID: {identity.userId}
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs text-[var(--ink-muted)] uppercase">Серверное время Oracle</div>
          <div className="font-mono-tabular mt-2 text-lg font-semibold">
            {catalog.server.serverTime || '—'}
          </div>
          <div className="mt-1 text-xs text-[var(--ink-muted)]">
            Валют: {catalog.currencies.length} · Инструментов: {catalog.instruments.length}
          </div>
        </div>
      </section>

      {/* таблица справочника инструментов из pkg_reference */}
      <section className="border border-[var(--border)] bg-[var(--surface)]">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3.5">
          <h2 className="text-sm font-semibold tracking-wider uppercase">
            Справочник инструментов (Oracle pkg_reference)
          </h2>
          <span className="font-mono-tabular text-xs text-[var(--ink-muted)]">
            {catalog.instruments.length} поз.
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--surface-elevated)] text-xs text-[var(--ink-muted)] uppercase">
                <th className="px-5 py-3 font-medium">Тикер</th>
                <th className="px-5 py-3 font-medium">Наименование</th>
                <th className="px-5 py-3 font-medium">Класс</th>
                <th className="px-5 py-3 font-medium">Валюта</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {catalog.instruments.map((item) => (
                <tr key={item.instrumentId} className="hover:bg-[var(--surface-elevated)]">
                  <td className="font-mono-tabular px-5 py-3 font-semibold">{item.ticker}</td>
                  <td className="px-5 py-3">{item.name}</td>
                  <td className="px-5 py-3 text-[var(--ink-muted)]">{item.instrumentType}</td>
                  <td className="font-mono-tabular px-5 py-3">{item.currencyCode}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="border border-[var(--border)] bg-[var(--surface)] p-5">
        <h2 className="text-sm font-semibold tracking-wider uppercase">
          Следующие этапы реализации (T02–T09)
        </h2>
        <p className="mt-2 text-sm text-[var(--ink-muted)]">
          На следующем шаге T02 подключаем веб-модули портфелей, денежных счетов, обмена валют и
          сделок FIFO поверх уже готовых пакетов{' '}
          <code className="font-mono-tabular text-[var(--ink)]">pkg_portfolios</code> и{' '}
          <code className="font-mono-tabular text-[var(--ink)]">pkg_ledger</code>.
        </p>
      </section>
    </div>
  );
}
