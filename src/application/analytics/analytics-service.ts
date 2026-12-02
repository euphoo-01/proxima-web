import type { IAnalyticsRepository } from '@/domain/analytics/analytics-repository';
import type {
  InstrumentRiskResult,
  InstrumentVwapResult,
  PortfolioPeriodAnalytics,
} from '@/domain/analytics/types';
import { ValidationError } from '@/domain/errors';
import {
  instrumentRiskInputSchema,
  instrumentVwapInputSchema,
  periodAnalyticsInputSchema,
} from './analytics-schemas';

export class AnalyticsService {
  constructor(private readonly repository: IAnalyticsRepository) {}

  async getPortfolioPeriodAnalytics(
    token: string,
    portfolioId: string,
    fromDate?: string | null,
    toDate?: string | null
  ): Promise<PortfolioPeriodAnalytics> {
    const parsed = periodAnalyticsInputSchema.safeParse({ portfolioId, fromDate, toDate });
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? 'Некорректные параметры аналитики портфеля.'
      );
    }

    return this.repository.getPortfolioPeriodAnalytics(
      token,
      parsed.data.portfolioId,
      parsed.data.fromDate,
      parsed.data.toDate
    );
  }

  async getInstrumentVwap(
    token: string,
    instrumentId: string,
    fromDate: string,
    toDate: string,
    source?: string | null
  ): Promise<InstrumentVwapResult> {
    const parsed = instrumentVwapInputSchema.safeParse({
      instrumentId,
      fromDate,
      toDate,
      source,
    });
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? 'Некорректные параметры расчёта VWAP.'
      );
    }

    return this.repository.getInstrumentVwap(
      token,
      parsed.data.instrumentId,
      parsed.data.fromDate,
      parsed.data.toDate,
      parsed.data.source
    );
  }

  async getInstrumentRisk(
    token: string,
    instrumentId: string,
    fromDate: string,
    toDate: string,
    source: string,
    periodsPerYear: 252 | 365,
    riskFreePercent: number | null = null
  ): Promise<InstrumentRiskResult> {
    const parsed = instrumentRiskInputSchema.safeParse({
      instrumentId,
      fromDate,
      toDate,
      source,
      periodsPerYear,
      riskFreePercent,
    });
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? 'Некорректные параметры расчёта риска инструмента.'
      );
    }

    return this.repository.getInstrumentRisk(
      token,
      parsed.data.instrumentId,
      parsed.data.fromDate,
      parsed.data.toDate,
      parsed.data.source,
      parsed.data.periodsPerYear,
      parsed.data.riskFreePercent ?? null
    );
  }
}
