import { requirePortfolioPageSession } from '@/app/(workspace)/auth-guard';
import { getActivePortfolioContext } from '@/application/workspace/active-portfolio';
import { PortfolioPanels } from '@/components/portfolios/portfolio-panels';
import { container } from '@/composition/container';

export const dynamic = 'force-dynamic';

export default async function PortfoliosPage() {
  const session = await requirePortfolioPageSession();

  const [portfolioContext, catalog] = await Promise.all([
    getActivePortfolioContext(session.token),
    container.catalogService.getSnapshot(),
  ]);

  const assets = portfolioContext.activePortfolio
    ? await container.portfolioService.listAssets(
        session.token,
        portfolioContext.activePortfolio.portfolioId
      )
    : [];

  return (
    <div className="space-y-8">
      <div className="border-b border-[var(--border)] pb-5">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          Управление портфелями
        </h1>
        <p className="mt-1.5 text-sm text-[var(--ink-muted)]">
          Создание, выбор, редактирование и архивирование через{' '}
          <code className="font-mono-tabular text-[var(--ink)]">pkg_portfolios</code> в Oracle.
        </p>
      </div>

      <PortfolioPanels
        role={session.identity.role}
        portfolios={portfolioContext.portfolios}
        activePortfolio={portfolioContext.activePortfolio}
        assets={assets}
        currencies={catalog.currencies}
      />
    </div>
  );
}
