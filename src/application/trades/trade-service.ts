import { ValidationError } from '@/domain/errors';
import type { ITradeRepository } from '@/domain/trades/trade-repository';
import type {
  CorrectHistoryEntryCommand,
  LedgerTransaction,
  PostTradeCommand,
  TradeActivity,
} from '@/domain/trades/types';
import { hexIdSchema } from '@/application/portfolios/portfolio-schemas';
import { correctHistorySchema, postTradeSchema } from './trade-schemas';

export class TradeService {
  constructor(private readonly repository: ITradeRepository) {}

  async getTradeActivity(token: string, portfolioId: string): Promise<TradeActivity> {
    const parsedId = hexIdSchema.safeParse(portfolioId);
    if (!parsedId.success) {
      throw new ValidationError('Некорректный идентификатор портфеля.');
    }
    return this.repository.getTradeActivity(token, parsedId.data);
  }

  async listTransactions(token: string, portfolioId: string): Promise<LedgerTransaction[]> {
    const parsedId = hexIdSchema.safeParse(portfolioId);
    if (!parsedId.success) {
      throw new ValidationError('Некорректный идентификатор портфеля.');
    }
    return this.repository.listTransactions(token, parsedId.data);
  }

  async postTradeEntry(
    token: string,
    command: PostTradeCommand
  ): Promise<{ transactionId: string }> {
    const parsed = postTradeSchema.safeParse(command);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? 'Некорректные параметры сделки.'
      );
    }
    return this.repository.postTradeEntry(token, parsed.data);
  }

  async correctHistoryEntry(token: string, command: CorrectHistoryEntryCommand): Promise<void> {
    const parsed = correctHistorySchema.safeParse(command);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? 'Некорректные параметры правки истории.'
      );
    }
    await this.repository.correctHistoryEntry(token, parsed.data);
  }

  async deleteHistoryEntry(
    token: string,
    portfolioId: string,
    transactionId: string
  ): Promise<void> {
    const parsedPortfolio = hexIdSchema.safeParse(portfolioId);
    const parsedTx = hexIdSchema.safeParse(transactionId);
    if (!parsedPortfolio.success || !parsedTx.success) {
      throw new ValidationError('Некорректный идентификатор портфеля или операции.');
    }
    await this.repository.deleteHistoryEntry(token, parsedPortfolio.data, parsedTx.data);
  }
}
