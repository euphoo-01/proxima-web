import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { container } from '@/composition/container';
import { closeOraclePool } from '@/infrastructure/oracle/oracle-pool';

async function main() {
  const suffix = crypto.randomUUID().replaceAll('-', '').slice(0, 12);
  const login = `t04b_web_${suffix}`;
  const password = `StrongPass_${suffix}_99`;
  let token = '';

  try {
    await container.authService.register({
      login,
      password,
      displayName: 'T04b Risk & Dashboard Investor',
    });

    const session = await container.authService.login({ login, password });
    token = session.token;

    // 1. Сохраняем и перечитываем безрисковую ставку для расчёта Шарпа
    await container.settingsService.saveRiskFreeAssumption(token, 4.5, 'USD');
    const settings = await container.settingsService.getSettings(token);
    assert.ok(settings);
    assert.equal(settings.riskFreeRatePercent, 4.5);
    assert.equal(settings.riskFreeCurrency, 'USD');

    // 2. Создаём портфель с денежными операциями в разные дни -> проверяем серию, просадку и риск
    const portfolio = await container.portfolioService.createPortfolio(token, {
      name: `Портфель аналитики ${suffix}`,
      baseCurrency: 'USD',
      description: 'Интеграционная проверка T04b',
      clientLabel: null,
    });

    await container.cashService.postCashEntry(token, {
      portfolioId: portfolio.portfolioId,
      type: 'Deposit',
      tradeDateIso: '2026-11-01T10:00:00.000Z',
      amount: 1000,
      currency: 'USD',
    });
    await container.cashService.postCashEntry(token, {
      portfolioId: portfolio.portfolioId,
      type: 'Withdrawal',
      tradeDateIso: '2026-11-03T10:00:00.000Z',
      amount: 200,
      currency: 'USD',
    });

    const analytics = await container.analyticsService.getPortfolioPeriodAnalytics(
      token,
      portfolio.portfolioId,
      '2026-11-01',
      '2026-11-05'
    );
    assert.equal(analytics.baseCurrency, 'USD');
    assert.equal(analytics.endValue, 800);
    assert.equal(analytics.series.length, 5);
    assert.equal(analytics.risk.calendarMode, 'CALENDAR_365');
    assert.equal(analytics.risk.riskFreeStatus, 'CONFIGURED');
    assert.equal(analytics.risk.riskFreeRatePercent, 4.5);

    // 3. Проверяем честный VWAP: на пустом интервале NO_PRICE_DATA и NULL, а при наличии баров — консистентность с volumeBars
    const emptyVwap = await container.analyticsService.getInstrumentVwap(
      token,
      '00000000000000000000000000000001',
      '2015-01-01',
      '2015-01-05'
    );
    assert.equal(emptyVwap.ticker, 'AAPL');
    assert.equal(emptyVwap.vwap, null);
    assert.equal(emptyVwap.calculationStatus, 'NO_PRICE_DATA');

    const recentVwap = await container.analyticsService.getInstrumentVwap(
      token,
      '00000000000000000000000000000001',
      '2026-11-01',
      '2026-11-05'
    );
    assert.equal(recentVwap.ticker, 'AAPL');
    if (recentVwap.volumeBars > 0) {
      assert.ok(recentVwap.vwap !== null && recentVwap.vwap > 0);
    } else {
      assert.equal(recentVwap.vwap, null);
    }

    console.log(
      `PASS oracle-t04b: portfolio=${portfolio.portfolioId}, series=${analytics.series.length}, recent_vwap_status=${recentVwap.calculationStatus}`
    );
  } finally {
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
