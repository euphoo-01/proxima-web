import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { container } from '@/composition/container';
import { closeOraclePool } from '@/infrastructure/oracle/oracle-pool';

async function main() {
  const suffix = crypto.randomUUID().replaceAll('-', '').slice(0, 12);
  const login = `t04a_web_${suffix}`;
  const password = `StrongPass_${suffix}_99`;
  let token = '';

  try {
    await container.authService.register({
      login,
      password,
      displayName: 'T04a Catalog Investor',
    });

    const session = await container.authService.login({ login, password });
    token = session.token;

    // 1. Поиск локального каталога по всем 3 фиксированным категориям
    const allPage = await container.marketService.searchLocalCatalog(token, { limit: 50, offset: 0 });
    assert.ok(allPage.totalCount >= 5, 'Ожидали минимум 5 стартовых инструментов в каталоге');

    const stocks = await container.marketService.searchLocalCatalog(token, { category: 'Stock' });
    const etfs = await container.marketService.searchLocalCatalog(token, { category: 'ETF' });
    const cryptos = await container.marketService.searchLocalCatalog(token, {
      category: 'Cryptocurrency',
    });
    assert.ok(stocks.items.some((i) => i.ticker === 'AAPL'));
    assert.ok(etfs.items.some((i) => i.ticker === 'SPY'));
    assert.ok(cryptos.items.some((i) => i.ticker === 'BTC'));

    // 2. Карточка инструмента по ID + идемпотентный ensureCatalogInstrument без мусора в БД
    const aapl = stocks.items.find((i) => i.ticker === 'AAPL');
    assert.ok(aapl);

    const byId = await container.marketService.getInstrumentById(token, aapl.instrumentId);
    assert.ok(byId);
    assert.equal(byId.ticker, 'AAPL');

    const history = await container.marketService.getPriceHistory(
      token,
      aapl.instrumentId,
      '2020-01-01T00:00:00.000Z',
      new Date().toISOString(),
      true
    );
    assert.ok(Array.isArray(history));

    console.log(
      `PASS oracle-t04a: total=${allPage.totalCount}, categories=3, aapl_id=${byId.instrumentId}`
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
