import oracledb from 'oracledb';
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
import { formatOracleDate, toOracleUtcTimestampString } from './oracle-date';
import { hexToRaw, rawToHex, readCursorRows, withOracleConnection } from './oracle-pool';

interface InstrumentCatalogRow {
  INSTRUMENT_ID: string;
  TICKER: string;
  NAME: string;
  INSTRUMENT_TYPE: string;
  CURRENCY_CODE: string;
  EXCHANGE: string | null;
  ISIN: string | null;
  LAST_PRICE: number | null;
  LAST_PRICE_TIME: Date | string | null;
  LAST_PRICE_SOURCE: string | null;
}

interface PriceHistoryRow {
  INSTRUMENT_ID: string;
  PRICE_TIME_UTC: Date | string;
  PRICE: number;
  CURRENCY: string;
  SOURCE: string;
  BAR_OPEN_TIME_UTC?: Date | string | null;
  VOLUME?: number | null;
  OPEN_PRICE?: number | null;
  HIGH_PRICE?: number | null;
  LOW_PRICE?: number | null;
}

interface SearchOutBinds {
  p_total_count: number | null;
  p_result: oracledb.ResultSet<InstrumentCatalogRow>;
}

interface CursorOutBinds<T> {
  p_result: oracledb.ResultSet<T>;
}

interface EnsureInstrumentOutBinds {
  p_id: Buffer | null;
  p_created: number | null;
}

function mapInstrumentRow(row: InstrumentCatalogRow): MarketInstrumentRecord {
  return {
    instrumentId: row.INSTRUMENT_ID,
    ticker: row.TICKER,
    name: row.NAME,
    instrumentType: row.INSTRUMENT_TYPE as InstrumentCategory,
    currencyCode: row.CURRENCY_CODE,
    exchange: row.EXCHANGE ?? null,
    isin: row.ISIN ?? null,
    lastPrice:
      row.LAST_PRICE !== null && row.LAST_PRICE !== undefined ? Number(row.LAST_PRICE) : null,
    lastPriceTime: row.LAST_PRICE_TIME ? formatOracleDate(row.LAST_PRICE_TIME) : null,
    lastPriceSource: row.LAST_PRICE_SOURCE ?? null,
  };
}

export class OracleMarketRepository implements IMarketRepository {
  async searchInstruments(
    token: string,
    query: SearchInstrumentsQuery
  ): Promise<SearchInstrumentsPage> {
    const offset = query.offset ?? 0;
    const limit = query.limit ?? 50;

    return withOracleConnection(async (conn) => {
      const exec = await conn.execute<SearchOutBinds>(
        `BEGIN
           proxima_owner.pkg_market.search_instruments(
             p_token       => :p_token,
             p_query       => :p_query,
             p_type        => :p_type,
             p_currency    => :p_currency,
             p_offset      => :p_offset,
             p_limit       => :p_limit,
             p_total_count => :p_total_count,
             p_result      => :p_result
           );
         END;`,
        {
          p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_query: { val: query.query ?? null, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_type: { val: query.category ?? null, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_currency: { val: query.currency ?? null, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_offset: { val: offset, dir: oracledb.BIND_IN, type: oracledb.NUMBER },
          p_limit: { val: limit, dir: oracledb.BIND_IN, type: oracledb.NUMBER },
          p_total_count: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER },
          p_result: { dir: oracledb.BIND_OUT, type: oracledb.CURSOR },
        }
      );

      const rows = exec.outBinds?.p_result ? await readCursorRows(exec.outBinds.p_result) : [];
      return {
        items: rows.map(mapInstrumentRow),
        totalCount: Number(exec.outBinds?.p_total_count ?? 0),
        offset,
        limit,
      };
    });
  }

  async getInstrumentById(
    token: string,
    instrumentId: string
  ): Promise<MarketInstrumentRecord | null> {
    return withOracleConnection(async (conn) => {
      const exec = await conn.execute<CursorOutBinds<InstrumentCatalogRow>>(
        `BEGIN
           proxima_owner.pkg_market.get_instrument_by_id(
             p_token         => :p_token,
             p_instrument_id => :p_instrument_id,
             p_result        => :p_result
           );
         END;`,
        {
          p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_instrument_id: {
            val: hexToRaw(instrumentId),
            dir: oracledb.BIND_IN,
            type: oracledb.BUFFER,
          },
          p_result: { dir: oracledb.BIND_OUT, type: oracledb.CURSOR },
        }
      );

      const rows = exec.outBinds?.p_result ? await readCursorRows(exec.outBinds.p_result) : [];
      const first = rows[0];
      return first ? mapInstrumentRow(first) : null;
    });
  }

  async ensureCatalogInstrument(
    token: string,
    candidate: Omit<ExternalInstrumentCandidate, 'providerSymbol'>
  ): Promise<{ instrumentId: string; created: boolean }> {
    return withOracleConnection(
      async (conn) => {
        const exec = await conn.execute<EnsureInstrumentOutBinds>(
          `BEGIN
             proxima_owner.pkg_market.ensure_catalog_instrument(
               p_token    => :p_token,
               p_ticker   => :p_ticker,
               p_name     => :p_name,
               p_type     => :p_type,
               p_currency => :p_currency,
               p_exchange => :p_exchange,
               p_isin     => :p_isin,
               p_source   => :p_source,
               p_id       => :p_id,
               p_created  => :p_created
             );
           END;`,
          {
            p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_ticker: { val: candidate.ticker, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_name: { val: candidate.name, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_type: { val: candidate.instrumentType, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_currency: { val: candidate.currencyCode, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_exchange: { val: candidate.exchange, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_isin: { val: candidate.isin, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_source: { val: candidate.source, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_id: { dir: oracledb.BIND_OUT, type: oracledb.BUFFER, maxSize: 16 },
            p_created: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER },
          }
        );

        return {
          instrumentId: rawToHex(exec.outBinds?.p_id),
          created: Number(exec.outBinds?.p_created ?? 0) === 1,
        };
      },
      { transactional: true }
    );
  }

  async upsertProviderPrices(
    token: string,
    instrumentId: string,
    bars: OhlcvBar[]
  ): Promise<number> {
    if (bars.length === 0) return 0;

    return withOracleConnection(
      async (conn) => {
        const instrumentRaw = hexToRaw(instrumentId);
        let saved = 0;

        for (const bar of bars) {
          const priceUtc = toOracleUtcTimestampString(bar.priceTimeUtc);
          const openUtc = bar.barOpenTimeUtc ? toOracleUtcTimestampString(bar.barOpenTimeUtc) : null;

          await conn.execute(
            `BEGIN
               proxima_owner.pkg_market.upsert_provider_price(
                 p_token         => :p_token,
                 p_instrument_id => :p_instrument_id,
                 p_price_time    => TO_TIMESTAMP_TZ(:p_price_time, 'YYYY-MM-DD"T"HH24:MI:SS.FF3TZH:TZM'),
                 p_price         => :p_price,
                 p_currency      => :p_currency,
                 p_source        => :p_source,
                 p_bar_open_time => CASE
                                      WHEN :p_bar_open_time IS NULL THEN NULL
                                      ELSE TO_TIMESTAMP_TZ(:p_bar_open_time, 'YYYY-MM-DD"T"HH24:MI:SS.FF3TZH:TZM')
                                    END,
                 p_volume        => :p_volume,
                 p_open_price    => :p_open_price,
                 p_high_price    => :p_high_price,
                 p_low_price     => :p_low_price
               );
             END;`,
            {
              p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
              p_instrument_id: { val: instrumentRaw, dir: oracledb.BIND_IN, type: oracledb.BUFFER },
              p_price_time: { val: priceUtc, dir: oracledb.BIND_IN, type: oracledb.STRING },
              p_price: { val: bar.price, dir: oracledb.BIND_IN, type: oracledb.NUMBER },
              p_currency: { val: bar.currency, dir: oracledb.BIND_IN, type: oracledb.STRING },
              p_source: { val: bar.source, dir: oracledb.BIND_IN, type: oracledb.STRING },
              p_bar_open_time: { val: openUtc, dir: oracledb.BIND_IN, type: oracledb.STRING },
              p_volume: { val: bar.volume, dir: oracledb.BIND_IN, type: oracledb.NUMBER },
              p_open_price: { val: bar.openPrice, dir: oracledb.BIND_IN, type: oracledb.NUMBER },
              p_high_price: { val: bar.highPrice, dir: oracledb.BIND_IN, type: oracledb.NUMBER },
              p_low_price: { val: bar.lowPrice, dir: oracledb.BIND_IN, type: oracledb.NUMBER },
            }
          );
          saved += 1;
        }

        return saved;
      },
      { transactional: true }
    );
  }

  async upsertProviderExchangeRates(token: string, rates: ExchangeRateQuote[]): Promise<number> {
    if (rates.length === 0) return 0;

    return withOracleConnection(
      async (conn) => {
        let saved = 0;

        for (const rate of rates) {
          await conn.execute(
            `BEGIN
               proxima_owner.pkg_market.upsert_provider_exchange_rate(
                 p_token         => :p_token,
                 p_rate_date     => TO_DATE(:p_rate_date, 'YYYY-MM-DD'),
                 p_from_currency => :p_from_currency,
                 p_to_currency   => :p_to_currency,
                 p_rate          => :p_rate,
                 p_source        => :p_source
               );
             END;`,
            {
              p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
              p_rate_date: { val: rate.rateDate, dir: oracledb.BIND_IN, type: oracledb.STRING },
              p_from_currency: {
                val: rate.fromCurrency,
                dir: oracledb.BIND_IN,
                type: oracledb.STRING,
              },
              p_to_currency: { val: rate.toCurrency, dir: oracledb.BIND_IN, type: oracledb.STRING },
              p_rate: { val: rate.rate, dir: oracledb.BIND_IN, type: oracledb.NUMBER },
              p_source: { val: rate.source, dir: oracledb.BIND_IN, type: oracledb.STRING },
            }
          );
          saved += 1;
        }

        return saved;
      },
      { transactional: true }
    );
  }

  async getPriceHistory(
    token: string,
    instrumentId: string,
    fromIso: string,
    toIso: string,
    includeBarMetadata = true
  ): Promise<PriceHistoryPoint[]> {
    const fromUtc = toOracleUtcTimestampString(fromIso);
    const toUtc = toOracleUtcTimestampString(toIso);

    return withOracleConnection(async (conn) => {
      const exec = await conn.execute<CursorOutBinds<PriceHistoryRow>>(
        `BEGIN
           proxima_owner.pkg_market.get_price_history(
             p_token                => :p_token,
             p_instrument_id        => :p_instrument_id,
             p_from_time            => TO_TIMESTAMP_TZ(:p_from_time, 'YYYY-MM-DD"T"HH24:MI:SS.FF3TZH:TZM'),
             p_to_time              => TO_TIMESTAMP_TZ(:p_to_time, 'YYYY-MM-DD"T"HH24:MI:SS.FF3TZH:TZM'),
             p_result               => :p_result,
             p_include_bar_metadata => :p_include_bar_metadata
           );
         END;`,
        {
          p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_instrument_id: {
            val: hexToRaw(instrumentId),
            dir: oracledb.BIND_IN,
            type: oracledb.BUFFER,
          },
          p_from_time: { val: fromUtc, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_to_time: { val: toUtc, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_result: { dir: oracledb.BIND_OUT, type: oracledb.CURSOR },
          p_include_bar_metadata: {
            val: includeBarMetadata ? 1 : 0,
            dir: oracledb.BIND_IN,
            type: oracledb.NUMBER,
          },
        }
      );

      const rows = exec.outBinds?.p_result ? await readCursorRows(exec.outBinds.p_result) : [];
      return rows.map((row) => ({
        instrumentId: row.INSTRUMENT_ID,
        priceTimeUtc: formatOracleDate(row.PRICE_TIME_UTC),
        price: Number(row.PRICE),
        currency: row.CURRENCY,
        source: row.SOURCE,
        barOpenTimeUtc: row.BAR_OPEN_TIME_UTC ? formatOracleDate(row.BAR_OPEN_TIME_UTC) : null,
        volume: row.VOLUME !== null && row.VOLUME !== undefined ? Number(row.VOLUME) : null,
        openPrice:
          row.OPEN_PRICE !== null && row.OPEN_PRICE !== undefined ? Number(row.OPEN_PRICE) : null,
        highPrice:
          row.HIGH_PRICE !== null && row.HIGH_PRICE !== undefined ? Number(row.HIGH_PRICE) : null,
        lowPrice:
          row.LOW_PRICE !== null && row.LOW_PRICE !== undefined ? Number(row.LOW_PRICE) : null,
      }));
    });
  }
}
