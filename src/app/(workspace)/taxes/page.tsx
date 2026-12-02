import { requirePortfolioPageSession } from '@/app/(workspace)/auth-guard';
import { getActivePortfolioContext } from '@/application/workspace/active-portfolio';
import { TaxWorkspace } from '@/components/tax/tax-workspace';
import { EmptyPortfolioNotice } from '@/components/workspace/empty-portfolio-notice';
import { container } from '@/composition/container';

export const dynamic = 'force-dynamic';

export default async function TaxesPage() {
  const session = await requirePortfolioPageSession();
  const portfolioContext = await getActivePortfolioContext(session.token);

  if (!portfolioContext.activePortfolio) {
    return <EmptyPortfolioNotice section="Налоги РБ и контроль неполноты" />;
  }

  const active = portfolioContext.activePortfolio;
  const currentYear = new Date().getUTCFullYear();
  const initialReport = await container.taxService.calculatePortfolioTax(session.token, {
    portfolioId: active.portfolioId,
    taxYear: currentYear,
    profile: 'INDIVIDUAL',
    cryptoRegime: 'FOREIGN_13',
  });

  return (
    <div className="space-y-8">
      <div className="border-b border-[var(--border)] pb-5">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          Налоги РБ · {active.name}
        </h1>
        <p className="mt-1.5 text-sm text-[var(--ink-muted)]">
          Переоценка покупок FIFO и продаж в BYN по историческим курсам НБРБ в Oracle{' '}
          <code className="font-mono-tabular text-[var(--ink)]">pkg_tax</code> с явной проверкой
          полноты данных.
        </p>
      </div>

      <TaxWorkspace portfolioId={active.portfolioId} initialReport={initialReport} />
    </div>
  );
}
