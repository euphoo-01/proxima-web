import { requirePortfolioPageSession } from '@/app/(workspace)/auth-guard';
import { getActivePortfolioContext } from '@/application/workspace/active-portfolio';
import { CsvWorkspace } from '@/components/csv/csv-workspace';
import { EmptyPortfolioNotice } from '@/components/workspace/empty-portfolio-notice';
import { container } from '@/composition/container';

export const dynamic = 'force-dynamic';

export default async function CsvPage() {
  const session = await requirePortfolioPageSession();
  const [portfolioContext, catalog] = await Promise.all([
    getActivePortfolioContext(session.token),
    container.catalogService.getSnapshot(),
  ]);

  if (!portfolioContext.activePortfolio) {
    return <EmptyPortfolioNotice section="Импорт / Экспорт CSV и разбор дубликатов" />;
  }

  const active = portfolioContext.activePortfolio;
  const initialDuplicateGroups = await container.duplicatesService.listGroups(
    session.token,
    active.portfolioId
  );

  return (
    <div className="space-y-8">
      <div className="border-b border-[var(--border)] pb-5">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          Импорт / Экспорт CSV · {active.name}
        </h1>
        <p className="mt-1.5 text-sm text-[var(--ink-muted)]">
          Пакетная загрузка и правка строк через Oracle{' '}
          <code className="font-mono-tabular text-[var(--ink)]">pkg_csv</code>, групповой разбор
          возможных дубликатов (<code className="font-mono-tabular text-[var(--ink)]">pkg_duplicates</code>)
          и канонический экспорт в UTF-8 без BOM.
        </p>
      </div>

      <CsvWorkspace
        portfolioId={active.portfolioId}
        portfolioName={active.name}
        instruments={catalog.instruments}
        initialDuplicateGroups={initialDuplicateGroups}
      />
    </div>
  );
}
