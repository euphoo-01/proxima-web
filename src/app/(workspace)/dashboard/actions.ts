'use server';

import { revalidatePath } from 'next/cache';
import { requireActionSession } from '@/app/(workspace)/auth-guard';
import { container } from '@/composition/container';
import type {
  InstrumentVwapResult,
  PortfolioPeriodAnalytics,
} from '@/domain/analytics/types';
import { DomainError } from '@/domain/errors';

export interface DashboardAnalyticsBundle {
  analytics: PortfolioPeriodAnalytics;
  vwapByInstrumentId: Record<string, InstrumentVwapResult>;
}

function default90DayWindow(): { fromDate: string; toDate: string } {
  const now = new Date();
  const from = new Date(now.getTime() - 90 * 86_400_000);
  return {
    fromDate: from.toISOString().slice(0, 10),
    toDate: now.toISOString().slice(0, 10),
  };
}

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof DomainError) return error.message;
  return fallback;
}

export async function loadDashboardAnalyticsAction(input: {
  portfolioId: string;
  fromDate?: string | null;
  toDate?: string | null;
  instrumentIds: string[];
}): Promise<{ data?: DashboardAnalyticsBundle; error?: string }> {
  try {
    const session = await requireActionSession();
    const analytics = await container.analyticsService.getPortfolioPeriodAnalytics(
      session.token,
      input.portfolioId,
      input.fromDate ?? null,
      input.toDate ?? null
    );

    const win = default90DayWindow();
    const vwapFrom = input.fromDate ?? win.fromDate;
    const vwapTo = input.toDate ?? win.toDate;

    const vwapPairs = await Promise.all(
      input.instrumentIds.map(async (id) => {
        try {
          const vwap = await container.analyticsService.getInstrumentVwap(
            session.token,
            id,
            vwapFrom,
            vwapTo
          );
          return [id, vwap] as const;
        } catch {
          return null;
        }
      })
    );

    const vwapByInstrumentId: Record<string, InstrumentVwapResult> = {};
    for (const pair of vwapPairs) {
      if (pair) vwapByInstrumentId[pair[0]] = pair[1];
    }

    return {
      data: {
        analytics,
        vwapByInstrumentId,
      },
    };
  } catch (error) {
    return { error: getErrorMessage(error, 'Не удалось пересчитать аналитику периода.') };
  }
}

export async function saveRiskFreeRateAction(input: {
  riskFreeRatePercent: number | null;
  riskFreeCurrency: string | null;
}): Promise<{ ok?: boolean; error?: string }> {
  try {
    const session = await requireActionSession();
    await container.settingsService.saveRiskFreeAssumption(
      session.token,
      input.riskFreeRatePercent,
      input.riskFreeCurrency
    );
    revalidatePath('/dashboard');
    revalidatePath('/instruments');
    return { ok: true };
  } catch (error) {
    return { error: getErrorMessage(error, 'Не удалось сохранить безрисковую ставку.') };
  }
}

export async function refreshPortfolioPositionsQuotesAction(input: {
  instrumentIds: string[];
  daysBack?: number;
}): Promise<{ syncedCount?: number; warnings?: string[]; error?: string }> {
  try {
    const session = await requireActionSession();
    const days = input.daysBack ?? 90;
    let syncedCount = 0;
    const warnings: string[] = [];

    for (const id of input.instrumentIds) {
      try {
        const res = await container.marketService.refreshInstrumentQuotes(session.token, id, days);
        syncedCount += res.syncedBars;
        if (res.warning) warnings.push(`${res.instrument.ticker}: ${res.warning}`);
      } catch (err) {
        const msg = err instanceof DomainError ? err.message : 'ошибка обновления котировок';
        warnings.push(msg);
      }
    }

    const ratesReport = await container.marketService.refreshExchangeRates(session.token, days);
    syncedCount += ratesReport.syncedRates;
    warnings.push(...ratesReport.warnings);

    revalidatePath('/dashboard');
    revalidatePath('/instruments');
    return { syncedCount, warnings };
  } catch (error) {
    return { error: getErrorMessage(error, 'Не удалось обновить рыночные данные портфеля.') };
  }
}
