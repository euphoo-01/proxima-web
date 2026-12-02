import { requirePortfolioPageSession } from '@/app/(workspace)/auth-guard';
import { computeMonthsUntilTargetDate } from '@/application/goals/goal-horizon';
import { getActivePortfolioContext } from '@/application/workspace/active-portfolio';
import { GoalsWorkspace } from '@/components/goals/goals-workspace';
import { EmptyPortfolioNotice } from '@/components/workspace/empty-portfolio-notice';
import { container } from '@/composition/container';
import type { GoalScenarioResult } from '@/domain/goals/types';

export const dynamic = 'force-dynamic';

export interface PortfolioValuationHint {
  complete: boolean;
  currency: string;
  endValue: number | null;
}

export default async function GoalsPage() {
  const session = await requirePortfolioPageSession();
  const portfolioContext = await getActivePortfolioContext(session.token);

  if (!portfolioContext.activePortfolio) {
    return <EmptyPortfolioNotice section="Финансовые цели и сценарный прогноз" />;
  }

  const active = portfolioContext.activePortfolio;

  const [goals, catalog, analytics] = await Promise.all([
    container.goalService.listGoals(session.token, active.portfolioId),
    container.catalogService.getSnapshot(),
    container.analyticsService
      .getPortfolioPeriodAnalytics(session.token, active.portfolioId)
      .catch(() => null),
  ]);

  const completeValuation =
    analytics !== null && analytics.endValue !== null && analytics.missingCount === 0;

  const valuationHint: PortfolioValuationHint = {
    complete: completeValuation,
    currency: active.baseCurrency,
    endValue:
      completeValuation && analytics.endValue !== null
        ? Math.round(analytics.endValue * 100) / 100
        : null,
  };

  let initialGoalId: string | null = null;
  let initialCapital = 0;
  let initialMonths = 36;
  let initialScenario: GoalScenarioResult | null = null;

  const firstGoal = goals[0];
  if (firstGoal) {
    initialGoalId = firstGoal.goalId;
    initialCapital =
      valuationHint.complete &&
      valuationHint.endValue !== null &&
      valuationHint.currency === firstGoal.currency
        ? valuationHint.endValue
        : 0;
    initialMonths = computeMonthsUntilTargetDate(firstGoal.targetDate) ?? 36;
    try {
      initialScenario = await container.goalService.projectGoalScenario(session.token, {
        goalId: firstGoal.goalId,
        initialCapital,
        months: initialMonths,
      });
    } catch {
      initialScenario = null;
    }
  }

  return (
    <div className="space-y-8">
      <div className="border-b border-[var(--border)] pb-5">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          Финансовые цели · {active.name}
        </h1>
        <p className="mt-1.5 text-sm text-[var(--ink-muted)]">
          Формульный сценарный расчёт траектории накоплений и достижения целей в Oracle{' '}
          <code className="font-mono-tabular text-[var(--ink)]">pkg_workspace</code> на основе явных
          пользовательских допущений.
        </p>
      </div>

      <GoalsWorkspace
        portfolioId={active.portfolioId}
        portfolioName={active.name}
        baseCurrency={active.baseCurrency}
        currencies={catalog.currencies.map((c) => c.code)}
        initialGoals={goals}
        valuationHint={valuationHint}
        initialSelectedGoalId={initialGoalId}
        initialCapital={initialCapital}
        initialMonths={initialMonths}
        initialScenario={initialScenario}
      />
    </div>
  );
}
