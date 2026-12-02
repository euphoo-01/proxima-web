import { describe, expect, it } from 'vitest';
import { DuplicatesService } from '@/application/duplicates/duplicates-service';
import type { IDuplicatesRepository } from '@/domain/duplicates/duplicates-repository';
import type {
  DuplicateGroup,
  DuplicateGroupDecision,
  DuplicateResolutionSummary,
} from '@/domain/duplicates/types';
import { ValidationError } from '@/domain/errors';

const PORTFOLIO_ID = 'A'.repeat(32);
const TX_1 = '1'.repeat(32);
const TX_2 = '2'.repeat(32);
const TX_3 = '3'.repeat(32);

class FakeDuplicatesRepository implements IDuplicatesRepository {
  async listGroups(): Promise<DuplicateGroup[]> {
    return [];
  }

  async previewResolution(
    _token: string,
    _portfolioId: string,
    decisions: DuplicateGroupDecision[]
  ): Promise<DuplicateResolutionSummary> {
    return {
      canApply: true,
      applied: false,
      removedCount: decisions.filter((d) => d.action === 'keep_one').length,
      confirmedDistinctCount: decisions.filter((d) => d.action === 'keep_all_distinct').length,
      removedTransactionIds: [],
      errorCode: null,
      errorMessage: null,
    };
  }

  async applyResolution(
    _token: string,
    _portfolioId: string,
    decisions: DuplicateGroupDecision[]
  ): Promise<DuplicateResolutionSummary> {
    return {
      canApply: true,
      applied: true,
      removedCount: decisions.filter((d) => d.action === 'keep_one').length,
      confirmedDistinctCount: decisions.filter((d) => d.action === 'keep_all_distinct').length,
      removedTransactionIds: [],
      errorCode: null,
      errorMessage: null,
    };
  }
}

describe('DuplicatesService', () => {
  it('требует корректные решения и принадлежность keepTransactionId к группе', async () => {
    const service = new DuplicatesService(new FakeDuplicatesRepository());

    await expect(service.previewResolution('tok', PORTFOLIO_ID, [])).rejects.toBeInstanceOf(
      ValidationError
    );

    await expect(
      service.previewResolution('tok', PORTFOLIO_ID, [
        {
          action: 'keep_one',
          memberIds: [TX_1, TX_2],
          keepTransactionId: TX_3,
        },
      ])
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      service.applyResolution('tok', PORTFOLIO_ID, [
        {
          action: 'keep_one',
          memberIds: [TX_1, TX_2],
        },
      ])
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('пропускает валидные решения на previewResolution и applyResolution', async () => {
    const service = new DuplicatesService(new FakeDuplicatesRepository());

    const preview = await service.previewResolution('tok', PORTFOLIO_ID, [
      { action: 'keep_one', memberIds: [TX_1, TX_2], keepTransactionId: TX_1 },
    ]);
    expect(preview.canApply).toBe(true);
    expect(preview.removedCount).toBe(1);

    const applied = await service.applyResolution('tok', PORTFOLIO_ID, [
      { action: 'keep_all_distinct', memberIds: [TX_1, TX_2] },
    ]);
    expect(applied.applied).toBe(true);
    expect(applied.confirmedDistinctCount).toBe(1);
  });
});
