export interface FinancialGoal {
  goalId: string;
  portfolioId: string;
  title: string;
  targetAmount: number;
  currency: string;
  monthlyContribution: number;
  expectedAnnualReturnPercent: number;
  targetDate: string | null;
  createdAt: string;
}

export interface SaveGoalCommand {
  portfolioId: string;
  goalId?: string | null;
  title: string;
  targetAmount: number;
  currency: string;
  monthlyContribution: number;
  expectedAnnualReturnPercent: number;
  targetDate: string | null;
}

export interface ProjectGoalQuery {
  goalId: string;
  initialCapital: number;
  months: number;
}

export interface GoalProjectionSummary {
  months: number;
  initialCapital: number;
  monthlyContribution: number;
  expectedAnnualReturnPercent: number;
  effectiveMonthlyRate: number;
  projectedAmount: number;
  targetAmount: number;
  currency: string;
  targetReached: boolean;
}

export interface GoalTrajectoryPoint {
  monthIndex: number;
  contributedCapital: number;
  projectedAmount: number;
  targetAmount: number;
  targetReached: boolean;
}

export interface GoalScenarioResult {
  summary: GoalProjectionSummary;
  trajectory: GoalTrajectoryPoint[];
}
