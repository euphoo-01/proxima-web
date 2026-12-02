import { ValidationError } from '@/domain/errors';
import type { IGoalRepository } from '@/domain/goals/goal-repository';
import type {
  FinancialGoal,
  GoalScenarioResult,
  ProjectGoalQuery,
  SaveGoalCommand,
} from '@/domain/goals/types';
import {
  goalIdOnlySchema,
  goalPortfolioIdSchema,
  projectGoalSchema,
  saveGoalSchema,
} from './goal-schemas';

export class GoalService {
  constructor(private readonly goals: IGoalRepository) {}

  async listGoals(token: string, portfolioId: string): Promise<FinancialGoal[]> {
    const parsedId = goalPortfolioIdSchema.safeParse(portfolioId);
    if (!parsedId.success) {
      throw new ValidationError(parsedId.error.issues[0]?.message ?? 'Некорректный ID портфеля.');
    }
    return this.goals.listGoals(token, parsedId.data);
  }

  async saveGoal(token: string, command: SaveGoalCommand): Promise<string> {
    const parsed = saveGoalSchema.safeParse(command);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? 'Некорректные параметры финансовой цели.'
      );
    }
    return this.goals.saveGoal(token, {
      portfolioId: parsed.data.portfolioId,
      goalId: parsed.data.goalId ?? null,
      title: parsed.data.title,
      targetAmount: parsed.data.targetAmount,
      currency: parsed.data.currency,
      monthlyContribution: parsed.data.monthlyContribution,
      expectedAnnualReturnPercent: parsed.data.expectedAnnualReturnPercent,
      targetDate: parsed.data.targetDate,
    });
  }

  async archiveGoal(token: string, goalId: string): Promise<void> {
    const parsed = goalIdOnlySchema.safeParse(goalId);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Некорректный ID цели.');
    }
    await this.goals.archiveGoal(token, parsed.data);
  }

  async projectGoalScenario(token: string, query: ProjectGoalQuery): Promise<GoalScenarioResult> {
    const parsed = projectGoalSchema.safeParse(query);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? 'Некорректные параметры сценарного прогноза.'
      );
    }

    // сводку и помесячную траекторию берём параллельно прямо из oracle, в ts формулы не дублируем
    const [summary, trajectory] = await Promise.all([
      this.goals.projectGoal(token, parsed.data),
      this.goals.projectGoalTrajectory(token, parsed.data),
    ]);

    return { summary, trajectory };
  }
}
