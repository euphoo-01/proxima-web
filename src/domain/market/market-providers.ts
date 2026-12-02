import type {
  ExchangeRateProviderName,
  ExchangeRateQuote,
  ExternalInstrumentCandidate,
  InstrumentCategory,
  MarketProviderName,
  OhlcvBar,
} from './types';

// контракт внешнего источника каталога инструментов и дневных ohlcv-котировок (alpaca, binance и т.д.)
export interface IMarketDataProvider {
  readonly name: MarketProviderName;
  readonly supportedCategories: readonly InstrumentCategory[];
  isConfigured(): boolean;
  searchCatalog(
    query: string,
    category?: InstrumentCategory | null,
    limit?: number
  ): Promise<ExternalInstrumentCandidate[]>;
  listCatalogBatch(
    category?: InstrumentCategory | null,
    limit?: number
  ): Promise<ExternalInstrumentCandidate[]>;
  fetchDailyBars(
    instrument: {
      ticker: string;
      currencyCode: string;
      instrumentType: InstrumentCategory;
    },
    fromDate: string,
    toDate: string
  ): Promise<OhlcvBar[]>;
}

// контракт внешнего источника официальных курсов валют (нбрб)
export interface IExchangeRateProvider {
  readonly name: ExchangeRateProviderName;
  fetchDailyRates(
    fromCurrency: 'USD' | 'EUR',
    toCurrency: 'BYN',
    fromDate: string,
    toDate: string
  ): Promise<ExchangeRateQuote[]>;
}
