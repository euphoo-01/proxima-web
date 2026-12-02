import { describe, expect, it } from 'vitest';
import { PortfolioService } from '@/application/portfolios/portfolio-service';
import { ValidationError } from '@/domain/errors';
import type { IPortfolioRepository } from '@/domain/portfolios/portfolio-repository';
import type {
  CreatePortfolioCommand,
  Portfolio,
  PortfolioAsset,
  UpdatePortfolioCommand,
} from '@/domain/portfolios/types';

class FakePortfolioRepository implements IPortfolioRepository {
  readonly created: CreatePortfolioCommand[] = [];
  readonly updated: UpdatePortfolioCommand[] = [];
  readonly archived: string[] = [];

  async listPortfolios(): Promise<Portfolio[]> {
    return [];
  }

  async createPortfolio(_token: string, command: CreatePortfolioCommand) {
    this.created.push(command);
    return { portfolioId: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' };
  }

  async updatePortfolio(_token: string, command: UpdatePortfolioCommand): Promise<void> {
    this.updated.push(command);
  }

  async archivePortfolio(_token: string, portfolioId: string): Promise<void> {
    this.archived.push(portfolioId);
  }

  async listAssets(): Promise<PortfolioAsset[]> {
    return [];
  }
}

describe('PortfolioService (через интерфейс IPortfolioRepository)', () => {
  it('нормализует базовую валюту и пустую клиентскую метку при создании', async () => {
    const repo = new FakePortfolioRepository();
    const service = new PortfolioService(repo);

    await service.createPortfolio('tok', {
      name: '  Основной портфель  ',
      baseCurrency: ' usd ',
      description: '   ',
      clientLabel: '',
    });

    expect(repo.created).toHaveLength(1);
    expect(repo.created[0]).toEqual({
      name: 'Основной портфель',
      baseCurrency: 'USD',
      description: null,
      clientLabel: null,
    });
  });

  it('отклоняет пустое имя или неверный код валюты до обращения к БД', async () => {
    const repo = new FakePortfolioRepository();
    const service = new PortfolioService(repo);

    await expect(
      service.createPortfolio('tok', {
        name: '   ',
        baseCurrency: 'USD',
        description: null,
        clientLabel: null,
      })
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      service.createPortfolio('tok', {
        name: 'Тест',
        baseCurrency: 'USDD',
        description: null,
        clientLabel: null,
      })
    ).rejects.toBeInstanceOf(ValidationError);

    expect(repo.created).toHaveLength(0);
  });

  it('проверяет hex-идентификатор портфеля при архивации', async () => {
    const repo = new FakePortfolioRepository();
    const service = new PortfolioService(repo);

    await expect(service.archivePortfolio('tok', 'invalid-id')).rejects.toBeInstanceOf(
      ValidationError
    );

    await service.archivePortfolio('tok', 'aabbccddeeff00112233445566778899');
    expect(repo.archived[0]).toBe('AABBCCDDEEFF00112233445566778899');
  });
});
