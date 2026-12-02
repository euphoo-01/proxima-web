import type { ValuationIssue } from '@/domain/cash/types';

export type PortfolioRiskCalculationStatus =
  | 'OBSERVED_PORTFOLIO_SERIES'
  | 'INSUFFICIENT_DATA'
  | 'ZERO_VOLATILITY'
  | 'INCOMPLETE_VALUATION_DATA';

export type PortfolioCalendarMode =
  | 'TRADING_252'
  | 'CRYPTO_365'
  | 'MIXED_365'
  | 'CALENDAR_365';

export type RiskFreeStatus =
  | 'CONFIGURED'
  | 'MISSING_RISK_FREE_RATE'
  | 'RISK_FREE_CURRENCY_MISMATCH';

export interface PortfolioRiskMetrics {
  calculationStatus: PortfolioRiskCalculationStatus;
  calendarMode: PortfolioCalendarMode;
  periodsPerYear: number;
  returnCount: number;
  riskFreeStatus: RiskFreeStatus;
  riskFreeRatePercent: number | null;
  riskFreeCurrency: string | null;
  volatilityAnnualPercent: number | null;
  sharpeRatio: number | null;
  maxDrawdownPercent: number | null;
  mddPeakDate: string | null;
  mddTroughDate: string | null;
}

export interface PortfolioSeriesPoint {
  date: string;
  totalValue: number | null;
  cashValue: number | null;
  assetValue: number | null;
  externalFlow: number | null;
  dailyReturnPercent: number | null;
  drawdownPercent: number | null;
  complete: boolean;
}

export interface PortfolioPeriodAnalytics {
  baseCurrency: string;
  fromDate: string;
  toDate: string;
  startValue: number | null;
  endValue: number | null;
  endCashValue: number | null;
  endAssetValue: number | null;
  netExternalFlows: number | null;
  pnl: number | null;
  roiPercent: number | null;
  twrPercent: number | null;
  activeDays: number;
  missingCount: number;
  issues: ValuationIssue[];
  series: PortfolioSeriesPoint[];
  risk: PortfolioRiskMetrics;
}

export type VwapCalculationStatus =
  | 'COMPLETE'
  | 'PARTIAL_VOLUME'
  | 'MISSING_VOLUME'
  | 'NO_PRICE_DATA';

export type VwapPriceBasis = 'TYPICAL_HLC3' | 'CLOSE_PRICE' | 'MIXED' | null;

export interface InstrumentVwapResult {
  instrumentId: string;
  ticker: string;
  currency: string;
  source: string | null;
  fromDate: string;
  toDate: string;
  totalBars: number;
  volumeBars: number;
  missingVolumeBars: number;
  totalVolume: number | null;
  vwap: number | null;
  latestPrice: number | null;
  priceVsVwapPercent: number | null;
  priceBasis: VwapPriceBasis;
  calculationStatus: VwapCalculationStatus;
}

export interface InstrumentRiskResult {
  priceCount: number;
  returnCount: number;
  firstDay: string | null;
  lastDay: string | null;
  source: string;
  periodsPerYear: number;
  riskFreeRatePercent: number | null;
  annualizedVolatility: number | null;
  sharpeRatio: number | null;
  maximumDrawdown: number | null;
  maxCalendarGapDays: number | null;
  calculationStatus: 'INSUFFICIENT_DATA' | 'OBSERVED_DAILY_SERIES';
  riskFreeStatus: RiskFreeStatus;
}
