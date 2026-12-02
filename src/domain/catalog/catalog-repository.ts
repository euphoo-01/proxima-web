import type { CatalogSnapshot } from './types';

// контракт чтения публичных справочников и телеметрии сервера бд
export interface ICatalogRepository {
  readSnapshot(): Promise<CatalogSnapshot>;
}
