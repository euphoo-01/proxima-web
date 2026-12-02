import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { container } from '@/composition/container';
import { closeOraclePool } from '@/infrastructure/oracle/oracle-pool';

async function main() {
  const suffix = crypto.randomUUID().replaceAll('-', '').slice(0, 12);
  const login = `t06_web_${suffix}`;
  const password = `StrongPass_${suffix}_99`;
  let token = '';
  let portfolioId = '';

  try {
    await container.authService.register({
      login,
      password,
      displayName: 'T06 Goals Investor',
    });

    const session = await container.authService.login({ login, password });
    token = session.token;

    const portfolio = await container.portfolioService.createPortfolio(token, {
      name: `Портфель целей ${suffix}`,
      baseCurrency: 'USD',
      description: 'Интеграционная проверка T06',
      clientLabel: null,
    });
    portfolioId = portfolio.portfolioId;

    const createdId = await container.goalService.saveGoal(token, {
      portfolioId,
      title: 'Резервный капитал',
      targetAmount: 3500,
      currency: 'USD',
      monthlyContribution: 100,
      expectedAnnualReturnPercent: 12,
      targetDate: '2029-12-01',
    });
    assert.match(createdId, /^[A-F0-9]{32}$/);

    let goals = await container.goalService.listGoals(token, portfolioId);
    assert.equal(goals.length, 1);
    assert.equal(goals[0].goalId, createdId);
    assert.equal(goals[0].title, 'Резервный капитал');
    assert.equal(goals[0].targetDate, '2029-12-01');

    // обновляем существующую цель через BIND_INOUT p_id
    const updatedId = await container.goalService.saveGoal(token, {
      portfolioId,
      goalId: createdId,
      title: 'Капитал обучения',
      targetAmount: 3500,
      currency: 'USD',
      monthlyContribution: 100,
      expectedAnnualReturnPercent: 12,
      targetDate: '2029-12-31',
    });
    assert.equal(updatedId, createdId);

    goals = await container.goalService.listGoals(token, portfolioId);
    assert.equal(goals.length, 1);
    assert.equal(goals[0].title, 'Капитал обучения');

    const scenario = await container.goalService.projectGoalScenario(token, {
      goalId: createdId,
      initialCapital: 1000,
      months: 24,
    });
    assert.equal(scenario.summary.months, 24);
    assert.equal(scenario.summary.targetReached, true);
    assert.equal(scenario.trajectory.length, 25);
    assert.equal(scenario.trajectory[0].monthIndex, 0);
    const lastPt = scenario.trajectory[scenario.trajectory.length - 1];
    assert.equal(lastPt.monthIndex, 24);
    assert.ok(Math.abs(lastPt.projectedAmount - scenario.summary.projectedAmount) < 1e-6);

    await container.goalService.archiveGoal(token, createdId);
    goals = await container.goalService.listGoals(token, portfolioId);
    assert.equal(goals.length, 0);

    console.log(
      `PASS oracle-t06: goal=${createdId}, projected24m=${scenario.summary.projectedAmount.toFixed(2)} USD, points=${scenario.trajectory.length}`
    );
  } finally {
    if (token && portfolioId) {
      try {
        await container.portfolioService.archivePortfolio(token, portfolioId);
      } catch {
        // игнорируем при очистке
      }
    }
    if (token) {
      try {
        await container.authService.logout(token);
      } catch {
        // игнорируем при очистке
      }
    }
    await closeOraclePool();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
