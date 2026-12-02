import type { ICashRepository } from '@/domain/cash/cash-repository';
import type {
  CashActivity,
  ExchangeOperation,
  PortfolioValuationSnapshot,
  PostCashCommand,
  PostExchangeCommand,
} from '@/domain/cash/types';
import { ValidationError } from '@/domain/errors';
import { hexIdSchema } from '@/application/portfolios/portfolio-schemas';
import { postCashSchema, postExchangeSchema, valuationSnapshotSchema } from './cash-schemas';

export class CashService {
  constructor(private readonly repository: ICashRepository) {}

  async getCashActivity(token: string, portfolioId: string): Promise<CashActivity> {
    const parsedId = hexIdSchema.safeParse(portfolioId);
    if (!parsedId.success) {
      throw new ValidationError('Некорректный идентификатор портфеля.');
    }
    return this.repository.getCashActivity(token, parsedId.data);
  }

  async getExchangeHistory(token: string, portfolioId: string): Promise<ExchangeOperation[]> {
    const parsedId = hexIdSchema.safeParse(portfolioId);
    if (!parsedId.success) {
      throw new ValidationError('Некорректный идентификатор портфеля.');
    }
    return this.repository.getExchangeHistory(token, parsedId.data);
  }

  async postCashEntry(token: string, command: PostCashCommand): Promise<{ transactionId: string }> {
    const parsed = postCashSchema.safeParse(command);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? 'Некорректные параметры денежной операции.'
      );
    }
    return this.repository.postCashEntry(token, parsed.data);
  }

  async postExchange(token: string, command: PostExchangeCommand): Promise<void> {
    const parsed = postExchangeSchema.safeParse(command);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? 'Некорректные параметры обмена валют.'
      );
    }
    await this.repository.postExchange(token, parsed.data);
  }

  async getValuationSnapshot(
    token: string,
    portfolioId: string,
    asOfIso: string
  ): Promise<PortfolioValuationSnapshot> {
    const parsed = valuationSnapshotSchema.safeParse({ portfolioId, asOfIso });
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? 'Некорректная дата исторической оценки.'
      );
    }
    return this.repository.getValuationSnapshot(
      token,
      parsed.data.portfolioId,
      parsed.data.asOfIso
    );
  }
}
