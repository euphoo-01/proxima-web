import oracledb from 'oracledb';
import type { IAnalyticsRepository } from '@/domain/analytics/analytics-repository';
import type {
  InstrumentRiskResult,
  InstrumentVwapResult,
  PortfolioCalendarMode,
  PortfolioPeriodAnalytics,
  PortfolioRiskCalculationStatus,
  PortfolioRiskMetrics,
  PortfolioSeriesPoint,
  RiskFreeStatus,
  VwapCalculationStatus,
  VwapPriceBasis,
} from '@/domain/analytics/types';
import type { ValuationIssue } from '@/domain/cash/types';
import { hexToRaw, readCursorRows, readOracleClob, withOracleConnection } from './oracle-pool';

interface PeriodAnalyticsOutBinds {
  p_result: oracledb.Lob | string | null;
}

interface CursorOutBinds<T> {
  p_result: oracledb.ResultSet<T>;
}

interface VwapRow {
  INSTRUMENT_ID: string;
  TICKER: string;
  CURRENCY: string;
  SOURCE: string | null;
  FROM_DATE: Date | string;
  TO_DATE: Date | string;
  TOTAL_BARS: number;
  VOLUME_BARS: number;
  MISSING_VOLUME_BARS: number;
  TOTAL_VOLUME: number | null;
  VWAP: number | null;
  LATEST_PRICE: number | null;
  PRICE_VS_VWAP_PERCENT: number | null;
  PRICE_BASIS: string | null;
  CALCULATION_STATUS: string;
}

interface InstrumentRiskRow {
  PRICE_COUNT: number;
  RETURN_COUNT: number;
  FIRST_DAY: Date | string | null;
  LAST_DAY: Date | string | null;
  SOURCE: string;
  PERIODS_PER_YEAR: number;
  RISK_FREE_RATE_PERCENT: number | null;
  ANNUALIZED_VOLATILITY: number | null;
  SHARPE_RATIO: number | null;
  MAXIMUM_DRAWDOWN: number | null;
  MAX_CALENDAR_GAP_DAYS: number | null;
  CALCULATION_STATUS: string;
  RISK_FREE_STATUS: string;
}

function nullableNum(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function formatDateOnly(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  if (typeof value === 'string') return value.slice(0, 10);
  const yyyy = value.getFullYear();
  const mm = String(value.getMonth() + 1).padStart(2, '0');
  const dd = String(value.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function parseIssues(raw: unknown): ValuationIssue[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => {
    const obj = (typeof item === 'object' && item !== null ? item : {}) as Record<string, unknown>;
    return {
      kind: typeof obj.kind === 'string' ? obj.kind : 'unknown',
      resourceId: typeof obj.resource_id === 'string' ? obj.resource_id : null,
      currency: typeof obj.currency === 'string' ? obj.currency : null,
      label: typeof obj.label === 'string' ? obj.label : null,
    };
  });
}

function parseSeries(raw: unknown): PortfolioSeriesPoint[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => {
    const obj = (typeof item === 'object' && item !== null ? item : {}) as Record<string, unknown>;
    return {
      date: typeof obj.date === 'string' ? obj.date : '',
      totalValue: nullableNum(obj.total_value),
      cashValue: nullableNum(obj.cash_value),
      assetValue: nullableNum(obj.asset_value),
      externalFlow: nullableNum(obj.external_flow),
      dailyReturnPercent: nullableNum(obj.daily_return_percent),
      drawdownPercent: nullableNum(obj.drawdown_percent),
      complete: Boolean(obj.complete),
    };
  });
}

function parseRisk(raw: unknown): PortfolioRiskMetrics {
  const obj = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  return {
    calculationStatus: (typeof obj.calculation_status === 'string'
      ? obj.calculation_status
      : 'INSUFFICIENT_DATA') as PortfolioRiskCalculationStatus,
    calendarMode: (typeof obj.calendar_mode === 'string'
      ? obj.calendar_mode
      : 'CALENDAR_365') as PortfolioCalendarMode,
    periodsPerYear: Number(obj.periods_per_year ?? 365),
    returnCount: Number(obj.return_count ?? 0),
    riskFreeStatus: (typeof obj.risk_free_status === 'string'
      ? obj.risk_free_status
      : 'MISSING_RISK_FREE_RATE') as RiskFreeStatus,
    riskFreeRatePercent: nullableNum(obj.risk_free_rate_percent),
    riskFreeCurrency: typeof obj.risk_free_currency === 'string' ? obj.risk_free_currency : null,
    volatilityAnnualPercent: nullableNum(obj.volatility_annual_percent),
    sharpeRatio: nullableNum(obj.sharpe_ratio),
    maxDrawdownPercent: nullableNum(obj.max_drawdown_percent),
    mddPeakDate: typeof obj.mdd_peak_date === 'string' ? obj.mdd_peak_date : null,
    mddTroughDate: typeof obj.mdd_trough_date === 'string' ? obj.mdd_trough_date : null,
  };
}

export class OracleAnalyticsRepository implements IAnalyticsRepository {
  async getPortfolioPeriodAnalytics(
    token: string,
    portfolioId: string,
    fromDate?: string | null,
    toDate?: string | null
  ): Promise<PortfolioPeriodAnalytics> {
    return withOracleConnection(async (conn) => {
      const exec = await conn.execute<PeriodAnalyticsOutBinds>(
        `BEGIN
           proxima_owner.pkg_analytics.portfolio_period_analytics(
             p_token        => :p_token,
             p_portfolio_id => :p_portfolio_id,
             p_from_date    => CASE WHEN :p_from_date IS NULL THEN NULL ELSE TO_DATE(:p_from_date, 'YYYY-MM-DD') END,
             p_to_date      => CASE WHEN :p_to_date IS NULL THEN NULL ELSE TO_DATE(:p_to_date, 'YYYY-MM-DD') END,
             p_result       => :p_result
           );
         END;`,
        {
          p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_portfolio_id: {
            val: hexToRaw(portfolioId),
            dir: oracledb.BIND_IN,
            type: oracledb.BUFFER,
          },
          p_from_date: { val: fromDate ?? null, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_to_date: { val: toDate ?? null, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_result: { dir: oracledb.BIND_OUT, type: oracledb.CLOB },
        }
      );

      const rawClob = await readOracleClob(exec.outBinds?.p_result);
      const parsed = (rawClob ? JSON.parse(rawClob) : {}) as Record<string, unknown>;

      return {
        baseCurrency: typeof parsed.base_currency === 'string' ? parsed.base_currency : 'USD',
        fromDate: typeof parsed.from_date === 'string' ? parsed.from_date : '',
        toDate: typeof parsed.to_date === 'string' ? parsed.to_date : '',
        startValue: nullableNum(parsed.start_value),
        endValue: nullableNum(parsed.end_value),
        endCashValue: nullableNum(parsed.end_cash_value),
        endAssetValue: nullableNum(parsed.end_asset_value),
        netExternalFlows: nullableNum(parsed.net_external_flows),
        pnl: nullableNum(parsed.pnl),
        roiPercent: nullableNum(parsed.roi_percent),
        twrPercent: nullableNum(parsed.twr_percent),
        activeDays: Number(parsed.active_days ?? 0),
        missingCount: Number(parsed.missing_count ?? 0),
        issues: parseIssues(parsed.issues),
        series: parseSeries(parsed.series),
        risk: parseRisk(parsed.risk),
      };
    });
  }

  async getInstrumentVwap(
    token: string,
    instrumentId: string,
    fromDate: string,
    toDate: string,
    source?: string | null
  ): Promise<InstrumentVwapResult> {
    return withOracleConnection(async (conn) => {
      const exec = await conn.execute<CursorOutBinds<VwapRow>>(
        `BEGIN
           proxima_owner.pkg_analytics.instrument_vwap(
             p_token         => :p_token,
             p_instrument_id => :p_instrument_id,
             p_from_date     => TO_DATE(:p_from_date, 'YYYY-MM-DD'),
             p_to_date       => TO_DATE(:p_to_date, 'YYYY-MM-DD'),
             p_source        => :p_source,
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
          p_from_date: { val: fromDate, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_to_date: { val: toDate, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_source: { val: source ?? null, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_result: { dir: oracledb.BIND_OUT, type: oracledb.CURSOR },
        }
      );

      const rows = exec.outBinds?.p_result ? await readCursorRows(exec.outBinds.p_result) : [];
      const row = rows[0];
      if (!row) {
        return {
          instrumentId,
          ticker: '',
          currency: 'USD',
          source: null,
          fromDate,
          toDate,
          totalBars: 0,
          volumeBars: 0,
          missingVolumeBars: 0,
          totalVolume: null,
          vwap: null,
          latestPrice: null,
          priceVsVwapPercent: null,
          priceBasis: null,
          calculationStatus: 'NO_PRICE_DATA',
        };
      }

      return {
        instrumentId: row.INSTRUMENT_ID,
        ticker: row.TICKER,
        currency: row.CURRENCY,
        source: row.SOURCE ?? null,
        fromDate: formatDateOnly(row.FROM_DATE) ?? fromDate,
        toDate: formatDateOnly(row.TO_DATE) ?? toDate,
        totalBars: Number(row.TOTAL_BARS ?? 0),
        volumeBars: Number(row.VOLUME_BARS ?? 0),
        missingVolumeBars: Number(row.MISSING_VOLUME_BARS ?? 0),
        totalVolume: nullableNum(row.TOTAL_VOLUME),
        vwap: nullableNum(row.VWAP),
        latestPrice: nullableNum(row.LATEST_PRICE),
        priceVsVwapPercent: nullableNum(row.PRICE_VS_VWAP_PERCENT),
        priceBasis: (row.PRICE_BASIS ?? null) as VwapPriceBasis,
        calculationStatus: (row.CALCULATION_STATUS ?? 'NO_PRICE_DATA') as VwapCalculationStatus,
      };
    });
  }

  async getInstrumentRisk(
    token: string,
    instrumentId: string,
    fromDate: string,
    toDate: string,
    source: string,
    periodsPerYear: 252 | 365,
    riskFreePercent?: number | null
  ): Promise<InstrumentRiskResult> {
    return withOracleConnection(async (conn) => {
      const exec = await conn.execute<CursorOutBinds<InstrumentRiskRow>>(
        `BEGIN
           proxima_owner.pkg_analytics.instrument_risk(
             p_token             => :p_token,
             p_instrument_id     => :p_instrument_id,
             p_from_date         => TO_DATE(:p_from_date, 'YYYY-MM-DD'),
             p_to_date           => TO_DATE(:p_to_date, 'YYYY-MM-DD'),
             p_source            => :p_source,
             p_periods_per_year  => :p_periods_per_year,
             p_risk_free_percent => :p_risk_free_percent,
             p_result            => :p_result
           );
         END;`,
        {
          p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_instrument_id: {
            val: hexToRaw(instrumentId),
            dir: oracledb.BIND_IN,
            type: oracledb.BUFFER,
          },
          p_from_date: { val: fromDate, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_to_date: { val: toDate, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_source: { val: source, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_periods_per_year: { val: periodsPerYear, dir: oracledb.BIND_IN, type: oracledb.NUMBER },
          p_risk_free_percent: {
            val: riskFreePercent ?? null,
            dir: oracledb.BIND_IN,
            type: oracledb.NUMBER,
          },
          p_result: { dir: oracledb.BIND_OUT, type: oracledb.CURSOR },
        }
      );

      const rows = exec.outBinds?.p_result ? await readCursorRows(exec.outBinds.p_result) : [];
      const row = rows[0];
      if (!row) {
        return {
          priceCount: 0,
          returnCount: 0,
          firstDay: null,
          lastDay: null,
          source,
          periodsPerYear,
          riskFreeRatePercent: null,
          annualizedVolatility: null,
          sharpeRatio: null,
          maximumDrawdown: null,
          maxCalendarGapDays: null,
          calculationStatus: 'INSUFFICIENT_DATA',
          riskFreeStatus: 'MISSING_RISK_FREE_RATE',
        };
      }

      return {
        priceCount: Number(row.PRICE_COUNT ?? 0),
        returnCount: Number(row.RETURN_COUNT ?? 0),
        firstDay: formatDateOnly(row.FIRST_DAY),
        lastDay: formatDateOnly(row.LAST_DAY),
        source: row.SOURCE,
        periodsPerYear: Number(row.PERIODS_PER_YEAR ?? periodsPerYear),
        riskFreeRatePercent: nullableNum(row.RISK_FREE_RATE_PERCENT),
        annualizedVolatility: nullableNum(row.ANNUALIZED_VOLATILITY),
        sharpeRatio: nullableNum(row.SHARPE_RATIO),
        maximumDrawdown: nullableNum(row.MAXIMUM_DRAWDOWN),
        maxCalendarGapDays: nullableNum(row.MAX_CALENDAR_GAP_DAYS),
        calculationStatus:
          row.CALCULATION_STATUS === 'OBSERVED_DAILY_SERIES'
            ? 'OBSERVED_DAILY_SERIES'
            : 'INSUFFICIENT_DATA',
        riskFreeStatus: (row.RISK_FREE_STATUS ?? 'MISSING_RISK_FREE_RATE') as RiskFreeStatus,
      };
    });
  }
}
