import type {
  CreatePortfolioCommand,
  Portfolio,
  PortfolioAsset,
  UpdatePortfolioCommand,
} from './types';

// сначала интерфейс: любой источник портфелей (oracle или mock в тестах) обязан соблюдать этот контракт
export interface IPortfolioRepository {
  listPortfolios(token: string): Promise<Portfolio[]>;
  createPortfolio(token: string, command: CreatePortfolioCommand): Promise<{ portfolioId: string }>;
  updatePortfolio(token: string, command: UpdatePortfolioCommand): Promise<void>;
  archivePortfolio(token: string, portfolioId: string): Promise<void>;
  listAssets(token: string, portfolioId: string): Promise<PortfolioAsset[]>;
}
