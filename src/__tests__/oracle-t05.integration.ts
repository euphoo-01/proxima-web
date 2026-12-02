import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { container } from '@/composition/container';
import { closeOraclePool } from '@/infrastructure/oracle/oracle-pool';

async function main() {
  const suffix = crypto.randomUUID().replaceAll('-', '').slice(0, 12);
  const login = `t05_web_${suffix}`;
  const password = `StrongPass_${suffix}_99`;
  let token = '';

  try {
    await container.authService.register({
      login,
      password,
      displayName: 'T05 Tax Investor',
    });

    const session = await container.authService.login({ login, password });
    token = session.token;

    const catalog = await container.catalogService.getSnapshot();
    const aapl = catalog.instruments.find((i) => i.ticker === 'AAPL');
    assert.ok(aapl, 'AAPL должен быть в каталоге');

    const portfolio = await container.portfolioService.createPortfolio(token, {
      name: `Портфель налогов ${suffix}`,
      baseCurrency: 'USD',
      description: 'Интеграционная проверка T05',
      clientLabel: null,
    });

    await container.cashService.postCashEntry(token, {
      portfolioId: portfolio.portfolioId,
      type: 'Deposit',
      tradeDateIso: '2026-11-01T09:00:00.000Z',
      amount: 5000,
      currency: 'USD',
    });

    await container.tradeService.postTradeEntry(token, {
      portfolioId: portfolio.portfolioId,
      instrumentId: aapl.instrumentId,
      type: 'Buy',
      tradeDateIso: '2026-11-02T10:00:00.000Z',
      quantity: 4,
      price: 100,
      feeAmount: 2,
    });

    await container.tradeService.postTradeEntry(token, {
      portfolioId: portfolio.portfolioId,
      instrumentId: aapl.instrumentId,
      type: 'Sell',
      tradeDateIso: '2026-11-04T10:00:00.000Z',
      quantity: 4,
      price: 150,
      feeAmount: 2,
    });

    const report2026 = await container.taxService.calculatePortfolioTax(token, {
      portfolioId: portfolio.portfolioId,
      taxYear: 2026,
      profile: 'INDIVIDUAL',
      cryptoRegime: 'FOREIGN_13',
    });
    assert.equal(report2026.currency, 'BYN');
    assert.equal(report2026.totalSellEvents, 1);
    if (report2026.status === 'INCOMPLETE') {
      assert.ok(report2026.issuesCount >= 1);
      assert.equal(report2026.excludedSellEvents, 1);
      assert.equal(report2026.availableTaxableBaseByn, 0);
    } else {
      assert.equal(report2026.status, 'COMPLETE');
      assert.equal(report2026.completeSellEvents, 1);
      assert.ok(report2026.availableTaxDueByn > 0);
    }

    const report2024 = await container.taxService.calculatePortfolioTax(token, {
      portfolioId: portfolio.portfolioId,
      taxYear: 2024,
      profile: 'INDIVIDUAL',
      cryptoRegime: 'FOREIGN_13',
    });
    assert.equal(report2024.status, 'NO_TAXABLE_EVENTS');
    assert.equal(report2024.totalSellEvents, 0);

    console.log(
      `PASS oracle-t05: status2026=${report2026.status}, issues=${report2026.issuesCount}, due=${report2026.availableTaxDueByn} BYN`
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
