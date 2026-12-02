import Link from 'next/link';
import { requirePortfolioPageSession } from '@/app/(workspace)/auth-guard';
import { getActivePortfolioContext } from '@/application/workspace/active-portfolio';
import { TradePanels } from '@/components/trades/trade-panels';
import { EmptyPortfolioNotice } from '@/components/workspace/empty-portfolio-notice';
import { container } from '@/composition/container';

export const dynamic = 'force-dynamic';

export default async function TradesPage() {
  const session = await requirePortfolioPageSession();
  const [portfolioContext, catalog] = await Promise.all([
    getActivePortfolioContext(session.token),
    container.catalogService.getSnapshot(),
  ]);

  if (!portfolioContext.activePortfolio) {
    return <EmptyPortfolioNotice section="Сделки FIFO и история операций" />;
  }

  const active = portfolioContext.activePortfolio;
  const [activity, transactions] = await Promise.all([
    container.tradeService.getTradeActivity(session.token, active.portfolioId),
    container.tradeService.listTransactions(session.token, active.portfolioId),
  ]);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border)] pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
            Сделки и история · {active.name}
          </h1>
          <p className="mt-1.5 text-sm text-[var(--ink-muted)]">
            Покупки и продажи акций, ETF и криптовалют с расчётом FIFO и комиссий в Oracle{' '}
            <code className="font-mono-tabular text-[var(--ink)]">pkg_ledger</code>.
          </p>
        </div>
        <Link
          href="/csv"
          className="inline-flex h-9 items-center border border-[var(--border)] bg-[var(--surface)] px-3.5 text-xs font-medium hover:border-[var(--ink)]"
        >
          Импорт / Экспорт CSV
        </Link>
      </div>

      <TradePanels
        portfolioId={active.portfolioId}
        fifoComplete={activity.fifoComplete}
        positions={activity.positions}
        balances={activity.balances}
        realizedResults={activity.realizedResults}
        transactions={transactions}
        instruments={catalog.instruments}
      />
    </div>
  );
}
