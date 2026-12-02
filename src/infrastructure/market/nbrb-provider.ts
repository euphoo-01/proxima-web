import type { IExchangeRateProvider } from '@/domain/market/market-providers';
import type { ExchangeRateQuote } from '@/domain/market/types';

interface NbrbRateMetaDto {
  Cur_ID?: unknown;
  Cur_Scale?: unknown;
}

interface NbrbDynamicDto {
  Date?: unknown;
  Cur_OfficialRate?: unknown;
}

const FALLBACK_CUR_META: Record<'USD' | 'EUR', { curId: number; scale: number }> = {
  USD: { curId: 431, scale: 1 },
  EUR: { curId: 451, scale: 1 },
};

const META_TTL_MS = 6 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 12_000;

export class NbrbExchangeRateProvider implements IExchangeRateProvider {
  readonly name = 'NBRB' as const;

  private metaCache = new Map<
    'USD' | 'EUR',
    { curId: number; scale: number; expiresAt: number }
  >();

  constructor(private readonly fetchImpl: typeof fetch = fetch) {}

  private async resolveCurrencyMeta(
    code: 'USD' | 'EUR'
  ): Promise<{ curId: number; scale: number }> {
    const now = Date.now();
    const cached = this.metaCache.get(code);
    if (cached && cached.expiresAt > now) {
      return { curId: cached.curId, scale: cached.scale };
    }

    try {
      const res = await this.fetchImpl(
        `https://api.nbrb.by/exrates/rates/${encodeURIComponent(code)}?parammode=2`,
        {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        }
      );
      if (res.ok) {
        const dto = (await res.json()) as NbrbRateMetaDto;
        const curId = Number(dto.Cur_ID);
        const scale = Number(dto.Cur_Scale);
        if (Number.isInteger(curId) && curId > 0 && Number.isFinite(scale) && scale > 0) {
          this.metaCache.set(code, { curId, scale, expiresAt: now + META_TTL_MS });
          return { curId, scale };
        }
      }
    } catch {
      // если справочник временно не ответил, используем действующие коды нбрб
    }

    return FALLBACK_CUR_META[code];
  }

  async fetchDailyRates(
    fromCurrency: 'USD' | 'EUR',
    toCurrency: 'BYN',
    fromDate: string,
    toDate: string
  ): Promise<ExchangeRateQuote[]> {
    const meta = await this.resolveCurrencyMeta(fromCurrency);
    const start = new Date(`${fromDate}T00:00:00Z`);
    const end = new Date(`${toDate}T00:00:00Z`);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) {
      return [];
    }

    // api нбрб ограничивает динамику 365 днями за запрос — режем период на куски по 360 дней
    const results: ExchangeRateQuote[] = [];
    let cursor = start;

    while (cursor <= end) {
      const chunkEnd = new Date(Math.min(end.getTime(), cursor.getTime() + 359 * 86_400_000));
      const startStr = cursor.toISOString().slice(0, 10);
      const endStr = chunkEnd.toISOString().slice(0, 10);

      const url =
        `https://api.nbrb.by/exrates/rates/dynamics/${meta.curId}` +
        `?startdate=${encodeURIComponent(startStr)}&enddate=${encodeURIComponent(endStr)}`;

      const res = await this.fetchImpl(url, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status} от НБРБ`);
      }

      const rows = (await res.json()) as NbrbDynamicDto[];
      if (Array.isArray(rows)) {
        for (const item of rows) {
          const rawDate = typeof item.Date === 'string' ? item.Date.slice(0, 10) : '';
          const officialRate = Number(item.Cur_OfficialRate);
          if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate) || !Number.isFinite(officialRate) || officialRate <= 0) {
            continue;
          }
          results.push({
            rateDate: rawDate,
            fromCurrency,
            toCurrency,
            rate: Number((officialRate / meta.scale).toFixed(10)),
            source: 'NBRB',
          });
        }
      }

      cursor = new Date(chunkEnd.getTime() + 86_400_000);
    }

    return results;
  }
}
