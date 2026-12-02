import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { redirect } from 'next/navigation';
import { getVerifiedSession } from '@/application/auth/current-session';
import { formatMoney, formatQty } from '@/application/formatters';
import { getActivePortfolioContext } from '@/application/workspace/active-portfolio';
import { StatusBadge } from '@/components/ui/status-badge';
import { container } from '@/composition/container';
import { formatRoleLabel } from '@/domain/auth/types';

export const dynamic = 'force-dynamic';

export default async function DashboardPage() {
  const [sessionState, catalog] = await Promise.all([
    getVerifiedSession(),
    container.catalogService.getSnapshot(),
  ]);

  if (sessionState.status !== 'authenticated') {
    redirect('/login');
  }

  const { identity, token } = sessionState.session;
  if (identity.role === 'Admin') {
    redirect('/admin');
  }

  const portfolioContext = await getActivePortfolioContext(token);
  const active = portfolioContext.activePortfolio;

  const tradeActivity = active
    ? await container.tradeService.getTradeActivity(token, active.portfolioId)
    : null;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border)] pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
            Обзор рабочей среды
          </h1>
          <p className="mt-1.5 text-sm text-[var(--ink-muted)]">
            {identity.displayName} · {formatRoleLabel(identity.role)} ·{' '}
            <code className="font-mono-tabular text-[var(--ink)]">
              {catalog.server.databaseName} / {catalog.server.sessionUser}
            </code>
          </p>
        </div>
        <StatusBadge tone="gain">ORACLE CONNECTED</StatusBadge>
      </div>

      {/* сводка активного портфеля */}
      {active && tradeActivity ? (
        <section className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4 border border-[var(--border)] bg-[var(--surface)] p-5">
            <div>
              <div className="text-xs text-[var(--ink-muted)] uppercase">Активный портфель</div>
              <div className="mt-1 flex flex-wrap items-center gap-2.5">
                <span className="text-xl font-semibold">{active.name}</span>
                <StatusBadge tone="accent">{active.baseCurrency}</StatusBadge>
                {active.clientLabel ? (
                  <StatusBadge tone="neutral">Клиент: {active.clientLabel}</StatusBadge>
                ) : null}
              </div>
            </div>

            <div className="flex flex-wrap gap-3">
              <Link
                href="/cash"
                className="inline-flex h-10 items-center gap-1.5 border border-[var(--border)] bg-[var(--surface-elevated)] px-4 text-xs font-medium hover:border-[var(--ink)]"
              >
                <span>Деньги и обмен</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
              <Link
                href="/csv"
                className="inline-flex h-10 items-center gap-1.5 border border-[var(--border)] bg-[var(--surface-elevated)] px-4 text-xs font-medium hover:border-[var(--ink)]"
              >
                <span>CSV импорт / экспорт</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
              <Link
                href="/trades"
                className="inline-flex h-10 items-center gap-1.5 border border-[var(--accent)] bg-[var(--accent)] px-4 text-xs font-semibold text-[var(--accent-ink)]"
              >
                <span>Сделки FIFO</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>

          <div className="grid grid-cols-1 border border-[var(--border)] bg-[var(--surface)] md:grid-cols-3">
            <div className="border-b border-[var(--border)] p-5 md:border-r md:border-b-0">
              <div className="text-xs text-[var(--ink-muted)] uppercase">Денежные остатки</div>
              <div className="mt-2 space-y-1">
                {tradeActivity.balances.length === 0 ? (
                  <div className="font-mono-tabular text-sm text-[var(--ink-muted)]">0.00</div>
                ) : (
                  tradeActivity.balances.map((b) => (
                    <div key={b.currency} className="font-mono-tabular text-lg font-semibold">
                      {formatMoney(b.balance, b.currency)}
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="border-b border-[var(--border)] p-5 md:border-r md:border-b-0">
              <div className="text-xs text-[var(--ink-muted)] uppercase">Открытые позиции</div>
              <div className="font-mono-tabular mt-2 text-2xl font-semibold">
                {tradeActivity.positions.filter((p) => p.quantity > 0).length}
              </div>
              <div className="mt-1 text-xs text-[var(--ink-muted)]">
                Всего инструментов в портфеле: {tradeActivity.positions.length}
              </div>
            </div>

            <div className="p-5">
              <div className="text-xs text-[var(--ink-muted)] uppercase">Состояние FIFO</div>
              <div className="mt-2">
                <StatusBadge tone={tradeActivity.fifoComplete ? 'gain' : 'warn'}>
                  {tradeActivity.fifoComplete ? 'История полная' : 'Неполная история'}
                </StatusBadge>
              </div>
              <div className="mt-2 text-xs text-[var(--ink-muted)]">
                Закрытых продаж: {tradeActivity.realizedResults.length}
              </div>
            </div>
          </div>

          {tradeActivity.positions.length > 0 ? (
            <div className="border border-[var(--border)] bg-[var(--surface)]">
              <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3.5">
                <h2 className="text-sm font-semibold tracking-wider uppercase">
                  Текущие позиции портфеля
                </h2>
                <Link
                  href="/trades"
                  className="text-xs text-[var(--ink-muted)] underline underline-offset-4 hover:text-[var(--ink)]"
                >
                  Открыть сделки
                </Link>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-[var(--border)] bg-[var(--surface-elevated)] text-xs text-[var(--ink-muted)] uppercase">
                      <th className="px-5 py-3 font-medium">Тикер</th>
                      <th className="px-5 py-3 font-medium">Наименование</th>
                      <th className="px-5 py-3 text-right font-medium">Количество</th>
                      <th className="px-5 py-3 text-right font-medium">Средняя себест. FIFO</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {tradeActivity.positions.map((pos) => (
                      <tr key={pos.assetId}>
                        <td className="font-mono-tabular px-5 py-3 font-semibold">{pos.ticker}</td>
                        <td className="px-5 py-3">{pos.name}</td>
                        <td className="font-mono-tabular px-5 py-3 text-right">
                          {formatQty(pos.quantity)}
                        </td>
                        <td className="font-mono-tabular px-5 py-3 text-right">
                          {formatMoney(pos.averageBuyPrice, pos.currency, 4)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </section>
      ) : (
        <section className="border border-[var(--border)] bg-[var(--surface)] p-6">
          <h2 className="text-base font-semibold">Создайте первый портфель</h2>
          <p className="mt-1.5 text-sm text-[var(--ink-muted)]">
            Пока портфелей нет. Создайте личный или клиентский портфель, чтобы начать вносить
            деньги и сделки FIFO.
          </p>
          <Link
            href="/portfolios"
            className="mt-4 inline-flex h-10 items-center gap-2 border border-[var(--accent)] bg-[var(--accent)] px-4 text-xs font-semibold text-[var(--accent-ink)]"
          >
            <span>Открыть «Портфели»</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </section>
      )}

      {/* справочник инструментов из pkg_reference */}
      <section className="border border-[var(--border)] bg-[var(--surface)]">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3.5">
          <h2 className="text-sm font-semibold tracking-wider uppercase">
            Справочник инструментов (Oracle pkg_reference)
          </h2>
          <span className="font-mono-tabular text-xs text-[var(--ink-muted)]">
            {catalog.instruments.length} поз. · {catalog.server.serverTime}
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
    </div>
  );
}
