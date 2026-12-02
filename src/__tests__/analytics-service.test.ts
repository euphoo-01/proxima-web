import { describe, expect, it } from 'vitest';
import { AnalyticsService } from '@/application/analytics/analytics-service';
import type { IAnalyticsRepository } from '@/domain/analytics/analytics-repository';
import type {
  InstrumentRiskResult,
  InstrumentVwapResult,
  PortfolioPeriodAnalytics,
} from '@/domain/analytics/types';
import { ValidationError } from '@/domain/errors';

const PORTFOLIO_ID = 'A'.repeat(32);
const INSTRUMENT_ID = 'B'.repeat(32);

class FakeAnalyticsRepository implements IAnalyticsRepository {
  async getPortfolioPeriodAnalytics(
    _token: string,
    _portfolioId: string,
    fromDate?: string | null,
    toDate?: string | null
  ): Promise<PortfolioPeriodAnalytics> {
    return {
      baseCurrency: 'USD',
      fromDate: fromDate ?? '2026-11-01',
      toDate: toDate ?? '2026-11-10',
      startValue: 1000,
      endValue: 1100,
      endCashValue: 1100,
      endAssetValue: 0,
      netExternalFlows: 1000,
      pnl: 100,
      roiPercent: 10,
      twrPercent: 10,
      activeDays: 10,
      missingCount: 0,
      issues: [],
      series: [],
      risk: {
        calculationStatus: 'OBSERVED_PORTFOLIO_SERIES',
        calendarMode: 'TRADING_252',
        periodsPerYear: 252,
        returnCount: 9,
        riskFreeStatus: 'CONFIGURED',
        riskFreeRatePercent: 4,
        riskFreeCurrency: 'USD',
        volatilityAnnualPercent: 12.5,
        sharpeRatio: 1.4,
        maxDrawdownPercent: 3.2,
        mddPeakDate: '2026-11-03',
        mddTroughDate: '2026-11-05',
      },
    };
  }

  async getInstrumentVwap(
    _token: string,
    instrumentId: string,
    fromDate: string,
    toDate: string
  ): Promise<InstrumentVwapResult> {
    return {
      instrumentId,
      ticker: 'AAPL',
      currency: 'USD',
      source: 'Alpaca',
      fromDate,
      toDate,
      totalBars: 10,
      volumeBars: 10,
      missingVolumeBars: 0,
      totalVolume: 1000,
      vwap: 205.5,
      latestPrice: 210,
      priceVsVwapPercent: 2.19,
      priceBasis: 'TYPICAL_HLC3',
      calculationStatus: 'COMPLETE',
    };
  }

  async getInstrumentRisk(): Promise<InstrumentRiskResult> {
    return {
      priceCount: 10,
      returnCount: 9,
      firstDay: '2026-11-01',
      lastDay: '2026-11-10',
      source: 'Alpaca',
      periodsPerYear: 252,
      riskFreeRatePercent: 4,
      annualizedVolatility: 0.18,
      sharpeRatio: 1.1,
      maximumDrawdown: 0.04,
      maxCalendarGapDays: 3,
      calculationStatus: 'OBSERVED_DAILY_SERIES',
      riskFreeStatus: 'CONFIGURED',
    };
  }
}

describe('AnalyticsService', () => {
  it('отклоняет перевёрнутый диапазон дат в периодной аналитике и VWAP', async () => {
    const service = new AnalyticsService(new FakeAnalyticsRepository());

    await expect(
      service.getPortfolioPeriodAnalytics('tok', PORTFOLIO_ID, '2026-11-10', '2026-11-01')
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      service.getInstrumentVwap('tok', INSTRUMENT_ID, '2026-11-10', '2026-11-01')
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      service.getInstrumentRisk('tok', INSTRUMENT_ID, '2026-11-01', '2026-11-10', '', 252)
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('возвращает агрегаты портфеля, риск и VWAP через интерфейс репозитория', async () => {
    const service = new AnalyticsService(new FakeAnalyticsRepository());

    const period = await service.getPortfolioPeriodAnalytics('tok', PORTFOLIO_ID);
    expect(period.risk.sharpeRatio).toBe(1.4);
    expect(period.risk.calendarMode).toBe('TRADING_252');

    const vwap = await service.getInstrumentVwap('tok', INSTRUMENT_ID, '2026-11-01', '2026-11-10');
    expect(vwap.vwap).toBe(205.5);
    expect(vwap.calculationStatus).toBe('COMPLETE');
  });
});
