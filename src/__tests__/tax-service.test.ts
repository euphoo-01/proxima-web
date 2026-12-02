import { describe, expect, it } from 'vitest';
import { TaxService } from '@/application/tax/tax-service';
import { ValidationError } from '@/domain/errors';
import type { ITaxRepository } from '@/domain/tax/tax-repository';
import type { CalculateTaxQuery, PortfolioTaxReport } from '@/domain/tax/types';

const PORTFOLIO_ID = 'A'.repeat(32);

class FakeTaxRepository implements ITaxRepository {
  lastQuery: CalculateTaxQuery | null = null;

  async calculatePortfolioTax(
    _token: string,
    query: CalculateTaxQuery
  ): Promise<PortfolioTaxReport> {
    this.lastQuery = query;
    return {
      taxYear: query.taxYear,
      profile: query.profile,
      cryptoRegime: query.cryptoRegime,
      currency: 'BYN',
      status: 'COMPLETE',
      totalSellEvents: 1,
      completeSellEvents: 1,
      excludedSellEvents: 0,
      availableTaxableBaseByn: 1000,
      availableTaxDueByn: 130,
      securities: {
        proceedsByn: 3000,
        costByn: 2000,
        gainsByn: 1000,
        lossesByn: 0,
        taxableBaseByn: 1000,
        taxDueByn: 130,
      },
      crypto: {
        proceedsByn: 0,
        costByn: 0,
        gainsByn: 0,
        lossesByn: 0,
        taxableBaseByn: 0,
        taxDueByn: 0,
        exemptApplied: query.cryptoRegime === 'HTP_EXEMPT',
      },
      issuesCount: 0,
      issues: [],
      events: [],
      ruleSet: {
        version: `BY-PIT-${query.taxYear}`,
        baseRatePercent: 13,
        firstThresholdByn: 350000,
        secondThresholdByn: 600000,
        disclaimer: 'test',
      },
    };
  }
}

describe('TaxService', () => {
  it('отклоняет некорректный год (будущий или до 2000)', async () => {
    const service = new TaxService(new FakeTaxRepository());

    await expect(
      service.calculatePortfolioTax('tok', {
        portfolioId: PORTFOLIO_ID,
        taxYear: 1999,
        profile: 'INDIVIDUAL',
        cryptoRegime: 'FOREIGN_13',
      })
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      service.calculatePortfolioTax('tok', {
        portfolioId: PORTFOLIO_ID,
        taxYear: new Date().getUTCFullYear() + 1,
        profile: 'INDIVIDUAL',
        cryptoRegime: 'FOREIGN_13',
      })
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('передаёт корректные параметры расчёта в ITaxRepository', async () => {
    const repo = new FakeTaxRepository();
    const service = new TaxService(repo);

    const report = await service.calculatePortfolioTax('tok', {
      portfolioId: PORTFOLIO_ID,
      taxYear: 2026,
      profile: 'INDIVIDUAL',
      cryptoRegime: 'HTP_EXEMPT',
    });

    expect(report.currency).toBe('BYN');
    expect(report.crypto.exemptApplied).toBe(true);
    expect(repo.lastQuery?.taxYear).toBe(2026);
  });
});
