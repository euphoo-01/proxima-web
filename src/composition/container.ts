import type { IAdminRepository } from '@/domain/admin/admin-repository';
import type { IAnalyticsRepository } from '@/domain/analytics/analytics-repository';
import type { IAuthRepository } from '@/domain/auth/auth-repository';
import type { ICashRepository } from '@/domain/cash/cash-repository';
import type { ICatalogRepository } from '@/domain/catalog/catalog-repository';
import type { ICsvRepository } from '@/domain/csv/csv-repository';
import type { IDuplicatesRepository } from '@/domain/duplicates/duplicates-repository';
import type { IGoalRepository } from '@/domain/goals/goal-repository';
import type { IExchangeRateProvider, IMarketDataProvider } from '@/domain/market/market-providers';
import type { IMarketRepository } from '@/domain/market/market-repository';
import type { IMlRepository } from '@/domain/ml/ml-repository';
import type { IPortfolioRepository } from '@/domain/portfolios/portfolio-repository';
import type { ISettingsRepository } from '@/domain/settings/settings-repository';
import type { ITaxRepository } from '@/domain/tax/tax-repository';
import type { ITradeRepository } from '@/domain/trades/trade-repository';
import type { IWorkspaceRepository } from '@/domain/workspace/workspace-repository';
import { AdminService } from '@/application/admin/admin-service';
import { AnalyticsService } from '@/application/analytics/analytics-service';
import { AuthService } from '@/application/auth/auth-service';
import { CashService } from '@/application/cash/cash-service';
import { CatalogService } from '@/application/catalog/catalog-service';
import { CsvService } from '@/application/csv/csv-service';
import { DuplicatesService } from '@/application/duplicates/duplicates-service';
import { GoalService } from '@/application/goals/goal-service';
import { MarketService } from '@/application/market/market-service';
import { MlService } from '@/application/ml/ml-service';
import { PortfolioService } from '@/application/portfolios/portfolio-service';
import { SettingsService } from '@/application/settings/settings-service';
import { TaxService } from '@/application/tax/tax-service';
import { TradeService } from '@/application/trades/trade-service';
import { WorkspaceService } from '@/application/workspace/workspace-service';
import { AlpacaMarketProvider } from '@/infrastructure/market/alpaca-provider';
import { BinanceMarketProvider } from '@/infrastructure/market/binance-provider';
import { NbrbExchangeRateProvider } from '@/infrastructure/market/nbrb-provider';
import { OracleAdminRepository } from '@/infrastructure/oracle/oracle-admin-repository';
import { OracleAnalyticsRepository } from '@/infrastructure/oracle/oracle-analytics-repository';
import { OracleAuthRepository } from '@/infrastructure/oracle/oracle-auth-repository';
import { OracleCashRepository } from '@/infrastructure/oracle/oracle-cash-repository';
import { OracleCatalogRepository } from '@/infrastructure/oracle/oracle-catalog-repository';
import { OracleCsvRepository } from '@/infrastructure/oracle/oracle-csv-repository';
import { OracleDuplicatesRepository } from '@/infrastructure/oracle/oracle-duplicates-repository';
import { OracleGoalRepository } from '@/infrastructure/oracle/oracle-goal-repository';
import { OracleMarketRepository } from '@/infrastructure/oracle/oracle-market-repository';
import { OracleMlRepository } from '@/infrastructure/oracle/oracle-ml-repository';
import { OraclePortfolioRepository } from '@/infrastructure/oracle/oracle-portfolio-repository';
import { OracleSettingsRepository } from '@/infrastructure/oracle/oracle-settings-repository';
import { OracleTaxRepository } from '@/infrastructure/oracle/oracle-tax-repository';
import { OracleTradeRepository } from '@/infrastructure/oracle/oracle-trade-repository';
import { OracleWorkspaceRepository } from '@/infrastructure/oracle/oracle-workspace-repository';

export interface AppContainer {
  authService: AuthService;
  catalogService: CatalogService;
  portfolioService: PortfolioService;
  cashService: CashService;
  tradeService: TradeService;
  csvService: CsvService;
  duplicatesService: DuplicatesService;
  marketService: MarketService;
  analyticsService: AnalyticsService;
  settingsService: SettingsService;
  taxService: TaxService;
  goalService: GoalService;
  mlService: MlService;
  adminService: AdminService;
  workspaceService: WorkspaceService;
}

interface ContainerOverrides {
  authRepository?: IAuthRepository;
  catalogRepository?: ICatalogRepository;
  portfolioRepository?: IPortfolioRepository;
  cashRepository?: ICashRepository;
  tradeRepository?: ITradeRepository;
  csvRepository?: ICsvRepository;
  duplicatesRepository?: IDuplicatesRepository;
  marketRepository?: IMarketRepository;
  marketProviders?: readonly IMarketDataProvider[];
  exchangeRateProvider?: IExchangeRateProvider;
  analyticsRepository?: IAnalyticsRepository;
  settingsRepository?: ISettingsRepository;
  taxRepository?: ITaxRepository;
  goalRepository?: IGoalRepository;
  mlRepository?: IMlRepository;
  adminRepository?: IAdminRepository;
  workspaceRepository?: IWorkspaceRepository;
}

// единая точка сборки зависимостей: в тестах подменяем репозитории без правки сервисов
export function createContainer(overrides: ContainerOverrides = {}): AppContainer {
  const authRepository = overrides.authRepository ?? new OracleAuthRepository();
  const catalogRepository = overrides.catalogRepository ?? new OracleCatalogRepository();
  const portfolioRepository = overrides.portfolioRepository ?? new OraclePortfolioRepository();
  const cashRepository = overrides.cashRepository ?? new OracleCashRepository();
  const tradeRepository = overrides.tradeRepository ?? new OracleTradeRepository();
  const csvRepository = overrides.csvRepository ?? new OracleCsvRepository();
  const duplicatesRepository =
    overrides.duplicatesRepository ?? new OracleDuplicatesRepository();
  const marketRepository = overrides.marketRepository ?? new OracleMarketRepository();
  const marketProviders = overrides.marketProviders ?? [
    new AlpacaMarketProvider(),
    new BinanceMarketProvider(),
  ];
  const exchangeRateProvider =
    overrides.exchangeRateProvider ?? new NbrbExchangeRateProvider();
  const analyticsRepository = overrides.analyticsRepository ?? new OracleAnalyticsRepository();
  const settingsRepository = overrides.settingsRepository ?? new OracleSettingsRepository();
  const taxRepository = overrides.taxRepository ?? new OracleTaxRepository();
  const goalRepository = overrides.goalRepository ?? new OracleGoalRepository();
  const mlRepository = overrides.mlRepository ?? new OracleMlRepository();
  const adminRepository = overrides.adminRepository ?? new OracleAdminRepository();
  const workspaceRepository = overrides.workspaceRepository ?? new OracleWorkspaceRepository();

  return {
    authService: new AuthService(authRepository),
    catalogService: new CatalogService(catalogRepository),
    portfolioService: new PortfolioService(portfolioRepository),
    cashService: new CashService(cashRepository),
    tradeService: new TradeService(tradeRepository),
    csvService: new CsvService(csvRepository),
    duplicatesService: new DuplicatesService(duplicatesRepository),
    marketService: new MarketService(marketRepository, marketProviders, exchangeRateProvider),
    analyticsService: new AnalyticsService(analyticsRepository),
    settingsService: new SettingsService(settingsRepository),
    taxService: new TaxService(taxRepository),
    goalService: new GoalService(goalRepository),
    mlService: new MlService(mlRepository),
    adminService: new AdminService(adminRepository),
    workspaceService: new WorkspaceService(workspaceRepository),
  };
}

export const container = createContainer();
