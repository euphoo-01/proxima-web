import { describe, expect, it } from 'vitest';
import { CashService } from '@/application/cash/cash-service';
import type { ICashRepository } from '@/domain/cash/cash-repository';
import type {
  CashActivity,
  ExchangeOperation,
  PortfolioValuationSnapshot,
  PostCashCommand,
  PostExchangeCommand,
} from '@/domain/cash/types';
import { ValidationError } from '@/domain/errors';

class FakeCashRepository implements ICashRepository {
  readonly cashPosts: PostCashCommand[] = [];
  readonly fxPosts: PostExchangeCommand[] = [];

  async getCashActivity(): Promise<CashActivity> {
    return { balances: [], operations: [] };
  }

  async getExchangeHistory(): Promise<ExchangeOperation[]> {
    return [];
  }

  async postCashEntry(_token: string, command: PostCashCommand) {
    this.cashPosts.push(command);
    return { transactionId: '11111111111111111111111111111111' };
  }

  async postExchange(_token: string, command: PostExchangeCommand): Promise<void> {
    this.fxPosts.push(command);
  }

  async getValuationSnapshot(
    _token: string,
    _portfolioId: string,
    asOfIso: string
  ): Promise<PortfolioValuationSnapshot> {
    return {
      baseCurrency: 'USD',
      asOfTime: asOfIso,
      totalValue: 1000,
      cashValue: 1000,
      assetValue: 0,
      netExternalFlows: 1000,
      pnl: 0,
      roiPercent: 0,
      missingCount: 0,
      issues: [],
      valuationDetailsJson: null,
    };
  }
}

const PORTFOLIO_ID = '00112233445566778899AABBCCDDEEFF';

describe('CashService (через интерфейс ICashRepository)', () => {
  it('запрещает обмен валюты саму на себя', async () => {
    const repo = new FakeCashRepository();
    const service = new CashService(repo);

    await expect(
      service.postExchange('tok', {
        portfolioId: PORTFOLIO_ID,
        tradeDateIso: '2026-12-01T10:00:00.000Z',
        fromCurrency: 'USD',
        toCurrency: 'usd',
        debitAmount: 100,
        creditAmount: 100,
        feeAmount: 0,
      })
    ).rejects.toBeInstanceOf(ValidationError);

    expect(repo.fxPosts).toHaveLength(0);
  });

  it('отклоняет дату из будущего и нулевую сумму', async () => {
    const repo = new FakeCashRepository();
    const service = new CashService(repo);

    await expect(
      service.postCashEntry('tok', {
        portfolioId: PORTFOLIO_ID,
        type: 'Deposit',
        tradeDateIso: '2099-01-01T00:00:00.000Z',
        amount: 500,
        currency: 'USD',
      })
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      service.postCashEntry('tok', {
        portfolioId: PORTFOLIO_ID,
        type: 'Deposit',
        tradeDateIso: '2026-12-01T10:00:00.000Z',
        amount: 0,
        currency: 'USD',
      })
    ).rejects.toBeInstanceOf(ValidationError);

    expect(repo.cashPosts).toHaveLength(0);
  });

  it('нормализует коды валют и передаёт валидный обмен в репозиторий', async () => {
    const repo = new FakeCashRepository();
    const service = new CashService(repo);

    await service.postExchange('tok', {
      portfolioId: PORTFOLIO_ID.toLowerCase(),
      tradeDateIso: '2026-12-01T10:00:00.000Z',
      fromCurrency: 'usd',
      toCurrency: 'eur',
      debitAmount: 500,
      creditAmount: 455,
      feeAmount: 2,
    });

    expect(repo.fxPosts).toHaveLength(1);
    expect(repo.fxPosts[0]?.fromCurrency).toBe('USD');
    expect(repo.fxPosts[0]?.toCurrency).toBe('EUR');
    expect(repo.fxPosts[0]?.portfolioId).toBe(PORTFOLIO_ID);
  });
});
