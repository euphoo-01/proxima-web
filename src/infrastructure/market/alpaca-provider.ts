import type { IMarketDataProvider } from '@/domain/market/market-providers';
import type {
  ExternalInstrumentCandidate,
  InstrumentCategory,
  OhlcvBar,
} from '@/domain/market/types';
import { getAlpacaCredentials, type AlpacaCredentials } from './alpaca-config';

interface AlpacaAssetDto {
  symbol?: unknown;
  name?: unknown;
  exchange?: unknown;
  status?: unknown;
  tradable?: unknown;
}

interface AlpacaBarDto {
  t?: unknown;
  o?: unknown;
  h?: unknown;
  l?: unknown;
  c?: unknown;
  v?: unknown;
}

const KNOWN_ETF_SYMBOLS = new Set([
  'SPY',
  'QQQ',
  'VOO',
  'VTI',
  'IVV',
  'VEA',
  'VWO',
  'BND',
  'AGG',
  'GLD',
  'SLV',
  'TLT',
  'IEF',
  'IWM',
  'DIA',
  'EEM',
  'SCHD',
  'XLK',
  'XLF',
  'XLE',
  'XLV',
  'ARKK',
]);

const FEATURED_EQUITIES = [
  'AAPL',
  'MSFT',
  'NVDA',
  'GOOGL',
  'AMZN',
  'META',
  'TSLA',
  'BRK.B',
  'JPM',
  'V',
  'AVGO',
  'AMD',
  'SPY',
  'QQQ',
  'VOO',
  'VTI',
  'IVV',
  'SCHD',
  'GLD',
  'TLT',
  'IWM',
  'DIA',
];

const CACHE_TTL_MS = 15 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 12_000;

export function classifyAlpacaEquity(symbol: string, name: string): 'Stock' | 'ETF' {
  const upperSymbol = symbol.trim().toUpperCase();
  if (KNOWN_ETF_SYMBOLS.has(upperSymbol)) {
    return 'ETF';
  }
  const normalizedName = name.trim();
  if (
    /\b(ETF|ETN|Exchange[\s-]Traded|Index\s+Fund|SPDR|iShares|Invesco\s+QQQ|ProShares|Direxion)\b/i.test(
      normalizedName
    )
  ) {
    return 'ETF';
  }
  if (/\bVanguard\b/i.test(normalizedName) && /\b(Fund|Index|Trust|ETF)\b/i.test(normalizedName)) {
    return 'ETF';
  }
  return 'Stock';
}

function normalizeOhlcvBar(bar: AlpacaBarDto, nowMs: number): OhlcvBar | null {
  if (typeof bar.t !== 'string') return null;
  const openMs = Date.parse(bar.t);
  if (!Number.isFinite(openMs)) return null;

  // дневной бар alpaca имеет t = 05:00Z / 04:00Z (00:00 ET); закрытие дня с запасом +23ч59м59с
  const closeMs = Math.min(openMs + 86_399_000, nowMs - 1000);
  if (closeMs <= openMs) return null;

  const close = Number(bar.c);
  const open = Number(bar.o);
  const high = Number(bar.h);
  const low = Number(bar.l);
  const volume = bar.v !== undefined && bar.v !== null ? Number(bar.v) : null;

  if (!Number.isFinite(close) || close <= 0) return null;
  const hasOhl =
    Number.isFinite(open) &&
    Number.isFinite(high) &&
    Number.isFinite(low) &&
    open > 0 &&
    high > 0 &&
    low > 0;

  const normalizedLow = hasOhl ? Math.min(low, open, close) : null;
  const normalizedHigh = hasOhl ? Math.max(high, open, close) : null;

  return {
    barOpenTimeUtc: new Date(openMs).toISOString(),
    priceTimeUtc: new Date(closeMs).toISOString(),
    price: Number(close.toFixed(10)),
    openPrice: hasOhl ? Number(open.toFixed(10)) : null,
    highPrice: normalizedHigh !== null ? Number(normalizedHigh.toFixed(10)) : null,
    lowPrice: normalizedLow !== null ? Number(normalizedLow.toFixed(10)) : null,
    volume: volume !== null && Number.isFinite(volume) && volume >= 0 ? Number(volume.toFixed(10)) : null,
    currency: 'USD',
    source: 'Alpaca',
  };
}

export class AlpacaMarketProvider implements IMarketDataProvider {
  readonly name = 'Alpaca' as const;
  readonly supportedCategories = ['Stock', 'ETF'] as const;

  private cachedCatalog: { expiresAt: number; items: ExternalInstrumentCandidate[] } | null = null;

  constructor(
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly credentialsProvider: () => AlpacaCredentials | null = getAlpacaCredentials
  ) {}

  isConfigured(): boolean {
    return this.credentialsProvider() !== null;
  }

  private async fetchJson<T>(url: string, creds: AlpacaCredentials): Promise<T> {
    const response = await this.fetchImpl(url, {
      headers: {
        'APCA-API-KEY-ID': creds.keyId,
        'APCA-API-SECRET-KEY': creds.secretKey,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    return (await response.json()) as T;
  }

  private async loadAllAssets(): Promise<ExternalInstrumentCandidate[]> {
    const now = Date.now();
    if (this.cachedCatalog && this.cachedCatalog.expiresAt > now) {
      return this.cachedCatalog.items;
    }

    const creds = this.credentialsProvider();
    if (!creds) {
      throw new Error('Ключи Alpaca не заданы (.env.alpaca / APCA_API_KEY_ID).');
    }

    let rawAssets: AlpacaAssetDto[];
    try {
      rawAssets = await this.fetchJson<AlpacaAssetDto[]>(
        'https://paper-api.alpaca.markets/v2/assets?status=active&asset_class=us_equity',
        creds
      );
    } catch {
      rawAssets = await this.fetchJson<AlpacaAssetDto[]>(
        'https://api.alpaca.markets/v2/assets?status=active&asset_class=us_equity',
        creds
      );
    }

    const mapped: ExternalInstrumentCandidate[] = [];
    for (const item of rawAssets) {
      if (item.tradable === false) continue;
      const symbol = typeof item.symbol === 'string' ? item.symbol.trim().toUpperCase() : '';
      const name = typeof item.name === 'string' ? item.name.trim() : '';
      if (!symbol || !name || symbol.length > 32) continue;

      const exchange = typeof item.exchange === 'string' ? item.exchange.trim() : null;
      mapped.push({
        ticker: symbol,
        name: name.slice(0, 255),
        instrumentType: classifyAlpacaEquity(symbol, name),
        currencyCode: 'USD',
        exchange: exchange && exchange.length > 0 ? exchange.slice(0, 255) : 'US',
        isin: null,
        source: 'Alpaca',
        providerSymbol: symbol,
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
    if (category === 'Cryptocurrency') return [];
    const assets = await this.loadAllAssets();
    const norm = query.trim().toUpperCase();

    const filtered = assets.filter((item) => {
      if (category && item.instrumentType !== category) return false;
      if (!norm) return true;
      return item.ticker.includes(norm) || item.name.toUpperCase().includes(norm);
    });

    filtered.sort((a, b) => {
      const aExact = a.ticker === norm ? 0 : a.ticker.startsWith(norm) ? 1 : 2;
      const bExact = b.ticker === norm ? 0 : b.ticker.startsWith(norm) ? 1 : 2;
      if (aExact !== bExact) return aExact - bExact;
      return a.ticker.localeCompare(b.ticker);
    });

    return filtered.slice(0, limit);
  }

  async listCatalogBatch(
    category?: InstrumentCategory | null,
    limit = 30
  ): Promise<ExternalInstrumentCandidate[]> {
    if (category === 'Cryptocurrency') return [];
    const assets = await this.loadAllAssets();
    const filtered = category ? assets.filter((item) => item.instrumentType === category) : assets;

    const featuredRank = new Map(FEATURED_EQUITIES.map((sym, idx) => [sym, idx]));
    const sorted = [...filtered].sort((a, b) => {
      const ra = featuredRank.get(a.ticker);
      const rb = featuredRank.get(b.ticker);
      if (ra !== undefined && rb !== undefined) return ra - rb;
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
    if (instrument.instrumentType === 'Cryptocurrency') {
      return [];
    }
    const creds = this.credentialsProvider();
    if (!creds) {
      throw new Error('Ключи Alpaca не заданы (.env.alpaca / APCA_API_KEY_ID).');
    }

    const symbol = encodeURIComponent(instrument.ticker.trim().toUpperCase());
    const startIso = `${fromDate}T00:00:00Z`;
    const endIso = `${toDate}T23:59:59Z`;
    const url =
      `https://data.alpaca.markets/v2/stocks/${symbol}/bars` +
      `?timeframe=1Day&start=${encodeURIComponent(startIso)}&end=${encodeURIComponent(endIso)}&limit=1000&adjustment=raw&feed=iex`;

    const payload = await this.fetchJson<{ bars?: AlpacaBarDto[] }>(url, creds);
    const rawBars = Array.isArray(payload.bars) ? payload.bars : [];
    const nowMs = Date.now();

    const normalized: OhlcvBar[] = [];
    for (const raw of rawBars) {
      const parsed = normalizeOhlcvBar(raw, nowMs);
      if (parsed) normalized.push(parsed);
    }
    return normalized;
  }
}
