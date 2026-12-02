import { requirePortfolioPageSession } from '@/app/(workspace)/auth-guard';
import { getActivePortfolioContext } from '@/application/workspace/active-portfolio';
import { CashPanels } from '@/components/cash/cash-panels';
import { EmptyPortfolioNotice } from '@/components/workspace/empty-portfolio-notice';
import { container } from '@/composition/container';

export const dynamic = 'force-dynamic';

export default async function CashPage() {
  const session = await requirePortfolioPageSession();
  const [portfolioContext, catalog] = await Promise.all([
    getActivePortfolioContext(session.token),
    container.catalogService.getSnapshot(),
  ]);

  if (!portfolioContext.activePortfolio) {
    return <EmptyPortfolioNotice section="Деньги и обмен валют" />;
  }

  const active = portfolioContext.activePortfolio;
  const [activity, exchanges] = await Promise.all([
    container.cashService.getCashActivity(session.token, active.portfolioId),
    container.cashService.getExchangeHistory(session.token, active.portfolioId),
  ]);

  return (
    <div className="space-y-8">
      <div className="border-b border-[var(--border)] pb-5">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          Деньги и обмен валют · {active.name}
        </h1>
        <p className="mt-1.5 text-sm text-[var(--ink-muted)]">
          Остатки считаются сервером Oracle из операций без скрытого автообмена. Оценка на
          дату не меняет фактический баланс.
        </p>
      </div>

      <CashPanels
        portfolioId={active.portfolioId}
        baseCurrency={active.baseCurrency}
        balances={activity.balances}
        operations={activity.operations}
        exchanges={exchanges}
        currencies={catalog.currencies}
      />
    </div>
  );
}
