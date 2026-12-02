export const INSTRUMENT_CATEGORIES = ['Stock', 'ETF', 'Cryptocurrency'] as const;

export type InstrumentCategory = (typeof INSTRUMENT_CATEGORIES)[number];

export type MarketProviderName = 'Alpaca' | 'Binance';

export type ExchangeRateProviderName = 'NBRB';

export interface ExternalInstrumentCandidate {
  ticker: string;
  name: string;
  instrumentType: InstrumentCategory;
  currencyCode: string;
  exchange: string | null;
  isin: string | null;
  source: MarketProviderName;
  providerSymbol: string;
}

export interface MarketInstrumentRecord {
  instrumentId: string;
  ticker: string;
  name: string;
  instrumentType: InstrumentCategory;
  currencyCode: string;
  exchange: string | null;
  isin: string | null;
  lastPrice: number | null;
  lastPriceTime: string | null;
  lastPriceSource: string | null;
}

export interface SearchInstrumentsQuery {
  query?: string | null;
  category?: InstrumentCategory | null;
  currency?: string | null;
  offset?: number;
  limit?: number;
}

export interface SearchInstrumentsPage {
  items: MarketInstrumentRecord[];
  totalCount: number;
  offset: number;
  limit: number;
}

export interface OhlcvBar {
  priceTimeUtc: string;
  barOpenTimeUtc: string | null;
  price: number;
  openPrice: number | null;
  highPrice: number | null;
  lowPrice: number | null;
  volume: number | null;
  currency: string;
  source: MarketProviderName;
}

export interface PriceHistoryPoint {
  instrumentId: string;
  priceTimeUtc: string;
  price: number;
  currency: string;
  source: string;
  barOpenTimeUtc: string | null;
  volume: number | null;
  openPrice: number | null;
  highPrice: number | null;
  lowPrice: number | null;
}

export interface ExchangeRateQuote {
  rateDate: string;
  fromCurrency: string;
  toCurrency: string;
  rate: number;
  source: ExchangeRateProviderName;
}

export interface ExternalSearchResult {
  items: ExternalInstrumentCandidate[];
  warnings: string[];
}

export interface SyncInstrumentResult {
  instrument: MarketInstrumentRecord;
  created: boolean;
  syncedBars: number;
  warning: string | null;
}

export interface SyncCatalogReport {
  requested: number;
  created: number;
  existing: number;
  warnings: string[];
}

export interface SyncRatesReport {
  syncedRates: number;
  currencies: string[];
  warnings: string[];
}

export function formatInstrumentCategoryLabel(category: InstrumentCategory | string): string {
  switch (category) {
    case 'Stock':
      return 'Акции';
    case 'ETF':
      return 'ETF';
    case 'Cryptocurrency':
      return 'Криптовалюта';
    default:
      return category;
  }
}
