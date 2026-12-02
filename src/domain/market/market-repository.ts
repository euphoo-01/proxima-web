import type {
  ExchangeRateQuote,
  ExternalInstrumentCandidate,
  MarketInstrumentRecord,
  OhlcvBar,
  PriceHistoryPoint,
  SearchInstrumentsPage,
  SearchInstrumentsQuery,
} from './types';

// контракт хранения и поиска динамического каталога инструментов, котировок и курсов в oracle
export interface IMarketRepository {
  searchInstruments(token: string, query: SearchInstrumentsQuery): Promise<SearchInstrumentsPage>;
  getInstrumentById(token: string, instrumentId: string): Promise<MarketInstrumentRecord | null>;
  ensureCatalogInstrument(
    token: string,
    candidate: Omit<ExternalInstrumentCandidate, 'providerSymbol'>
  ): Promise<{ instrumentId: string; created: boolean }>;
  upsertProviderPrices(token: string, instrumentId: string, bars: OhlcvBar[]): Promise<number>;
  upsertProviderExchangeRates(token: string, rates: ExchangeRateQuote[]): Promise<number>;
  getPriceHistory(
    token: string,
    instrumentId: string,
    fromIso: string,
    toIso: string,
    includeBarMetadata?: boolean
  ): Promise<PriceHistoryPoint[]>;
}
