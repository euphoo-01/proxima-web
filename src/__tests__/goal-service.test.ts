import { describe, expect, it } from 'vitest';
import { GoalService } from '@/application/goals/goal-service';
import { ValidationError } from '@/domain/errors';
import type { IGoalRepository } from '@/domain/goals/goal-repository';
import type {
  FinancialGoal,
  GoalProjectionSummary,
  GoalTrajectoryPoint,
  ProjectGoalQuery,
  SaveGoalCommand,
} from '@/domain/goals/types';

class FakeGoalRepository implements IGoalRepository {
  lastSavedCommand: SaveGoalCommand | null = null;
  lastProjectedQuery: ProjectGoalQuery | null = null;

  async listGoals(): Promise<FinancialGoal[]> {
    return [];
  }

  async saveGoal(_token: string, command: SaveGoalCommand): Promise<string> {
    this.lastSavedCommand = command;
    return command.goalId ?? 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
  }

  async archiveGoal(): Promise<void> {}

  async projectGoal(_token: string, query: ProjectGoalQuery): Promise<GoalProjectionSummary> {
    this.lastProjectedQuery = query;
    return {
      months: query.months,
      initialCapital: query.initialCapital,
      monthlyContribution: 100,
      expectedAnnualReturnPercent: 12,
      effectiveMonthlyRate: 0.00948879,
      projectedAmount: 3944.1,
      targetAmount: 3500,
      currency: 'USD',
      targetReached: true,
    };
  }

  async projectGoalTrajectory(
    _token: string,
    query: ProjectGoalQuery
  ): Promise<GoalTrajectoryPoint[]> {
    return [
      {
        monthIndex: 0,
        contributedCapital: query.initialCapital,
        projectedAmount: query.initialCapital,
        targetAmount: 3500,
        targetReached: false,
      },
      {
        monthIndex: query.months,
        contributedCapital: query.initialCapital + 100 * query.months,
        projectedAmount: 3944.1,
        targetAmount: 3500,
        targetReached: true,
      },
    ];
  }
}

const VALID_PORTFOLIO_ID = '0123456789ABCDEF0123456789ABCDEF';
const VALID_GOAL_ID = 'FEDCBA9876543210FEDCBA9876543210';

describe('GoalService', () => {
  it('нормализует валюту в верхний регистр и передаёт корректную цель в репозиторий', async () => {
    const repo = new FakeGoalRepository();
    const service = new GoalService(repo);

    const id = await service.saveGoal('token', {
      portfolioId: VALID_PORTFOLIO_ID.toLowerCase(),
      title: '  Резервный фонд  ',
      targetAmount: 10000,
      currency: 'usd',
      monthlyContribution: 250,
      expectedAnnualReturnPercent: 7.5,
      targetDate: '2030-05-15',
    });

    expect(id).toBe('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA');
    expect(repo.lastSavedCommand?.currency).toBe('USD');
    expect(repo.lastSavedCommand?.title).toBe('Резервный фонд');
    expect(repo.lastSavedCommand?.portfolioId).toBe(VALID_PORTFOLIO_ID);
  });

  it('отклоняет некорректные допущения, дату и невалидную сумму цели', async () => {
    const repo = new FakeGoalRepository();
    const service = new GoalService(repo);

    await expect(
      service.saveGoal('token', {
        portfolioId: VALID_PORTFOLIO_ID,
        title: '   ',
        targetAmount: 1000,
        currency: 'USD',
        monthlyContribution: 0,
        expectedAnnualReturnPercent: 5,
        targetDate: null,
      })
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      service.saveGoal('token', {
        portfolioId: VALID_PORTFOLIO_ID,
        title: 'Цель',
        targetAmount: 0,
        currency: 'USD',
        monthlyContribution: 0,
        expectedAnnualReturnPercent: 5,
        targetDate: null,
      })
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      service.saveGoal('token', {
        portfolioId: VALID_PORTFOLIO_ID,
        title: 'Цель',
        targetAmount: 1000,
        currency: 'USD',
        monthlyContribution: 10,
        expectedAnnualReturnPercent: -100,
        targetDate: null,
      })
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      service.saveGoal('token', {
        portfolioId: VALID_PORTFOLIO_ID,
        title: 'Цель',
        targetAmount: 1000,
        currency: 'USD',
        monthlyContribution: 10,
        expectedAnnualReturnPercent: 8,
        targetDate: '2026-02-31',
      })
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('проверяет параметры горизонта и объединяет summary + trajectory из Oracle', async () => {
    const repo = new FakeGoalRepository();
    const service = new GoalService(repo);

    await expect(
      service.projectGoalScenario('token', {
        goalId: VALID_GOAL_ID,
        initialCapital: -5,
        months: 12,
      })
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      service.projectGoalScenario('token', {
        goalId: VALID_GOAL_ID,
        initialCapital: 1000,
        months: 1201,
      })
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      service.projectGoalScenario('token', {
        goalId: VALID_GOAL_ID,
        initialCapital: 1000,
        months: 12.5,
      })
    ).rejects.toBeInstanceOf(ValidationError);

    const scenario = await service.projectGoalScenario('token', {
      goalId: VALID_GOAL_ID,
      initialCapital: 1000,
      months: 24,
    });

    expect(scenario.summary.targetReached).toBe(true);
    expect(scenario.trajectory).toHaveLength(2);
    expect(scenario.trajectory[1].projectedAmount).toBe(scenario.summary.projectedAmount);
  });
});
