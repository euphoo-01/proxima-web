import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { redirect } from 'next/navigation';
import { getVerifiedSession } from '@/application/auth/current-session';
import { getActivePortfolioContext } from '@/application/workspace/active-portfolio';
import { DashboardAnalytics } from '@/components/analytics/dashboard-analytics';
import { StatusBadge } from '@/components/ui/status-badge';
import { container } from '@/composition/container';
import type { InstrumentVwapResult } from '@/domain/analytics/types';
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

  const [tradeActivity, periodAnalytics] = active
    ? await Promise.all([
        container.tradeService.getTradeActivity(token, active.portfolioId),
        container.analyticsService.getPortfolioPeriodAnalytics(token, active.portfolioId),
      ])
    : [null, null];

  const instrumentIdByPosKey: Record<string, string> = {};
  for (const inst of catalog.instruments) {
    instrumentIdByPosKey[`${inst.ticker}|${inst.currencyCode}`] = inst.instrumentId;
  }

  const vwapByInstrumentId: Record<string, InstrumentVwapResult> = {};
  if (tradeActivity && periodAnalytics) {
    const posIds = Array.from(
      new Set(
        tradeActivity.positions
          .map((p) => instrumentIdByPosKey[`${p.ticker}|${p.currency}`])
          .filter((id): id is string => Boolean(id))
      )
    );
    const vwapPairs = await Promise.all(
      posIds.map(async (id) => {
        try {
          const vwap = await container.analyticsService.getInstrumentVwap(
            token,
            id,
            periodAnalytics.fromDate,
            periodAnalytics.toDate
          );
          return [id, vwap] as const;
        } catch {
          return null;
        }
      })
    );
    for (const pair of vwapPairs) {
      if (pair) vwapByInstrumentId[pair[0]] = pair[1];
    }
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border)] pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
            Аналитический обзор · {active ? active.name : 'Рабочая среда'}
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

      {active && tradeActivity && periodAnalytics ? (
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
                href="/instruments"
                className="inline-flex h-10 items-center gap-1.5 border border-[var(--border)] bg-[var(--surface-elevated)] px-4 text-xs font-medium hover:border-[var(--ink)]"
              >
                <span>Каталог API</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
              <Link
                href="/csv"
                className="inline-flex h-10 items-center gap-1.5 border border-[var(--border)] bg-[var(--surface-elevated)] px-4 text-xs font-medium hover:border-[var(--ink)]"
              >
                <span>CSV</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
              <Link
                href="/taxes"
                className="inline-flex h-10 items-center gap-1.5 border border-[var(--border)] bg-[var(--surface-elevated)] px-4 text-xs font-medium hover:border-[var(--ink)]"
              >
                <span>Налоги РБ</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
              <Link
                href="/goals"
                className="inline-flex h-10 items-center gap-1.5 border border-[var(--border)] bg-[var(--surface-elevated)] px-4 text-xs font-medium hover:border-[var(--ink)]"
              >
                <span>Цели</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
              <Link
                href="/ml"
                className="inline-flex h-10 items-center gap-1.5 border border-[var(--border)] bg-[var(--surface-elevated)] px-4 text-xs font-medium hover:border-[var(--ink)]"
              >
                <span>ML-аналитика</span>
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

          <DashboardAnalytics
            portfolioId={active.portfolioId}
            baseCurrency={active.baseCurrency}
            fifoComplete={tradeActivity.fifoComplete}
            balances={tradeActivity.balances}
            positions={tradeActivity.positions}
            instrumentIdByPosKey={instrumentIdByPosKey}
            initialAnalytics={periodAnalytics}
            initialVwapByInstrumentId={vwapByInstrumentId}
            currencies={catalog.currencies.map((c) => c.code)}
          />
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
    </div>
  );
}
