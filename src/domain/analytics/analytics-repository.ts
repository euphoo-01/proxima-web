import type {
  InstrumentRiskResult,
  InstrumentVwapResult,
  PortfolioPeriodAnalytics,
} from './types';

// контракт расчётной аналитики портфеля, риска и рыночного vwap строго на стороне oracle
export interface IAnalyticsRepository {
  getPortfolioPeriodAnalytics(
    token: string,
    portfolioId: string,
    fromDate?: string | null,
    toDate?: string | null
  ): Promise<PortfolioPeriodAnalytics>;
  getInstrumentVwap(
    token: string,
    instrumentId: string,
    fromDate: string,
    toDate: string,
    source?: string | null
  ): Promise<InstrumentVwapResult>;
  getInstrumentRisk(
    token: string,
    instrumentId: string,
    fromDate: string,
    toDate: string,
    source: string,
    periodsPerYear: 252 | 365,
    riskFreePercent?: number | null
  ): Promise<InstrumentRiskResult>;
}
