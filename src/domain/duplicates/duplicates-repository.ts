import type {
  DuplicateGroup,
  DuplicateGroupDecision,
  DuplicateResolutionSummary,
} from './types';

// контракт поиска похожих операций и пакетного разбора дубликатов под savepoint
export interface IDuplicatesRepository {
  listGroups(token: string, portfolioId: string): Promise<DuplicateGroup[]>;
  previewResolution(
    token: string,
    portfolioId: string,
    decisions: DuplicateGroupDecision[]
  ): Promise<DuplicateResolutionSummary>;
  applyResolution(
    token: string,
    portfolioId: string,
    decisions: DuplicateGroupDecision[]
  ): Promise<DuplicateResolutionSummary>;
}
