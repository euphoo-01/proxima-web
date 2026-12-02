import { redirect } from 'next/navigation';
import { getVerifiedSession } from '@/application/auth/current-session';
import { CatalogWorkspace } from '@/components/market/catalog-workspace';
import { container } from '@/composition/container';

export const dynamic = 'force-dynamic';

export default async function InstrumentsPage() {
  const sessionState = await getVerifiedSession();
  if (sessionState.status !== 'authenticated') {
    const suffix =
      sessionState.status === 'unauthenticated' && sessionState.reason === 'revoked'
        ? '?reason=revoked'
        : '';
    redirect(`/login${suffix}`);
  }

  const initialPage = await container.marketService.searchLocalCatalog(sessionState.session.token, {
    limit: 50,
    offset: 0,
  });

  return (
    <div className="space-y-8">
      <div className="border-b border-[var(--border)] pb-5">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          Каталог инструментов и рыночные данные
        </h1>
        <p className="mt-1.5 text-sm text-[var(--ink-muted)]">
          Неограниченный каталог в трёх фиксированных категориях (
          <span className="font-mono-tabular text-[var(--ink)]">Stock</span>,{' '}
          <span className="font-mono-tabular text-[var(--ink)]">ETF</span>,{' '}
          <span className="font-mono-tabular text-[var(--ink)]">Cryptocurrency</span>) с подгрузкой
          по API Alpaca и Binance и синхронизацией курсов НБРБ.
        </p>
      </div>

      <CatalogWorkspace initialPage={initialPage} />
    </div>
  );
}
