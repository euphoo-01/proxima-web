import type { IAuthRepository } from '@/domain/auth/auth-repository';
import type { ICatalogRepository } from '@/domain/catalog/catalog-repository';
import { AuthService } from '@/application/auth/auth-service';
import { CatalogService } from '@/application/catalog/catalog-service';
import { OracleAuthRepository } from '@/infrastructure/oracle/oracle-auth-repository';
import { OracleCatalogRepository } from '@/infrastructure/oracle/oracle-catalog-repository';

export interface AppContainer {
  authService: AuthService;
  catalogService: CatalogService;
}

interface ContainerOverrides {
  authRepository?: IAuthRepository;
  catalogRepository?: ICatalogRepository;
}

// единая точка сборки зависимостей: в тестах подменяем репозитории без правки сервисов
export function createContainer(overrides: ContainerOverrides = {}): AppContainer {
  const authRepository = overrides.authRepository ?? new OracleAuthRepository();
  const catalogRepository = overrides.catalogRepository ?? new OracleCatalogRepository();

  return {
    authService: new AuthService(authRepository),
    catalogService: new CatalogService(catalogRepository),
  };
}

export const container = createContainer();
