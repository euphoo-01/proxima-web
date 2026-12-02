import type { ICatalogRepository } from '@/domain/catalog/catalog-repository';
import type { CatalogSnapshot } from '@/domain/catalog/types';

export class CatalogService {
  constructor(private readonly repository: ICatalogRepository) {}

  async getSnapshot(): Promise<CatalogSnapshot> {
    return this.repository.readSnapshot();
  }
}
