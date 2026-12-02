'use server';

import { revalidatePath } from 'next/cache';
import { requireActionSession } from '@/app/(workspace)/auth-guard';
import { container } from '@/composition/container';
import { DomainError } from '@/domain/errors';
import type {
  FinancialGoal,
  GoalScenarioResult,
  ProjectGoalQuery,
  SaveGoalCommand,
} from '@/domain/goals/types';

export async function saveGoalAction(command: SaveGoalCommand): Promise<{
  goalId?: string;
  goals?: FinancialGoal[];
  error?: string;
}> {
  try {
    const session = await requireActionSession();
    const goalId = await container.goalService.saveGoal(session.token, command);
    const goals = await container.goalService.listGoals(session.token, command.portfolioId);
    revalidatePath('/goals');
    return { goalId, goals };
  } catch (error) {
    if (error instanceof DomainError) {
      return { error: error.message };
    }
    return { error: 'Не удалось сохранить финансовую цель.' };
  }
}

export async function archiveGoalAction(
  portfolioId: string,
  goalId: string
): Promise<{
  goals?: FinancialGoal[];
  error?: string;
}> {
  try {
    const session = await requireActionSession();
    await container.goalService.archiveGoal(session.token, goalId);
    const goals = await container.goalService.listGoals(session.token, portfolioId);
    revalidatePath('/goals');
    return { goals };
  } catch (error) {
    if (error instanceof DomainError) {
      return { error: error.message };
    }
    return { error: 'Не удалось архивировать финансовую цель.' };
  }
}

export async function projectGoalAction(query: ProjectGoalQuery): Promise<{
  scenario?: GoalScenarioResult;
  error?: string;
}> {
  try {
    const session = await requireActionSession();
    const scenario = await container.goalService.projectGoalScenario(session.token, query);
    return { scenario };
  } catch (error) {
    if (error instanceof DomainError) {
      return { error: error.message };
    }
    return { error: 'Не удалось рассчитать сценарный прогноз.' };
  }
}
