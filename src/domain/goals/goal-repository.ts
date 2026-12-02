import type {
  FinancialGoal,
  GoalProjectionSummary,
  GoalTrajectoryPoint,
  ProjectGoalQuery,
  SaveGoalCommand,
} from './types';

export interface IGoalRepository {
  listGoals(token: string, portfolioId: string): Promise<FinancialGoal[]>;
  saveGoal(token: string, command: SaveGoalCommand): Promise<string>;
  archiveGoal(token: string, goalId: string): Promise<void>;
  projectGoal(token: string, query: ProjectGoalQuery): Promise<GoalProjectionSummary>;
  projectGoalTrajectory(token: string, query: ProjectGoalQuery): Promise<GoalTrajectoryPoint[]>;
}
