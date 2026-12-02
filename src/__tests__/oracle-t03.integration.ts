import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { container } from '@/composition/container';
import { ConflictError } from '@/domain/errors';
import { closeOraclePool } from '@/infrastructure/oracle/oracle-pool';

async function main() {
  const suffix = crypto.randomUUID().replaceAll('-', '').slice(0, 12);
  const login = `t03_web_${suffix}`;
  const password = `StrongPass_${suffix}_99`;
  let token = '';

  try {
    await container.authService.register({
      login,
      password,
      displayName: 'T03 CSV & Duplicates Investor',
    });

    const session = await container.authService.login({ login, password });
    token = session.token;

    const portfolio = await container.portfolioService.createPortfolio(token, {
      name: `Портфель CSV ${suffix}`,
      baseCurrency: 'USD',
      description: 'Интеграционная проверка T03: CSV-импорт, дубликаты и экспорт',
      clientLabel: null,
    });
    const portfolioId = portfolio.portfolioId;

    // 1. загружаем utf-8 csv с начальным bom, опечаткой валюты ZZZ и переносом строки в кавычках
    const csvContent =
      '\uFEFFtrade_date,ticker,name,type,quantity,price,currency,fee,amount,operation_order\r\n' +
      '2026-11-01T10:00:00Z,,,Deposit,0,0,USD,0,10000,0\r\n' +
      '2026-11-02T10:00:00Z,AAPL,"Apple\nInc.",Buy,2,100,ZZZ,1,200,0\r\n';

    const preview1 = await container.csvService.previewBatch(token, {
      portfolioId,
      fileName: 't03-import.csv',
      content: csvContent,
    });
    assert.equal(preview1.totalRows, 2);
    assert.equal(preview1.validCount, 1);
    assert.equal(preview1.invalidCount, 1);

    // 2. повтор без resume отклоняется с CSV_FILE_ALREADY_EXISTS, а с resume=true возвращает тот же черновик
    let conflictSeen = false;
    try {
      await container.csvService.previewBatch(token, {
        portfolioId,
        fileName: 'other-name.csv',
        content: csvContent,
        resume: false,
      });
    } catch (err) {
      assert.ok(err instanceof ConflictError);
      assert.equal(err.code, 'CSV_FILE_ALREADY_EXISTS');
      conflictSeen = true;
    }
    assert.equal(conflictSeen, true);

    const resumed = await container.csvService.previewBatch(token, {
      portfolioId,
      fileName: 't03-import.csv',
      content: csvContent,
      resume: true,
    });
    assert.equal(resumed.batchId, preview1.batchId);

    // 3. исправляем ошибочную строку и переводим пакет через validate -> commit
    const fixed = await container.csvService.correctRow(token, {
      batchId: preview1.batchId,
      rowNumber: 2,
      rawData: '2026-11-02T10:00:00Z,AAPL,"Apple\nInc.",Buy,2,100,USD,1,200,0',
    });
    assert.equal(fixed.invalidCount, 0);

    const validated = await container.csvService.validateBatch(token, preview1.batchId);
    assert.equal(validated.status, 'Validated');

    const committed = await container.csvService.commitBatch(token, preview1.batchId);
    assert.equal(committed.status, 'Imported');

    // 4. после импорта даже resume=true блокируется по file_hash
    let blockedAfterImport = false;
    try {
      await container.csvService.previewBatch(token, {
        portfolioId,
        fileName: 't03-import.csv',
        content: csvContent,
        resume: true,
      });
    } catch (err) {
      assert.ok(err instanceof ConflictError);
      assert.equal(err.code, 'CSV_FILE_ALREADY_EXISTS');
      blockedAfterImport = true;
    }
    assert.equal(blockedAfterImport, true);

    // 5. создаём похожую покупку 2 AAPL @ 100 в окне 24 ч -> проверяем listGroups и keep_all_distinct
    const catalog = await container.catalogService.getSnapshot();
    const aapl = catalog.instruments.find((i) => i.ticker === 'AAPL');
    assert.ok(aapl, 'В каталоге должен быть AAPL');

    await container.tradeService.postTradeEntry(token, {
      portfolioId,
      instrumentId: aapl.instrumentId,
      type: 'Buy',
      tradeDateIso: '2026-11-02T16:00:00.000Z',
      quantity: 2,
      price: 100,
      feeAmount: 2,
    });

    const groups1 = await container.duplicatesService.listGroups(token, portfolioId);
    assert.equal(groups1.length, 1);
    assert.equal(groups1[0]?.members.length, 2);

    const distinctMemberIds = groups1[0]!.members.map((m) => m.transactionId);
    const previewDistinct = await container.duplicatesService.previewResolution(token, portfolioId, [
      { action: 'keep_all_distinct', memberIds: distinctMemberIds },
    ]);
    assert.equal(previewDistinct.canApply, true);
    assert.equal(previewDistinct.confirmedDistinctCount, 1);

    const appliedDistinct = await container.duplicatesService.applyResolution(token, portfolioId, [
      { action: 'keep_all_distinct', memberIds: distinctMemberIds },
    ]);
    assert.equal(appliedDistinct.applied, true);

    const groupsAfterDistinct = await container.duplicatesService.listGroups(token, portfolioId);
    assert.equal(groupsAfterDistinct.length, 0);

    // 6. создаём ещё одну пару одинаковых покупок 1 AAPL @ 120 -> keep_one удаляет лишнюю
    await container.tradeService.postTradeEntry(token, {
      portfolioId,
      instrumentId: aapl.instrumentId,
      type: 'Buy',
      tradeDateIso: '2026-11-05T10:00:00.000Z',
      quantity: 1,
      price: 120,
      feeAmount: 0,
    });
    await container.tradeService.postTradeEntry(token, {
      portfolioId,
      instrumentId: aapl.instrumentId,
      type: 'Buy',
      tradeDateIso: '2026-11-05T12:00:00.000Z',
      quantity: 1,
      price: 120,
      feeAmount: 0,
    });

    const groups2 = await container.duplicatesService.listGroups(token, portfolioId);
    assert.equal(groups2.length, 1);
    const pair2Ids = groups2[0]!.members.map((m) => m.transactionId);

    const previewKeepOne = await container.duplicatesService.previewResolution(token, portfolioId, [
      { action: 'keep_one', memberIds: pair2Ids, keepTransactionId: pair2Ids[0]! },
    ]);
    assert.equal(previewKeepOne.canApply, true);
    assert.equal(previewKeepOne.removedCount, 1);

    const appliedKeepOne = await container.duplicatesService.applyResolution(token, portfolioId, [
      { action: 'keep_one', memberIds: pair2Ids, keepTransactionId: pair2Ids[0]! },
    ]);
    assert.equal(appliedKeepOne.applied, true);
    assert.equal(appliedKeepOne.removedCount, 1);

    // 7. проводим FX-обмен и проверяем экспорт за период и за пустой период (UTF-8 без BOM)
    await container.cashService.postExchange(token, {
      portfolioId,
      tradeDateIso: '2026-11-06T10:00:00.000Z',
      fromCurrency: 'USD',
      toCurrency: 'EUR',
      debitAmount: 500,
      creditAmount: 450,
      feeAmount: 1,
    });

    const exported = await container.csvService.exportTransactions(token, {
      portfolioId,
      fromDateIso: '2026-11-01T00:00:00.000Z',
      toDateIso: '2026-11-10T00:00:00.000Z',
    });
    assert.equal(exported.content.startsWith('\uFEFF'), false);
    assert.ok(
      exported.content.startsWith(
        '"trade_date"'
      ) || exported.content.startsWith('trade_date,ticker,name')
    );
    assert.equal(exported.rowCount, 4);
    assert.equal(exported.fxSkippedCount, 2);

    const emptyExport = await container.csvService.exportTransactions(token, {
      portfolioId,
      fromDateIso: '2020-01-01T00:00:00.000Z',
      toDateIso: '2020-02-01T00:00:00.000Z',
    });
    assert.equal(emptyExport.rowCount, 0);
    assert.equal(emptyExport.fxSkippedCount, 0);
    assert.ok(emptyExport.content.startsWith('trade_date,ticker,name'));

    console.log(
      `PASS oracle-t03: batch=${preview1.batchId}, exported_rows=${exported.rowCount}, fx_skipped=${exported.fxSkippedCount}`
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
