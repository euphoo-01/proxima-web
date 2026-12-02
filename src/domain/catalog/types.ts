export interface ServerInfo {
  databaseName: string;
  sessionUser: string;
  serverTime: string;
}

export interface CurrencyItem {
  code: string;
  name: string;
  symbol: string;
}

export interface InstrumentItem {
  instrumentId: string;
  ticker: string;
  name: string;
  currencyCode: string;
  instrumentType: string;
}

export interface CatalogSnapshot {
  server: ServerInfo;
  currencies: CurrencyItem[];
  instruments: InstrumentItem[];
}
