import type { IMarketDataProvider } from '@/domain/market/market-providers';
import type {
  ExternalInstrumentCandidate,
  InstrumentCategory,
  OhlcvBar,
} from '@/domain/market/types';

interface BinanceSymbolDto {
  symbol?: unknown;
  status?: unknown;
  baseAsset?: unknown;
  quoteAsset?: unknown;
  isSpotTradingAllowed?: unknown;
}

const CACHE_TTL_MS = 15 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 12_000;
const ENDPOINTS = ['https://data-api.binance.vision/api/v3', 'https://api.binance.com/api/v3'];

const CRYPTO_NAMES: Record<string, string> = {
  BTC: 'Bitcoin',
  ETH: 'Ethereum',
  SOL: 'Solana',
  BNB: 'BNB',
  XRP: 'Ripple XRP',
  ADA: 'Cardano',
  TON: 'Toncoin',
  DOGE: 'Dogecoin',
  AVAX: 'Avalanche',
  LINK: 'Chainlink',
  DOT: 'Polkadot',
  TRX: 'TRON',
  LTC: 'Litecoin',
};

const FEATURED_CRYPTO = ['BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'TON', 'ADA', 'AVAX', 'LINK', 'DOGE'];

function toBinanceSymbol(ticker: string, currencyCode: string): string {
  const cleanTicker = ticker.trim().toUpperCase();
  const base = cleanTicker.includes('/') ? cleanTicker.split('/')[0]! : cleanTicker;
  const quote = currencyCode.toUpperCase() === 'EUR' ? 'EUR' : 'USDT';
  return `${base}${quote}`;
}

export class BinanceMarketProvider implements IMarketDataProvider {
  readonly name = 'Binance' as const;
  readonly supportedCategories = ['Cryptocurrency'] as const;

  private cachedCatalog: { expiresAt: number; items: ExternalInstrumentCandidate[] } | null = null;

  constructor(private readonly fetchImpl: typeof fetch = fetch) {}

  isConfigured(): boolean {
    return true;
  }

  private async fetchFromEndpoints<T>(pathAndQuery: string): Promise<T> {
    let lastError: unknown;
    for (const base of ENDPOINTS) {
      try {
        const res = await this.fetchImpl(`${base}${pathAndQuery}`, {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        return (await res.json()) as T;
      } catch (err) {
        lastError = err;
      }
    }
    throw lastError instanceof Error ? lastError : new Error('Binance API недоступен');
  }

  private async loadCatalog(): Promise<ExternalInstrumentCandidate[]> {
    const now = Date.now();
    if (this.cachedCatalog && this.cachedCatalog.expiresAt > now) {
      return this.cachedCatalog.items;
    }

    const payload = await this.fetchFromEndpoints<{ symbols?: BinanceSymbolDto[] }>(
      '/exchangeInfo?permissions=SPOT'
    );
    const symbols = Array.isArray(payload.symbols) ? payload.symbols : [];

    const mapped: ExternalInstrumentCandidate[] = [];
    for (const item of symbols) {
      if (item.status !== 'TRADING' || item.isSpotTradingAllowed === false) continue;
      const base = typeof item.baseAsset === 'string' ? item.baseAsset.trim().toUpperCase() : '';
      const quote = typeof item.quoteAsset === 'string' ? item.quoteAsset.trim().toUpperCase() : '';
      const providerSymbol = typeof item.symbol === 'string' ? item.symbol.trim().toUpperCase() : '';
      if (!base || !providerSymbol) continue;

      if (quote !== 'USDT' && quote !== 'EUR') continue;
      const currencyCode = quote === 'USDT' ? 'USD' : 'EUR';
      const ticker = quote === 'EUR' ? `${base}/EUR` : base;
      const humanBase = CRYPTO_NAMES[base] ?? base;
      const name = quote === 'EUR' ? `${humanBase} / Euro` : humanBase;

      mapped.push({
        ticker,
        name,
        instrumentType: 'Cryptocurrency',
        currencyCode,
        exchange: 'Binance',
        isin: null,
        source: 'Binance',
        providerSymbol,
      });
    }

    this.cachedCatalog = {
      expiresAt: now + CACHE_TTL_MS,
      items: mapped,
    };
    return mapped;
  }

  async searchCatalog(
    query: string,
    category?: InstrumentCategory | null,
    limit = 20
  ): Promise<ExternalInstrumentCandidate[]> {
    if (category && category !== 'Cryptocurrency') return [];
    const items = await this.loadCatalog();
    const norm = query.trim().toUpperCase();

    const filtered = items.filter((item) => {
      if (!norm) return true;
      return (
        item.ticker.includes(norm) ||
        item.providerSymbol.includes(norm) ||
        item.name.toUpperCase().includes(norm)
      );
    });

    filtered.sort((a, b) => {
      const aExact = a.ticker === norm ? 0 : a.ticker.startsWith(norm) ? 1 : 2;
      const bExact = b.ticker === norm ? 0 : b.ticker.startsWith(norm) ? 1 : 2;
      if (aExact !== bExact) return aExact - bExact;
      if (a.currencyCode !== b.currencyCode) return a.currencyCode === 'USD' ? -1 : 1;
      return a.ticker.localeCompare(b.ticker);
    });

    return filtered.slice(0, limit);
  }

  async listCatalogBatch(
    category?: InstrumentCategory | null,
    limit = 30
  ): Promise<ExternalInstrumentCandidate[]> {
    if (category && category !== 'Cryptocurrency') return [];
    const items = await this.loadCatalog();
    const rank = new Map(FEATURED_CRYPTO.map((t, i) => [t, i]));

    const sorted = [...items].sort((a, b) => {
      const aBase = a.ticker.split('/')[0]!;
      const bBase = b.ticker.split('/')[0]!;
      const ra = rank.get(aBase);
      const rb = rank.get(bBase);
      if (ra !== undefined && rb !== undefined) {
        if (ra !== rb) return ra - rb;
        return a.currencyCode === 'USD' ? -1 : 1;
      }
      if (ra !== undefined) return -1;
      if (rb !== undefined) return 1;
      return a.ticker.localeCompare(b.ticker);
    });

    return sorted.slice(0, limit);
  }

  async fetchDailyBars(
    instrument: { ticker: string; currencyCode: string; instrumentType: InstrumentCategory },
    fromDate: string,
    toDate: string
  ): Promise<OhlcvBar[]> {
    if (instrument.instrumentType !== 'Cryptocurrency') {
      return [];
    }
    const symbol = toBinanceSymbol(instrument.ticker, instrument.currencyCode);
    const startMs = Date.parse(`${fromDate}T00:00:00Z`);
    const endMs = Date.parse(`${toDate}T23:59:59Z`);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || startMs > endMs) {
      return [];
    }

    const klines = await this.fetchFromEndpoints<unknown[][]>(
      `/klines?symbol=${encodeURIComponent(symbol)}&interval=1d&startTime=${startMs}&endTime=${endMs}&limit=1000`
    );
    if (!Array.isArray(klines)) return [];

    const nowMs = Date.now();
    const normalized: OhlcvBar[] = [];

    for (const row of klines) {
      if (!Array.isArray(row) || row.length < 7) continue;
      const openMs = Number(row[0]);
      const open = Number(row[1]);
      const high = Number(row[2]);
      const low = Number(row[3]);
      const close = Number(row[4]);
      const volume = Number(row[5]);
      const closeMs = Number(row[6]);

      // игнорируем незакрытую текущую свечу, чтобы не записывать future price_time_utc в oracle
      if (!Number.isFinite(openMs) || !Number.isFinite(closeMs) || closeMs > nowMs || closeMs <= openMs) {
        continue;
      }
      if (!Number.isFinite(close) || close <= 0) continue;

      const hasOhl =
        Number.isFinite(open) &&
        Number.isFinite(high) &&
        Number.isFinite(low) &&
        open > 0 &&
        high > 0 &&
        low > 0;

      normalized.push({
        barOpenTimeUtc: new Date(openMs).toISOString(),
        priceTimeUtc: new Date(closeMs).toISOString(),
        price: Number(close.toFixed(10)),
        openPrice: hasOhl ? Number(open.toFixed(10)) : null,
        highPrice: hasOhl ? Number(Math.max(high, open, close).toFixed(10)) : null,
        lowPrice: hasOhl ? Number(Math.min(low, open, close).toFixed(10)) : null,
        volume: Number.isFinite(volume) && volume >= 0 ? Number(volume.toFixed(10)) : null,
        currency: instrument.currencyCode.toUpperCase(),
        source: 'Binance',
      });
    }

    return normalized;
  }
}
