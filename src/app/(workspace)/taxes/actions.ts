'use server';

import { revalidatePath } from 'next/cache';
import { requireActionSession } from '@/app/(workspace)/auth-guard';
import { container } from '@/composition/container';
import { DomainError } from '@/domain/errors';
import type { CalculateTaxQuery, PortfolioTaxReport } from '@/domain/tax/types';

export async function calculateTaxAction(
  query: CalculateTaxQuery
): Promise<{ report?: PortfolioTaxReport; error?: string }> {
  try {
    const session = await requireActionSession();
    const report = await container.taxService.calculatePortfolioTax(session.token, query);
    return { report };
  } catch (error) {
    if (error instanceof DomainError) {
      return { error: error.message };
    }
    return { error: 'Не удалось рассчитать налоги.' };
  }
}

export async function syncNbrbAndRecalculateAction(
  query: CalculateTaxQuery
): Promise<{
  report?: PortfolioTaxReport;
  syncedRates?: number;
  warnings?: string[];
  error?: string;
}> {
  try {
    const session = await requireActionSession();
    const ratesReport = await container.marketService.refreshExchangeRates(session.token, 365);
    const report = await container.taxService.calculatePortfolioTax(session.token, query);
    revalidatePath('/taxes');
    revalidatePath('/dashboard');
    return {
      report,
      syncedRates: ratesReport.syncedRates,
      warnings: ratesReport.warnings,
    };
  } catch (error) {
    if (error instanceof DomainError) {
      return { error: error.message };
    }
    return { error: 'Не удалось загрузить курсы НБРБ и пересчитать налог.' };
  }
}
