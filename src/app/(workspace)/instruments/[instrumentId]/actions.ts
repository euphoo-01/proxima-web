'use server';

import { requireActionSession } from '@/app/(workspace)/auth-guard';
import { container } from '@/composition/container';
import type { InstrumentRiskResult, InstrumentVwapResult } from '@/domain/analytics/types';
import { DomainError } from '@/domain/errors';
import type { PriceHistoryPoint } from '@/domain/market/types';

export interface InstrumentAnalyticsBundle {
  vwap: InstrumentVwapResult;
  risk: InstrumentRiskResult | null;
  history: PriceHistoryPoint[];
}

export async function loadInstrumentAnalyticsAction(input: {
  instrumentId: string;
  instrumentType: string;
  fromDate: string;
  toDate: string;
}): Promise<{ data?: InstrumentAnalyticsBundle; error?: string }> {
  try {
    const session = await requireActionSession();
    const fromIso = `${input.fromDate}T00:00:00.000Z`;
    const toIso = `${input.toDate}T23:59:59.999Z`;

    const [vwap, history] = await Promise.all([
      container.analyticsService.getInstrumentVwap(
        session.token,
        input.instrumentId,
        input.fromDate,
        input.toDate
      ),
      container.marketService.getPriceHistory(
        session.token,
        input.instrumentId,
        fromIso,
        toIso,
        true
      ),
    ]);

    let risk: InstrumentRiskResult | null = null;
    if (vwap.source) {
      const periods = input.instrumentType === 'Cryptocurrency' ? 365 : 252;
      risk = await container.analyticsService.getInstrumentRisk(
        session.token,
        input.instrumentId,
        input.fromDate,
        input.toDate,
        vwap.source,
        periods,
        null
      );
    }

    return { data: { vwap, risk, history } };
  } catch (error) {
    if (error instanceof DomainError) {
      return { error: error.message };
    }
    return { error: 'Не удалось рассчитать аналитику инструмента.' };
  }
}
