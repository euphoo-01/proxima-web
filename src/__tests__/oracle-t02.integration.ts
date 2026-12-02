import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { container } from '@/composition/container';
import { ValidationError } from '@/domain/errors';
import { closeOraclePool } from '@/infrastructure/oracle/oracle-pool';

async function main() {
  const suffix = crypto.randomUUID().replaceAll('-', '').slice(0, 12);
  const login = `t02_web_${suffix}`;
  const password = `StrongPass_${suffix}_99`;
  let token = '';
  let portfolioId = '';

  try {
    await container.authService.register({
      login,
      password,
      displayName: 'T02 Web Integration Investor',
    });

    const session = await container.authService.login({ login, password });
    token = session.token;

    const catalog = await container.catalogService.getSnapshot();
    const aapl = catalog.instruments.find((i) => i.ticker === 'AAPL');
    assert.ok(aapl, 'В каталоге pkg_reference должен быть тикер AAPL');

    const created = await container.portfolioService.createPortfolio(token, {
      name: `Портфель T02 ${suffix}`,
      baseCurrency: 'USD',
      description: 'Интеграционная проверка T02 через node-oracledb',
      clientLabel: null,
    });
    portfolioId = created.portfolioId;
    assert.match(portfolioId, /^[0-9A-F]{32}$/);

    // 1. пополнение 10 000 USD
    await container.cashService.postCashEntry(token, {
      portfolioId,
      type: 'Deposit',
      tradeDateIso: '2026-11-01T10:00:00.000Z',
      amount: 10000,
      currency: 'USD',
    });

    // 2. покупка 10 AAPL @ 100 + комиссия 10
    const buy = await container.tradeService.postTradeEntry(token, {
      portfolioId,
      instrumentId: aapl.instrumentId,
      type: 'Buy',
      tradeDateIso: '2026-11-02T10:00:00.000Z',
      quantity: 10,
      price: 100,
      feeAmount: 10,
    });

    // 3. продажа 4 AAPL @ 150 + комиссия 5 -> выручка 595, себестоимость FIFO 404, P&L = 191
    await container.tradeService.postTradeEntry(token, {
      portfolioId,
      instrumentId: aapl.instrumentId,
      type: 'Sell',
      tradeDateIso: '2026-11-03T10:00:00.000Z',
      quantity: 4,
      price: 150,
      feeAmount: 5,
    });

    const tradeActivity = await container.tradeService.getTradeActivity(token, portfolioId);
    assert.equal(tradeActivity.fifoComplete, true);
    assert.equal(tradeActivity.realizedResults.length, 1);
    assert.equal(tradeActivity.realizedResults[0]?.netProceeds, 595);
    assert.equal(tradeActivity.realizedResults[0]?.fifoCost, 404);
    assert.equal(tradeActivity.realizedResults[0]?.realizedPnl, 191);

    // 4. недопустимая правка покупки до 2 шт при продаже 4 должна откатиться с указанием шага
    let historyRejectedWithStep = false;
    try {
      await container.tradeService.correctHistoryEntry(token, {
        portfolioId,
        transactionId: buy.transactionId,
        tradeDateIso: '2026-11-02T10:00:00.000Z',
        quantity: 2,
        price: 100,
        cashAmount: 0,
        feeAmount: 10,
        operationOrder: 0,
      });
    } catch (err) {
      assert.ok(err instanceof ValidationError);
      assert.ok(err.message.includes('2026-11-03'), `Ожидали дату проблемного шага, получили: ${err.message}`);
      historyRejectedWithStep = true;
    }
    assert.equal(historyRejectedWithStep, true);

    // 5. фактический обмен 500 USD -> 450 EUR, комиссия 2 USD
    await container.cashService.postExchange(token, {
      portfolioId,
      tradeDateIso: '2026-11-04T10:00:00.000Z',
      fromCurrency: 'USD',
      toCurrency: 'EUR',
      debitAmount: 500,
      creditAmount: 450,
      feeAmount: 2,
    });

    const exchanges = await container.cashService.getExchangeHistory(token, portfolioId);
    assert.equal(exchanges.length, 1);
    assert.equal(exchanges[0]?.fromCurrency, 'USD');
    assert.equal(exchanges[0]?.toCurrency, 'EUR');
    assert.equal(exchanges[0]?.debitAmount, 500);
    assert.equal(exchanges[0]?.creditAmount, 450);
    assert.equal(exchanges[0]?.feeAmount, 2);

    // 6. оценка на дату через pkg_analytics.snapshot_as_of
    const snapshot = await container.cashService.getValuationSnapshot(
      token,
      portfolioId,
      '2026-11-05T10:00:00.000Z'
    );
    assert.equal(snapshot.baseCurrency, 'USD');
    assert.ok(Array.isArray(snapshot.issues));

    // 7. архивация портфеля
    await container.portfolioService.archivePortfolio(token, portfolioId);
    const afterArchive = await container.portfolioService.listPortfolios(token);
    assert.equal(afterArchive.some((p) => p.portfolioId === portfolioId), false);

    console.log(
      `PASS oracle-t02: portfolio=${portfolioId}, fifo_pnl=${tradeActivity.realizedResults[0]?.realizedPnl}, fx=${exchanges[0]?.debitAmount} ${exchanges[0]?.fromCurrency}->${exchanges[0]?.creditAmount} ${exchanges[0]?.toCurrency}`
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
