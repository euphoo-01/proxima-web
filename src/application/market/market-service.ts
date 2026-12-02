import { NotFoundError, ValidationError } from '@/domain/errors';
import type { IExchangeRateProvider, IMarketDataProvider } from '@/domain/market/market-providers';
import type { IMarketRepository } from '@/domain/market/market-repository';
import type {
  ExternalInstrumentCandidate,
  ExternalSearchResult,
  InstrumentCategory,
  MarketInstrumentRecord,
  PriceHistoryPoint,
  SearchInstrumentsPage,
  SearchInstrumentsQuery,
  SyncCatalogReport,
  SyncInstrumentResult,
  SyncRatesReport,
} from '@/domain/market/types';
import { hexIdSchema } from '@/application/portfolios/portfolio-schemas';
import {
  daysBackSchema,
  ensureExternalCandidateSchema,
  instrumentCategorySchema,
  priceHistoryIntervalSchema,
  searchInstrumentsQuerySchema,
  syncCatalogBatchSchema,
} from './market-schemas';

function dateRangeDaysBack(daysBack: number): { fromDate: string; toDate: string } {
  const now = new Date();
  const from = new Date(now.getTime() - daysBack * 86_400_000);
  return {
    fromDate: from.toISOString().slice(0, 10),
    toDate: now.toISOString().slice(0, 10),
  };
}

export class MarketService {
  constructor(
    private readonly repository: IMarketRepository,
    private readonly providers: readonly IMarketDataProvider[],
    private readonly exchangeRateProvider: IExchangeRateProvider
  ) {}

  private pickProvidersForCategory(category?: InstrumentCategory | null): IMarketDataProvider[] {
    if (!category) return [...this.providers];
    return this.providers.filter((p) => p.supportedCategories.includes(category));
  }

  private pickProviderForCandidate(
    source: string,
    category: InstrumentCategory
  ): IMarketDataProvider | undefined {
    return (
      this.providers.find((p) => p.name === source) ??
      this.providers.find((p) => p.supportedCategories.includes(category))
    );
  }

  async searchLocalCatalog(
    token: string,
    query: SearchInstrumentsQuery = {}
  ): Promise<SearchInstrumentsPage> {
    const parsed = searchInstrumentsQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? 'Некорректные параметры поиска инструментов.'
      );
    }
    return this.repository.searchInstruments(token, parsed.data);
  }

  async getInstrumentById(
    token: string,
    instrumentId: string
  ): Promise<MarketInstrumentRecord | null> {
    const parsedId = hexIdSchema.safeParse(instrumentId);
    if (!parsedId.success) {
      throw new ValidationError('Некорректный идентификатор инструмента.');
    }
    return this.repository.getInstrumentById(token, parsedId.data);
  }

  async searchExternalCatalog(
    query: string,
    category?: InstrumentCategory | null,
    limit = 20
  ): Promise<ExternalSearchResult> {
    const cleanQuery = query.trim();
    if (cleanQuery.length > 100) {
      throw new ValidationError('Поисковый запрос не должен превышать 100 символов.');
    }
    if (category) {
      const catParsed = instrumentCategorySchema.safeParse(category);
      if (!catParsed.success) {
        throw new ValidationError('Неизвестная категория инструмента.');
      }
    }

    const targets = this.pickProvidersForCategory(category);
    const warnings: string[] = [];
    const collected: ExternalInstrumentCandidate[] = [];

    const settled = await Promise.all(
      targets.map(async (provider) => {
        if (!provider.isConfigured()) {
          warnings.push(`Провайдер ${provider.name}: API-ключи не настроены.`);
          return [] as ExternalInstrumentCandidate[];
        }
        try {
          return await provider.searchCatalog(cleanQuery, category, limit);
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'ошибка запроса';
          warnings.push(`Провайдер ${provider.name} временно недоступен (${msg}).`);
          return [] as ExternalInstrumentCandidate[];
        }
      })
    );

    for (const chunk of settled) {
      collected.push(...chunk);
    }

    const norm = cleanQuery.toUpperCase();
    collected.sort((a, b) => {
      if (norm) {
        const aScore = a.ticker === norm ? 0 : a.ticker.startsWith(norm) ? 1 : 2;
        const bScore = b.ticker === norm ? 0 : b.ticker.startsWith(norm) ? 1 : 2;
        if (aScore !== bScore) return aScore - bScore;
      }
      return a.ticker.localeCompare(b.ticker);
    });

    return {
      items: collected.slice(0, Math.min(Math.max(limit, 1), 100)),
      warnings,
    };
  }

  async ensureAndSyncInstrument(
    token: string,
    candidate: ExternalInstrumentCandidate,
    daysBack = 90
  ): Promise<SyncInstrumentResult> {
    const parsedCandidate = ensureExternalCandidateSchema.safeParse(candidate);
    if (!parsedCandidate.success) {
      throw new ValidationError(
        parsedCandidate.error.issues[0]?.message ?? 'Некорректные данные инструмента из API.'
      );
    }
    const parsedDays = daysBackSchema.safeParse(daysBack);
    if (!parsedDays.success) {
      throw new ValidationError('Глубина загрузки истории должна составлять от 7 до 365 дней.');
    }

    const valid = parsedCandidate.data;
    const { instrumentId, created } = await this.repository.ensureCatalogInstrument(token, {
      ticker: valid.ticker,
      name: valid.name,
      instrumentType: valid.instrumentType,
      currencyCode: valid.currencyCode,
      exchange: valid.exchange,
      isin: valid.isin,
      source: valid.source,
    });

    let syncedBars = 0;
    let warning: string | null = null;
    const provider = this.pickProviderForCandidate(valid.source, valid.instrumentType);

    if (provider && provider.isConfigured()) {
      try {
        const { fromDate, toDate } = dateRangeDaysBack(parsedDays.data);
        const bars = await provider.fetchDailyBars(
          {
            ticker: valid.ticker,
            currencyCode: valid.currencyCode,
            instrumentType: valid.instrumentType,
          },
          fromDate,
          toDate
        );
        syncedBars = await this.repository.upsertProviderPrices(token, instrumentId, bars);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'ошибка сети';
        warning = `Инструмент сохранён в Oracle, но котировки ${provider.name} не загрузились (${msg}).`;
      }
    } else if (provider) {
      warning = `Инструмент сохранён в Oracle, но ключи ${provider.name} не настроены.`;
    }

    const record = await this.repository.getInstrumentById(token, instrumentId);
    if (!record) {
      throw new NotFoundError('Инструмент не найден после регистрации в каталоге.');
    }

    return {
      instrument: record,
      created,
      syncedBars,
      warning,
    };
  }

  async syncCatalogBatch(
    token: string,
    options: { category?: InstrumentCategory | null; limit?: number } = {}
  ): Promise<SyncCatalogReport> {
    const parsed = syncCatalogBatchSchema.safeParse(options);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? 'Некорректные параметры пакетной синхронизации.'
      );
    }

    const targets = this.pickProvidersForCategory(parsed.data.category);
    const warnings: string[] = [];
    const perProviderLimit =
      targets.length > 0 ? Math.max(1, Math.ceil(parsed.data.limit / targets.length)) : 0;

    const candidates: ExternalInstrumentCandidate[] = [];
    for (const provider of targets) {
      if (!provider.isConfigured()) {
        warnings.push(`Провайдер ${provider.name}: API-ключи не настроены.`);
        continue;
      }
      try {
        const batch = await provider.listCatalogBatch(parsed.data.category, perProviderLimit);
        candidates.push(...batch);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'ошибка запроса';
        warnings.push(`Провайдер ${provider.name} не отдал каталог (${msg}).`);
      }
    }

    let created = 0;
    let existing = 0;
    for (const item of candidates.slice(0, parsed.data.limit)) {
      const res = await this.repository.ensureCatalogInstrument(token, {
        ticker: item.ticker,
        name: item.name,
        instrumentType: item.instrumentType,
        currencyCode: item.currencyCode,
        exchange: item.exchange,
        isin: item.isin,
        source: item.source,
      });
      if (res.created) created += 1;
      else existing += 1;
    }

    return {
      requested: Math.min(candidates.length, parsed.data.limit),
      created,
      existing,
      warnings,
    };
  }

  async refreshInstrumentQuotes(
    token: string,
    instrumentId: string,
    daysBack = 90
  ): Promise<SyncInstrumentResult> {
    const parsedId = hexIdSchema.safeParse(instrumentId);
    const parsedDays = daysBackSchema.safeParse(daysBack);
    if (!parsedId.success || !parsedDays.success) {
      throw new ValidationError('Некорректный инструмент или глубина истории.');
    }

    const existing = await this.repository.getInstrumentById(token, parsedId.data);
    if (!existing) {
      throw new NotFoundError('Инструмент не найден в каталоге.');
    }

    const preferredSource = existing.instrumentType === 'Cryptocurrency' ? 'Binance' : 'Alpaca';
    const provider = this.pickProviderForCandidate(preferredSource, existing.instrumentType);
    if (!provider || !provider.isConfigured()) {
      throw new ValidationError(
        `Провайдер котировок для категории ${existing.instrumentType} недоступен или не настроен.`
      );
    }

    const { fromDate, toDate } = dateRangeDaysBack(parsedDays.data);
    const bars = await provider.fetchDailyBars(
      {
        ticker: existing.ticker,
        currencyCode: existing.currencyCode,
        instrumentType: existing.instrumentType,
      },
      fromDate,
      toDate
    );

    const syncedBars = await this.repository.upsertProviderPrices(token, existing.instrumentId, bars);
    const updated =
      (await this.repository.getInstrumentById(token, existing.instrumentId)) ?? existing;

    return {
      instrument: updated,
      created: false,
      syncedBars,
      warning: syncedBars === 0 ? `Провайдер ${provider.name} не вернул закрытых дневных баров за период.` : null,
    };
  }

  async refreshExchangeRates(token: string, daysBack = 90): Promise<SyncRatesReport> {
    const parsedDays = daysBackSchema.safeParse(daysBack);
    if (!parsedDays.success) {
      throw new ValidationError('Глубина загрузки курсов должна составлять от 7 до 365 дней.');
    }

    const { fromDate, toDate } = dateRangeDaysBack(parsedDays.data);
    const currencies: Array<'USD' | 'EUR'> = ['USD', 'EUR'];
    const syncedCurrencies: string[] = [];
    const warnings: string[] = [];
    let syncedRates = 0;

    for (const curr of currencies) {
      try {
        const quotes = await this.exchangeRateProvider.fetchDailyRates(
          curr,
          'BYN',
          fromDate,
          toDate
        );
        const saved = await this.repository.upsertProviderExchangeRates(token, quotes);
        syncedRates += saved;
        syncedCurrencies.push(`${curr}/BYN`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'ошибка НБРБ API';
        warnings.push(`Не удалось загрузить курс ${curr}/BYN (${msg}).`);
      }
    }

    return {
      syncedRates,
      currencies: syncedCurrencies,
      warnings,
    };
  }

  async getPriceHistory(
    token: string,
    instrumentId: string,
    fromIso: string,
    toIso: string,
    includeBarMetadata = true
  ): Promise<PriceHistoryPoint[]> {
    const parsed = priceHistoryIntervalSchema.safeParse({
      instrumentId,
      fromIso,
      toIso,
      includeBarMetadata,
    });
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? 'Некорректный интервал истории котировок.'
      );
    }

    return this.repository.getPriceHistory(
      token,
      parsed.data.instrumentId,
      parsed.data.fromIso,
      parsed.data.toIso,
      parsed.data.includeBarMetadata
    );
  }
}
