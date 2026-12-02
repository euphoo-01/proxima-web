import type { IDuplicatesRepository } from '@/domain/duplicates/duplicates-repository';
import type {
  DuplicateGroup,
  DuplicateGroupDecision,
  DuplicateResolutionSummary,
} from '@/domain/duplicates/types';
import { ValidationError } from '@/domain/errors';
import { hexIdSchema } from '@/application/portfolios/portfolio-schemas';
import { resolveDuplicatesSchema } from './duplicates-schemas';

export class DuplicatesService {
  constructor(private readonly repository: IDuplicatesRepository) {}

  async listGroups(token: string, portfolioId: string): Promise<DuplicateGroup[]> {
    const parsedId = hexIdSchema.safeParse(portfolioId);
    if (!parsedId.success) {
      throw new ValidationError('Некорректный идентификатор портфеля.');
    }
    return this.repository.listGroups(token, parsedId.data);
  }

  async previewResolution(
    token: string,
    portfolioId: string,
    decisions: DuplicateGroupDecision[]
  ): Promise<DuplicateResolutionSummary> {
    const parsed = resolveDuplicatesSchema.safeParse({ portfolioId, decisions });
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? 'Некорректные решения по группам дубликатов.'
      );
    }

    return this.repository.previewResolution(
      token,
      parsed.data.portfolioId,
      parsed.data.decisions
    );
  }

  async applyResolution(
    token: string,
    portfolioId: string,
    decisions: DuplicateGroupDecision[]
  ): Promise<DuplicateResolutionSummary> {
    const parsed = resolveDuplicatesSchema.safeParse({ portfolioId, decisions });
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? 'Некорректные решения по группам дубликатов.'
      );
    }

    return this.repository.applyResolution(
      token,
      parsed.data.portfolioId,
      parsed.data.decisions
    );
  }
}
