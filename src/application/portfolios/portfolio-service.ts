import { ValidationError } from '@/domain/errors';
import type { IPortfolioRepository } from '@/domain/portfolios/portfolio-repository';
import type {
  CreatePortfolioCommand,
  Portfolio,
  PortfolioAsset,
  UpdatePortfolioCommand,
} from '@/domain/portfolios/types';
import { createPortfolioSchema, hexIdSchema, updatePortfolioSchema } from './portfolio-schemas';

// тонкий сервис портфелей: только валидация контрактов и делегирование в интерфейс репозитория
export class PortfolioService {
  constructor(private readonly repository: IPortfolioRepository) {}

  async listPortfolios(token: string): Promise<Portfolio[]> {
    return this.repository.listPortfolios(token);
  }

  async createPortfolio(
    token: string,
    command: CreatePortfolioCommand
  ): Promise<{ portfolioId: string }> {
    const parsed = createPortfolioSchema.safeParse({
      name: command.name,
      baseCurrency: command.baseCurrency,
      description: command.description ?? undefined,
      clientLabel: command.clientLabel ?? undefined,
    });
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? 'Некорректные параметры портфеля.'
      );
    }

    return this.repository.createPortfolio(token, parsed.data);
  }

  async updatePortfolio(token: string, command: UpdatePortfolioCommand): Promise<void> {
    const parsed = updatePortfolioSchema.safeParse({
      portfolioId: command.portfolioId,
      name: command.name,
      description: command.description ?? undefined,
      clientLabel: command.clientLabel ?? undefined,
    });
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? 'Некорректные параметры обновления портфеля.'
      );
    }

    await this.repository.updatePortfolio(token, parsed.data);
  }

  async archivePortfolio(token: string, portfolioId: string): Promise<void> {
    const parsedId = hexIdSchema.safeParse(portfolioId);
    if (!parsedId.success) {
      throw new ValidationError('Некорректный идентификатор портфеля.');
    }

    await this.repository.archivePortfolio(token, parsedId.data);
  }

  async listAssets(token: string, portfolioId: string): Promise<PortfolioAsset[]> {
    const parsedId = hexIdSchema.safeParse(portfolioId);
    if (!parsedId.success) {
      throw new ValidationError('Некорректный идентификатор портфеля.');
    }

    return this.repository.listAssets(token, parsedId.data);
  }
}
