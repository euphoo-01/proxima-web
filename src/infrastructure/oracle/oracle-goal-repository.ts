import oracledb from 'oracledb';
import type { IGoalRepository } from '@/domain/goals/goal-repository';
import type {
  FinancialGoal,
  GoalProjectionSummary,
  GoalTrajectoryPoint,
  ProjectGoalQuery,
  SaveGoalCommand,
} from '@/domain/goals/types';
import { hexToRaw, rawToHex, readCursorRows, withOracleConnection } from './oracle-pool';

interface GoalRow {
  GOAL_ID: string;
  PORTFOLIO_ID: string;
  TITLE: string;
  TARGET_AMOUNT: number;
  CURRENCY: string;
  MONTHLY_CONTRIBUTION: number;
  EXPECTED_ANNUAL_RETURN_PERCENT: number;
  TARGET_DATE: Date | string | null;
  CREATED_AT: Date | string;
}

interface GoalProjectionRow {
  MONTHS: number;
  INITIAL_CAPITAL: number;
  MONTHLY_CONTRIBUTION: number;
  EXPECTED_ANNUAL_RETURN_PERCENT: number;
  EFFECTIVE_MONTHLY_RATE: number;
  PROJECTED_AMOUNT: number;
  TARGET_AMOUNT: number;
  CURRENCY: string;
  TARGET_REACHED: number;
}

interface GoalTrajectoryRow {
  MONTH_INDEX: number;
  CONTRIBUTED_CAPITAL: number;
  PROJECTED_AMOUNT: number;
  TARGET_AMOUNT: number;
  TARGET_REACHED: number;
}

interface CursorOutBinds<T> {
  p_result: oracledb.ResultSet<T>;
}

interface SaveGoalOutBinds {
  p_id: Buffer | string | null;
}

function formatDateOnly(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  if (typeof value === 'string') return value.slice(0, 10);
  const yyyy = value.getFullYear();
  const mm = String(value.getMonth() + 1).padStart(2, '0');
  const dd = String(value.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function formatIsoTimestamp(value: Date | string): string {
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

export class OracleGoalRepository implements IGoalRepository {
  async listGoals(token: string, portfolioId: string): Promise<FinancialGoal[]> {
    return withOracleConnection(async (conn) => {
      const exec = await conn.execute<CursorOutBinds<GoalRow>>(
        `BEGIN
           proxima_owner.pkg_workspace.list_goals(
             p_token        => :p_token,
             p_portfolio_id => :p_portfolio_id,
             p_result       => :p_result
           );
         END;`,
        {
          p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_portfolio_id: {
            val: hexToRaw(portfolioId),
            dir: oracledb.BIND_IN,
            type: oracledb.BUFFER,
          },
          p_result: { dir: oracledb.BIND_OUT, type: oracledb.CURSOR },
        }
      );

      const rows = exec.outBinds?.p_result ? await readCursorRows(exec.outBinds.p_result) : [];
      return rows.map((row) => ({
        goalId: row.GOAL_ID,
        portfolioId: row.PORTFOLIO_ID,
        title: row.TITLE,
        targetAmount: Number(row.TARGET_AMOUNT),
        currency: row.CURRENCY,
        monthlyContribution: Number(row.MONTHLY_CONTRIBUTION),
        expectedAnnualReturnPercent: Number(row.EXPECTED_ANNUAL_RETURN_PERCENT),
        targetDate: formatDateOnly(row.TARGET_DATE),
        createdAt: formatIsoTimestamp(row.CREATED_AT),
      }));
    });
  }

  async saveGoal(token: string, command: SaveGoalCommand): Promise<string> {
    return withOracleConnection(
      async (conn) => {
        // целевую дату парсим через TO_DATE внутри блока, чтобы не ловить сдвиги часового пояса
        const exec = await conn.execute<SaveGoalOutBinds>(
          `BEGIN
             proxima_owner.pkg_workspace.save_goal(
               p_token                  => :p_token,
               p_portfolio_id           => :p_portfolio_id,
               p_id                     => :p_id,
               p_title                  => :p_title,
               p_target_amount          => :p_target_amount,
               p_currency               => :p_currency,
               p_monthly_contribution   => :p_monthly_contribution,
               p_expected_annual_return => :p_expected_annual_return,
               p_target_date            => CASE
                                             WHEN :p_target_date IS NOT NULL
                                             THEN TO_DATE(:p_target_date, 'YYYY-MM-DD')
                                           END
             );
           END;`,
          {
            p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_portfolio_id: {
              val: hexToRaw(command.portfolioId),
              dir: oracledb.BIND_IN,
              type: oracledb.BUFFER,
            },
            p_id: {
              val: command.goalId ? hexToRaw(command.goalId) : null,
              dir: oracledb.BIND_INOUT,
              type: oracledb.BUFFER,
              maxSize: 16,
            },
            p_title: { val: command.title, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_target_amount: {
              val: command.targetAmount,
              dir: oracledb.BIND_IN,
              type: oracledb.NUMBER,
            },
            p_currency: { val: command.currency, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_monthly_contribution: {
              val: command.monthlyContribution,
              dir: oracledb.BIND_IN,
              type: oracledb.NUMBER,
            },
            p_expected_annual_return: {
              val: command.expectedAnnualReturnPercent,
              dir: oracledb.BIND_IN,
              type: oracledb.NUMBER,
            },
            p_target_date: {
              val: command.targetDate,
              dir: oracledb.BIND_IN,
              type: oracledb.STRING,
            },
          }
        );

        return rawToHex(exec.outBinds?.p_id);
      },
      { transactional: true }
    );
  }

  async archiveGoal(token: string, goalId: string): Promise<void> {
    await withOracleConnection(
      async (conn) => {
        await conn.execute(
          `BEGIN
             proxima_owner.pkg_workspace.archive_goal(
               p_token => :p_token,
               p_id    => :p_id
             );
           END;`,
          {
            p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_id: { val: hexToRaw(goalId), dir: oracledb.BIND_IN, type: oracledb.BUFFER },
          }
        );
      },
      { transactional: true }
    );
  }

  async projectGoal(token: string, query: ProjectGoalQuery): Promise<GoalProjectionSummary> {
    return withOracleConnection(async (conn) => {
      const exec = await conn.execute<CursorOutBinds<GoalProjectionRow>>(
        `BEGIN
           proxima_owner.pkg_workspace.project_goal(
             p_token           => :p_token,
             p_id              => :p_id,
             p_initial_capital => :p_initial_capital,
             p_months          => :p_months,
             p_result          => :p_result
           );
         END;`,
        {
          p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_id: { val: hexToRaw(query.goalId), dir: oracledb.BIND_IN, type: oracledb.BUFFER },
          p_initial_capital: {
            val: query.initialCapital,
            dir: oracledb.BIND_IN,
            type: oracledb.NUMBER,
          },
          p_months: { val: query.months, dir: oracledb.BIND_IN, type: oracledb.NUMBER },
          p_result: { dir: oracledb.BIND_OUT, type: oracledb.CURSOR },
        }
      );

      const rows = exec.outBinds?.p_result ? await readCursorRows(exec.outBinds.p_result) : [];
      const row = rows[0];
      if (!row) {
        throw new Error('Oracle project_goal вернул пустой результат.');
      }

      return {
        months: Number(row.MONTHS),
        initialCapital: Number(row.INITIAL_CAPITAL),
        monthlyContribution: Number(row.MONTHLY_CONTRIBUTION),
        expectedAnnualReturnPercent: Number(row.EXPECTED_ANNUAL_RETURN_PERCENT),
        effectiveMonthlyRate: Number(row.EFFECTIVE_MONTHLY_RATE),
        projectedAmount: Number(row.PROJECTED_AMOUNT),
        targetAmount: Number(row.TARGET_AMOUNT),
        currency: row.CURRENCY,
        targetReached: Number(row.TARGET_REACHED) === 1,
      };
    });
  }

  async projectGoalTrajectory(
    token: string,
    query: ProjectGoalQuery
  ): Promise<GoalTrajectoryPoint[]> {
    return withOracleConnection(async (conn) => {
      const exec = await conn.execute<CursorOutBinds<GoalTrajectoryRow>>(
        `BEGIN
           proxima_owner.pkg_workspace.project_goal_trajectory(
             p_token           => :p_token,
             p_id              => :p_id,
             p_initial_capital => :p_initial_capital,
             p_months          => :p_months,
             p_result          => :p_result
           );
         END;`,
        {
          p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_id: { val: hexToRaw(query.goalId), dir: oracledb.BIND_IN, type: oracledb.BUFFER },
          p_initial_capital: {
            val: query.initialCapital,
            dir: oracledb.BIND_IN,
            type: oracledb.NUMBER,
          },
          p_months: { val: query.months, dir: oracledb.BIND_IN, type: oracledb.NUMBER },
          p_result: { dir: oracledb.BIND_OUT, type: oracledb.CURSOR },
        }
      );

      const rows = exec.outBinds?.p_result ? await readCursorRows(exec.outBinds.p_result) : [];
      return rows.map((row) => ({
        monthIndex: Number(row.MONTH_INDEX),
        contributedCapital: Number(row.CONTRIBUTED_CAPITAL),
        projectedAmount: Number(row.PROJECTED_AMOUNT),
        targetAmount: Number(row.TARGET_AMOUNT),
        targetReached: Number(row.TARGET_REACHED) === 1,
      }));
    });
  }
}
