import type { IAuthRepository } from '@/domain/auth/auth-repository';
import type { ICashRepository } from '@/domain/cash/cash-repository';
import type { ICatalogRepository } from '@/domain/catalog/catalog-repository';
import type { IPortfolioRepository } from '@/domain/portfolios/portfolio-repository';
import type { ITradeRepository } from '@/domain/trades/trade-repository';
import { AuthService } from '@/application/auth/auth-service';
import { CashService } from '@/application/cash/cash-service';
import { CatalogService } from '@/application/catalog/catalog-service';
import { PortfolioService } from '@/application/portfolios/portfolio-service';
import { TradeService } from '@/application/trades/trade-service';
import { OracleAuthRepository } from '@/infrastructure/oracle/oracle-auth-repository';
import { OracleCashRepository } from '@/infrastructure/oracle/oracle-cash-repository';
import { OracleCatalogRepository } from '@/infrastructure/oracle/oracle-catalog-repository';
import { OraclePortfolioRepository } from '@/infrastructure/oracle/oracle-portfolio-repository';
import { OracleTradeRepository } from '@/infrastructure/oracle/oracle-trade-repository';

export interface AppContainer {
  authService: AuthService;
  catalogService: CatalogService;
  portfolioService: PortfolioService;
  cashService: CashService;
  tradeService: TradeService;
}

interface ContainerOverrides {
  authRepository?: IAuthRepository;
  catalogRepository?: ICatalogRepository;
  portfolioRepository?: IPortfolioRepository;
  cashRepository?: ICashRepository;
  tradeRepository?: ITradeRepository;
}

// единая точка сборки зависимостей: в тестах подменяем репозитории без правки сервисов
export function createContainer(overrides: ContainerOverrides = {}): AppContainer {
  const authRepository = overrides.authRepository ?? new OracleAuthRepository();
  const catalogRepository = overrides.catalogRepository ?? new OracleCatalogRepository();
  const portfolioRepository = overrides.portfolioRepository ?? new OraclePortfolioRepository();
  const cashRepository = overrides.cashRepository ?? new OracleCashRepository();
  const tradeRepository = overrides.tradeRepository ?? new OracleTradeRepository();

  return {
    authService: new AuthService(authRepository),
    catalogService: new CatalogService(catalogRepository),
    portfolioService: new PortfolioService(portfolioRepository),
    cashService: new CashService(cashRepository),
    tradeService: new TradeService(tradeRepository),
  };
}

export const container = createContainer();
