import { requirePortfolioPageSession } from '@/app/(workspace)/auth-guard';
import { getActivePortfolioContext } from '@/application/workspace/active-portfolio';
import { MlWorkspace } from '@/components/ml/ml-workspace';
import { container } from '@/composition/container';
import type { MlPriceForecastDetail } from '@/domain/ml/types';

export const dynamic = 'force-dynamic';

export default async function MlPage({
  searchParams,
}: {
  searchParams: Promise<{ instrument?: string; tab?: string }>;
}) {
  const [session, sp] = await Promise.all([requirePortfolioPageSession(), searchParams]);
  const portfolioContext = await getActivePortfolioContext(session.token);
  const activePortfolio = portfolioContext.activePortfolio;

  const [forecasts, clustering, catalog, tradeActivity] = await Promise.all([
    container.mlService.listLatestForecasts(session.token),
    container.mlService.getLatestClustering(session.token),
    container.catalogService.getSnapshot(),
    activePortfolio
      ? container.tradeService.getTradeActivity(session.token, activePortfolio.portfolioId)
      : Promise.resolve(null),
  ]);

  const idByKey = new Map<string, string>();
  for (const inst of catalog.instruments) {
    idByKey.set(`${inst.ticker}|${inst.currencyCode}`, inst.instrumentId);
  }

  const heldInstrumentIds = tradeActivity
    ? Array.from(
        new Set(
          tradeActivity.positions
            .filter((pos) => pos.quantity > 0)
            .map((pos) => idByKey.get(`${pos.ticker}|${pos.currency}`))
            .filter((id): id is string => Boolean(id))
        )
      )
    : [];

  // формируем единый перечень выбора инструментов: обученные модели + активы активного портфеля
  const optionMap = new Map<
    string,
    { instrumentId: string; ticker: string; name: string; currency: string; trained: boolean }
  >();
  for (const f of forecasts) {
    optionMap.set(f.instrumentId, {
      instrumentId: f.instrumentId,
      ticker: f.ticker,
      name: f.instrumentName,
      currency: f.currency,
      trained: true,
    });
  }
  for (const id of heldInstrumentIds) {
    if (!optionMap.has(id)) {
      const cat = catalog.instruments.find((i) => i.instrumentId === id);
      if (cat) {
        optionMap.set(id, {
          instrumentId: cat.instrumentId,
          ticker: cat.ticker,
          name: cat.name,
          currency: cat.currencyCode,
          trained: false,
        });
      }
    }
  }

  const selectableInstruments = Array.from(optionMap.values());
  const requestedId = sp.instrument?.toUpperCase() ?? null;
  const initialInstrumentId =
    (requestedId && /^[A-F0-9]{32}$/.test(requestedId) ? requestedId : null) ??
    selectableInstruments[0]?.instrumentId ??
    catalog.instruments[0]?.instrumentId ??
    null;

  let initialForecast: MlPriceForecastDetail | null = null;
  if (initialInstrumentId) {
    try {
      initialForecast = await container.mlService.getInstrumentForecast(
        session.token,
        initialInstrumentId
      );
    } catch {
      initialForecast = null;
    }
  }

  const initialTab = sp.tab === 'clustering' ? 'clustering' : 'forecast';

  return (
    <div className="space-y-8">
      <div className="border-b border-[var(--border)] pb-5">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          ML-аналитика · {activePortfolio ? activePortfolio.name : 'Каталог инструментов'}
        </h1>
        <p className="mt-1.5 text-sm text-[var(--ink-muted)]">
          Чтение сохранённых результатов Oracle Machine Learning (`DBMS_DATA_MINING`): 5-дневный
          прогноз цены GLM Ridge (ML-1) и кластеризация активов по риску/доходности K-Means (ML-3).
          Запуск обучения выполняется администратором.
        </p>
      </div>

      <MlWorkspace
        selectableInstruments={selectableInstruments}
        heldInstrumentIds={heldInstrumentIds}
        forecasts={forecasts}
        initialForecast={initialForecast}
        clustering={clustering}
        initialTab={initialTab}
      />
    </div>
  );
}
