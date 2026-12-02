import { describe, expect, it } from 'vitest';
import { AlpacaMarketProvider, classifyAlpacaEquity } from '@/infrastructure/market/alpaca-provider';
import { BinanceMarketProvider } from '@/infrastructure/market/binance-provider';
import { NbrbExchangeRateProvider } from '@/infrastructure/market/nbrb-provider';

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Market providers adapters', () => {
  it('классифицирует акции и ETF строго в Stock и ETF', () => {
    expect(classifyAlpacaEquity('AAPL', 'Apple Inc. Common Stock')).toBe('Stock');
    expect(classifyAlpacaEquity('SPY', 'SPDR S&P 500 ETF Trust')).toBe('ETF');
    expect(classifyAlpacaEquity('VOO', 'Vanguard S&P 500 ETF')).toBe('ETF');
    expect(classifyAlpacaEquity('CUSTOM', 'Global Equity Index Fund')).toBe('ETF');
  });

  it('AlpacaMarketProvider ищет активы, фильтрует категории и нормализует OHLCV-бары', async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('/v2/assets')) {
        return jsonResponse([
          { symbol: 'NVDA', name: 'NVIDIA Corporation', exchange: 'NASDAQ', tradable: true },
          { symbol: 'VOO', name: 'Vanguard S&P 500 ETF', exchange: 'ARCA', tradable: true },
          { symbol: 'INACTIVE', name: 'Delisted', tradable: false },
        ]);
      }
      if (url.includes('/v2/stocks/NVDA/bars')) {
        return jsonResponse({
          bars: [
            {
              t: '2026-11-10T05:00:00Z',
              o: 140,
              h: 146,
              l: 139,
              c: 145,
              v: 2500000,
            },
          ],
        });
      }
      return jsonResponse({}, 404);
    };

    const provider = new AlpacaMarketProvider(mockFetch, () => ({
      keyId: 'k',
      secretKey: 's',
    }));

    const etfs = await provider.searchCatalog('', 'ETF', 10);
    expect(etfs).toHaveLength(1);
    expect(etfs[0]?.ticker).toBe('VOO');
    expect(etfs[0]?.instrumentType).toBe('ETF');

    const bars = await provider.fetchDailyBars(
      { ticker: 'NVDA', currencyCode: 'USD', instrumentType: 'Stock' },
      '2026-11-01',
      '2026-11-12'
    );
    expect(bars).toHaveLength(1);
    expect(bars[0]?.price).toBe(145);
    expect(bars[0]?.volume).toBe(2500000);
    expect(bars[0]?.source).toBe('Alpaca');
  });

  it('BinanceMarketProvider отбирает активные USDT/EUR пары и отбрасывает незакрытую свечу', async () => {
    const closedOpen = Date.parse('2026-11-10T00:00:00Z');
    const closedEnd = Date.parse('2026-11-10T23:59:59Z');
    const futureEnd = Date.now() + 3600_000;

    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('/exchangeInfo')) {
        return jsonResponse({
          symbols: [
            {
              symbol: 'ETHUSDT',
              status: 'TRADING',
              baseAsset: 'ETH',
              quoteAsset: 'USDT',
              isSpotTradingAllowed: true,
            },
            {
              symbol: 'ETHEUR',
              status: 'TRADING',
              baseAsset: 'ETH',
              quoteAsset: 'EUR',
              isSpotTradingAllowed: true,
            },
            {
              symbol: 'ETHBTC',
              status: 'TRADING',
              baseAsset: 'ETH',
              quoteAsset: 'BTC',
              isSpotTradingAllowed: true,
            },
          ],
        });
      }
      if (url.includes('/klines')) {
        return jsonResponse([
          [closedOpen, '3000', '3150', '2980', '3120', '12345.6', closedEnd],
          [Date.now() - 1000, '3120', '3130', '3110', '3125', '100', futureEnd],
        ]);
      }
      return jsonResponse({}, 404);
    };

    const provider = new BinanceMarketProvider(mockFetch);
    const catalog = await provider.searchCatalog('ETH', 'Cryptocurrency', 10);
    expect(catalog.map((c) => `${c.ticker}:${c.currencyCode}`)).toEqual(['ETH:USD', 'ETH/EUR:EUR']);

    const bars = await provider.fetchDailyBars(
      { ticker: 'ETH', currencyCode: 'USD', instrumentType: 'Cryptocurrency' },
      '2026-11-01',
      '2026-11-15'
    );
    expect(bars).toHaveLength(1);
    expect(bars[0]?.price).toBe(3120);
    expect(bars[0]?.currency).toBe('USD');
  });

  it('NbrbExchangeRateProvider делит курс на Cur_Scale', async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('/exrates/rates/USD')) {
        return jsonResponse({ Cur_ID: 431, Cur_Scale: 1 });
      }
      if (url.includes('/exrates/rates/dynamics/431')) {
        return jsonResponse([
          { Date: '2026-11-10T00:00:00', Cur_OfficialRate: 3.291 },
          { Date: '2026-11-11T00:00:00', Cur_OfficialRate: 3.302 },
        ]);
      }
      return jsonResponse({}, 404);
    };

    const nbrb = new NbrbExchangeRateProvider(mockFetch);
    const quotes = await nbrb.fetchDailyRates('USD', 'BYN', '2026-11-10', '2026-11-11');
    expect(quotes).toHaveLength(2);
    expect(quotes[0]).toEqual({
      rateDate: '2026-11-10',
      fromCurrency: 'USD',
      toCurrency: 'BYN',
      rate: 3.291,
      source: 'NBRB',
    });
  });
});
