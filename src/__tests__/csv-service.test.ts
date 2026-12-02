import { describe, expect, it } from 'vitest';
import { CsvService } from '@/application/csv/csv-service';
import type { ICsvRepository } from '@/domain/csv/csv-repository';
import type {
  CorrectCsvRowCommand,
  CsvExportResult,
  CsvImportRow,
  ExportCsvQuery,
} from '@/domain/csv/types';
import { ValidationError } from '@/domain/errors';

const PORTFOLIO_ID = 'A'.repeat(32);
const BATCH_ID = 'B'.repeat(32);

class FakeCsvRepository implements ICsvRepository {
  rows: CsvImportRow[] = [];
  lastExportQuery: ExportCsvQuery | null = null;

  async preview(): Promise<{ batchId: string }> {
    return { batchId: BATCH_ID };
  }

  async listRows(): Promise<CsvImportRow[]> {
    return this.rows;
  }

  async correctRow(_token: string, command: CorrectCsvRowCommand): Promise<void> {
    this.rows = this.rows.map((r) =>
      r.rowNumber === command.rowNumber
        ? {
            ...r,
            rawData: command.rawData,
            validationStatus: 'Valid',
            errorMessage: null,
          }
        : r
    );
  }

  async validateBatch(): Promise<void> {}
  async commitBatch(): Promise<void> {}

  async exportTransactions(_token: string, query: ExportCsvQuery): Promise<CsvExportResult> {
    this.lastExportQuery = query;
    return {
      content: 'trade_date,ticker,name,type,quantity,price,currency,fee,amount,operation_order\r\n',
      rowCount: 0,
      fxSkippedCount: 1,
    };
  }
}

describe('CsvService', () => {
  it('вычисляет хронологический executionOrder по (tradeDate, operationOrder, rowNumber)', async () => {
    const repo = new FakeCsvRepository();
    repo.rows = [
      {
        rowNumber: 1,
        rawData: 'r1',
        parsed: {
          tradeDate: '2026-11-05T10:00:00+00:00',
          instrumentId: null,
          ticker: null,
          type: 'Deposit',
          quantity: 0,
          price: 0,
          currency: 'USD',
          fee: 0,
          amount: 100,
          operationOrder: 2,
        },
        validationStatus: 'Valid',
        errorMessage: null,
        executionOrder: null,
      },
      {
        rowNumber: 2,
        rawData: 'r2',
        parsed: {
          tradeDate: '2026-11-01T10:00:00+00:00',
          instrumentId: null,
          ticker: null,
          type: 'Deposit',
          quantity: 0,
          price: 0,
          currency: 'USD',
          fee: 0,
          amount: 500,
          operationOrder: 0,
        },
        validationStatus: 'Valid',
        errorMessage: null,
        executionOrder: null,
      },
      {
        rowNumber: 3,
        rawData: 'r3',
        parsed: {
          tradeDate: '2026-11-05T10:00:00+00:00',
          instrumentId: null,
          ticker: 'AAPL',
          type: 'Buy',
          quantity: 1,
          price: 100,
          currency: 'USD',
          fee: 0,
          amount: 100,
          operationOrder: 1,
        },
        validationStatus: 'Valid',
        errorMessage: null,
        executionOrder: null,
      },
    ];

    const service = new CsvService(repo);
    const snapshot = await service.previewBatch('tok', {
      portfolioId: PORTFOLIO_ID,
      fileName: 'ops.csv',
      content: 'header\nrow',
    });

    expect(snapshot.status).toBe('Preview');
    expect(snapshot.rows.find((r) => r.rowNumber === 2)?.executionOrder).toBe(1);
    expect(snapshot.rows.find((r) => r.rowNumber === 3)?.executionOrder).toBe(2);
    expect(snapshot.rows.find((r) => r.rowNumber === 1)?.executionOrder).toBe(3);
  });

  it('переводит validateBatch в Validated без ошибок и обратно в Preview при отказе истории', async () => {
    const repo = new FakeCsvRepository();
    repo.rows = [
      {
        rowNumber: 1,
        rawData: 'r1',
        parsed: null,
        validationStatus: 'Valid',
        errorMessage: null,
        executionOrder: null,
      },
    ];

    const service = new CsvService(repo);
    const okSnap = await service.validateBatch('tok', BATCH_ID);
    expect(okSnap.status).toBe('Validated');
    expect(okSnap.historyError).toBeNull();

    repo.rows = [
      {
        rowNumber: 1,
        rawData: 'r1',
        parsed: null,
        validationStatus: 'Invalid',
        errorMessage:
          'Batch history validation failed; offending row not isolated: ORA-20109: Negative cash [2026-11-05 10:00:00 +00:00 / 0]',
        executionOrder: null,
      },
    ];

    const failSnap = await service.validateBatch('tok', BATCH_ID);
    expect(failSnap.status).toBe('Preview');
    expect(failSnap.invalidCount).toBe(1);
    expect(failSnap.historyError).toContain('[2026-11-05 10:00:00 +00:00 / 0]');
  });

  it('отклоняет некорректные параметры загрузки и перевёрнутый диапазон дат экспорта', async () => {
    const repo = new FakeCsvRepository();
    const service = new CsvService(repo);

    await expect(
      service.previewBatch('tok', {
        portfolioId: PORTFOLIO_ID,
        fileName: '   ',
        content: 'a',
      })
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      service.exportTransactions('tok', {
        portfolioId: PORTFOLIO_ID,
        fromDateIso: '2026-11-10T00:00:00.000Z',
        toDateIso: '2026-11-01T00:00:00.000Z',
      })
    ).rejects.toBeInstanceOf(ValidationError);
  });
});
