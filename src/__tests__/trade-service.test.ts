import { describe, expect, it } from 'vitest';
import { TradeService } from '@/application/trades/trade-service';
import { ValidationError } from '@/domain/errors';
import type { ITradeRepository } from '@/domain/trades/trade-repository';
import type {
  CorrectHistoryEntryCommand,
  LedgerTransaction,
  PostTradeCommand,
  TradeActivity,
} from '@/domain/trades/types';

class FakeTradeRepository implements ITradeRepository {
  readonly trades: PostTradeCommand[] = [];
  readonly corrections: CorrectHistoryEntryCommand[] = [];
  readonly deletions: string[] = [];

  async getTradeActivity(): Promise<TradeActivity> {
    return { fifoComplete: true, positions: [], balances: [], realizedResults: [] };
  }

  async listTransactions(): Promise<LedgerTransaction[]> {
    return [];
  }

  async postTradeEntry(_token: string, command: PostTradeCommand) {
    this.trades.push(command);
    return { transactionId: '22222222222222222222222222222222' };
  }

  async correctHistoryEntry(_token: string, command: CorrectHistoryEntryCommand): Promise<void> {
    this.corrections.push(command);
  }

  async deleteHistoryEntry(
    _token: string,
    _portfolioId: string,
    transactionId: string
  ): Promise<void> {
    this.deletions.push(transactionId);
  }
}

const PORTFOLIO_ID = '00112233445566778899AABBCCDDEEFF';
const INSTRUMENT_ID = '00000000000000000000000000000001';
const TX_ID = 'ABCDEF0123456789ABCDEF0123456789';

describe('TradeService (через интерфейс ITradeRepository)', () => {
  it('отклоняет отрицательную комиссию или нецелый operationOrder до обращения к БД', async () => {
    const repo = new FakeTradeRepository();
    const service = new TradeService(repo);

    await expect(
      service.postTradeEntry('tok', {
        portfolioId: PORTFOLIO_ID,
        instrumentId: INSTRUMENT_ID,
        type: 'Buy',
        tradeDateIso: '2026-12-01T10:00:00.000Z',
        quantity: 5,
        price: 100,
        feeAmount: -1,
      })
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      service.correctHistoryEntry('tok', {
        portfolioId: PORTFOLIO_ID,
        transactionId: TX_ID,
        tradeDateIso: '2026-12-01T10:00:00.000Z',
        quantity: 5,
        price: 100,
        cashAmount: 0,
        feeAmount: 1,
        operationOrder: 1.5,
      })
    ).rejects.toBeInstanceOf(ValidationError);

    expect(repo.trades).toHaveLength(0);
    expect(repo.corrections).toHaveLength(0);
  });

  it('пропускает корректную сделку и правку истории', async () => {
    const repo = new FakeTradeRepository();
    const service = new TradeService(repo);

    await service.postTradeEntry('tok', {
      portfolioId: PORTFOLIO_ID.toLowerCase(),
      instrumentId: INSTRUMENT_ID,
      type: 'Buy',
      tradeDateIso: '2026-12-01T10:00:00.000Z',
      quantity: 2.5,
      price: 180,
      feeAmount: 0,
    });

    await service.correctHistoryEntry('tok', {
      portfolioId: PORTFOLIO_ID,
      transactionId: TX_ID.toLowerCase(),
      tradeDateIso: '2026-12-01T10:00:00.000Z',
      quantity: 3,
      price: 180,
      cashAmount: 0,
      feeAmount: 1.5,
      operationOrder: 2,
    });

    expect(repo.trades).toHaveLength(1);
    expect(repo.corrections[0]?.transactionId).toBe(TX_ID);
  });
});
