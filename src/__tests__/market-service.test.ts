import { describe, expect, it } from 'vitest';
import { MarketService } from '@/application/market/market-service';
import type { IExchangeRateProvider, IMarketDataProvider } from '@/domain/market/market-providers';
import type { IMarketRepository } from '@/domain/market/market-repository';
import type {
  ExchangeRateQuote,
  ExternalInstrumentCandidate,
  InstrumentCategory,
  MarketInstrumentRecord,
  OhlcvBar,
  PriceHistoryPoint,
  SearchInstrumentsPage,
  SearchInstrumentsQuery,
} from '@/domain/market/types';

class FakeMarketRepository implements IMarketRepository {
  records = new Map<string, MarketInstrumentRecord>();
  savedPricesCount = 0;
  savedRatesCount = 0;

  async searchInstruments(
    _token: string,
    query: SearchInstrumentsQuery
  ): Promise<SearchInstrumentsPage> {
    const all = [...this.records.values()].filter(
      (item) => !query.category || item.instrumentType === query.category
    );
    return {
      items: all,
      totalCount: all.length,
      offset: query.offset ?? 0,
      limit: query.limit ?? 50,
    };
  }

  async getInstrumentById(
    _token: string,
    instrumentId: string
  ): Promise<MarketInstrumentRecord | null> {
    return this.records.get(instrumentId) ?? null;
  }

  async ensureCatalogInstrument(
    _token: string,
    candidate: Omit<ExternalInstrumentCandidate, 'providerSymbol'>
  ): Promise<{ instrumentId: string; created: boolean }> {
    const existing = [...this.records.values()].find(
      (r) => r.ticker === candidate.ticker && r.currencyCode === candidate.currencyCode
    );
    if (existing) {
      return { instrumentId: existing.instrumentId, created: false };
    }
    const id = String(this.records.size + 1).padStart(32, '0');
    this.records.set(id, {
      instrumentId: id,
      ticker: candidate.ticker,
      name: candidate.name,
      instrumentType: candidate.instrumentType,
      currencyCode: candidate.currencyCode,
      exchange: candidate.exchange,
      isin: candidate.isin,
      lastPrice: null,
      lastPriceTime: null,
      lastPriceSource: null,
    });
    return { instrumentId: id, created: true };
  }

  async upsertProviderPrices(
    _token: string,
    instrumentId: string,
    bars: OhlcvBar[]
  ): Promise<number> {
    this.savedPricesCount += bars.length;
    const rec = this.records.get(instrumentId);
    const last = bars[bars.length - 1];
    if (rec && last) {
      this.records.set(instrumentId, {
        ...rec,
        lastPrice: last.price,
        lastPriceTime: last.priceTimeUtc,
        lastPriceSource: last.source,
      });
    }
    return bars.length;
  }

  async upsertProviderExchangeRates(
    _token: string,
    rates: ExchangeRateQuote[]
  ): Promise<number> {
    this.savedRatesCount += rates.length;
    return rates.length;
  }

  async getPriceHistory(): Promise<PriceHistoryPoint[]> {
    return [];
  }
}

describe('MarketService', () => {
  it('продолжает поиск при сбое одного провайдера и отдаёт предупреждение', async () => {
    const brokenAlpaca: IMarketDataProvider = {
      name: 'Alpaca',
      supportedCategories: ['Stock', 'ETF'],
      isConfigured: () => true,
      async searchCatalog() {
        throw new Error('timeout');
      },
      async listCatalogBatch() {
        return [];
      },
      async fetchDailyBars() {
        return [];
      },
    };

    const workingBinance: IMarketDataProvider = {
      name: 'Binance',
      supportedCategories: ['Cryptocurrency'],
      isConfigured: () => true,
      async searchCatalog() {
        return [
          {
            ticker: 'SOL',
            name: 'Solana',
            instrumentType: 'Cryptocurrency',
            currencyCode: 'USD',
            exchange: 'Binance',
            isin: null,
            source: 'Binance',
            providerSymbol: 'SOLUSDT',
          },
        ];
      },
      async listCatalogBatch() {
        return [];
      },
      async fetchDailyBars() {
        return [];
      },
    };

    const nbrb: IExchangeRateProvider = {
      name: 'NBRB',
      async fetchDailyRates() {
        return [];
      },
    };

    const service = new MarketService(
      new FakeMarketRepository(),
      [brokenAlpaca, workingBinance],
      nbrb
    );

    const search = await service.searchExternalCatalog('SOL', null, 10);
    expect(search.items).toHaveLength(1);
    expect(search.items[0]?.ticker).toBe('SOL');
    expect(search.warnings).toHaveLength(1);
    expect(search.warnings[0]).toContain('Alpaca');
  });

  it('регистрирует инструмент на лету, подтягивает котировки и обновляет курсы НБРБ', async () => {
    const repo = new FakeMarketRepository();
    const provider: IMarketDataProvider = {
      name: 'Alpaca',
      supportedCategories: ['Stock', 'ETF'] as readonly InstrumentCategory[],
      isConfigured: () => true,
      async searchCatalog() {
        return [];
      },
      async listCatalogBatch() {
        return [
          {
            ticker: 'NVDA',
            name: 'NVIDIA Corporation',
            instrumentType: 'Stock',
            currencyCode: 'USD',
            exchange: 'NASDAQ',
            isin: null,
            source: 'Alpaca',
            providerSymbol: 'NVDA',
          },
        ];
      },
      async fetchDailyBars() {
        return [
          {
            barOpenTimeUtc: '2026-11-10T05:00:00.000Z',
            priceTimeUtc: '2026-11-10T21:00:00.000Z',
            price: 148.2,
            openPrice: 145,
            highPrice: 149,
            lowPrice: 144,
            volume: 1000000,
            currency: 'USD',
            source: 'Alpaca',
          },
        ];
      },
    };

    const nbrb: IExchangeRateProvider = {
      name: 'NBRB',
      async fetchDailyRates(from) {
        return [
          {
            rateDate: '2026-11-10',
            fromCurrency: from,
            toCurrency: 'BYN',
            rate: from === 'USD' ? 3.29 : 3.51,
            source: 'NBRB',
          },
        ];
      },
    };

    const service = new MarketService(repo, [provider], nbrb);

    const ensured = await service.ensureAndSyncInstrument('tok', {
      ticker: 'NVDA',
      name: 'NVIDIA Corporation',
      instrumentType: 'Stock',
      currencyCode: 'USD',
      exchange: 'NASDAQ',
      isin: null,
      source: 'Alpaca',
      providerSymbol: 'NVDA',
    });

    expect(ensured.created).toBe(true);
    expect(ensured.syncedBars).toBe(1);
    expect(ensured.instrument.lastPrice).toBe(148.2);

    const batchReport = await service.syncCatalogBatch('tok', { category: 'Stock', limit: 10 });
    expect(batchReport.created).toBe(0);
    expect(batchReport.existing).toBe(1);

    const ratesReport = await service.refreshExchangeRates('tok', 30);
    expect(ratesReport.syncedRates).toBe(2);
    expect(ratesReport.currencies).toEqual(['USD/BYN', 'EUR/BYN']);
  });
});
