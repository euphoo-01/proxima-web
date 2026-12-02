import type { ICsvRepository } from '@/domain/csv/csv-repository';
import type {
  CorrectCsvRowCommand,
  CsvBatchSnapshot,
  CsvBatchStatus,
  CsvExportResult,
  CsvImportRow,
  ExportCsvQuery,
  PreviewCsvCommand,
} from '@/domain/csv/types';
import { ValidationError } from '@/domain/errors';
import { hexIdSchema } from '@/application/portfolios/portfolio-schemas';
import { formatCsvRowError } from '@/infrastructure/oracle/oracle-errors';
import { correctCsvRowSchema, exportCsvSchema, previewCsvSchema } from './csv-schemas';

function extractHistorySimulationError(rows: CsvImportRow[]): string | null {
  for (const row of rows) {
    if (!row.errorMessage) continue;
    const msg = row.errorMessage;
    if (msg.startsWith('Batch history validation failed')) {
      return formatCsvRowError(msg);
    }
    if (msg.startsWith('Симуляция истории не пройдена')) {
      return msg;
    }
  }
  return null;
}

// собираем снимок пакета и вычисляем executionOrder строго по (tradeDate, operationOrder, rowNumber)
export function buildCsvBatchSnapshot(
  batchId: string,
  rows: CsvImportRow[],
  status: CsvBatchStatus
): CsvBatchSnapshot {
  const orderedParsed = rows
    .filter((row) => row.parsed !== null)
    .map((row) => ({
      rowNumber: row.rowNumber,
      timeMs: Date.parse(row.parsed!.tradeDate),
      operationOrder: row.parsed!.operationOrder,
    }))
    .sort((a, b) => {
      if (a.timeMs !== b.timeMs) {
        const aNaN = Number.isNaN(a.timeMs);
        const bNaN = Number.isNaN(b.timeMs);
        if (aNaN !== bNaN) return aNaN ? 1 : -1;
        return a.timeMs - b.timeMs;
      }
      if (a.operationOrder !== b.operationOrder) {
        return a.operationOrder - b.operationOrder;
      }
      return a.rowNumber - b.rowNumber;
    });

  const executionOrderByRow = new Map<number, number>();
  orderedParsed.forEach((item, idx) => {
    executionOrderByRow.set(item.rowNumber, idx + 1);
  });

  const enrichedRows: CsvImportRow[] = rows.map((row) => ({
    ...row,
    executionOrder: executionOrderByRow.get(row.rowNumber) ?? null,
  }));

  const validCount = enrichedRows.filter((r) => r.validationStatus === 'Valid').length;
  const invalidCount = enrichedRows.length - validCount;

  return {
    batchId,
    status,
    totalRows: enrichedRows.length,
    validCount,
    invalidCount,
    historyError: extractHistorySimulationError(enrichedRows),
    rows: enrichedRows,
  };
}

export class CsvService {
  constructor(private readonly repository: ICsvRepository) {}

  async previewBatch(token: string, command: PreviewCsvCommand): Promise<CsvBatchSnapshot> {
    const parsed = previewCsvSchema.safeParse(command);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? 'Некорректные параметры загрузки CSV.'
      );
    }

    const { batchId } = await this.repository.preview(token, parsed.data);
    const rows = await this.repository.listRows(token, batchId);
    return buildCsvBatchSnapshot(batchId, rows, 'Preview');
  }

  async getBatchRows(token: string, batchId: string): Promise<CsvBatchSnapshot> {
    const parsedId = hexIdSchema.safeParse(batchId);
    if (!parsedId.success) {
      throw new ValidationError('Некорректный идентификатор пакета CSV.');
    }
    const rows = await this.repository.listRows(token, parsedId.data);
    return buildCsvBatchSnapshot(parsedId.data, rows, 'Preview');
  }

  async correctRow(token: string, command: CorrectCsvRowCommand): Promise<CsvBatchSnapshot> {
    const parsed = correctCsvRowSchema.safeParse(command);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? 'Некорректные параметры правки строки CSV.'
      );
    }

    await this.repository.correctRow(token, parsed.data);
    const rows = await this.repository.listRows(token, parsed.data.batchId);
    return buildCsvBatchSnapshot(parsed.data.batchId, rows, 'Preview');
  }

  async validateBatch(token: string, batchId: string): Promise<CsvBatchSnapshot> {
    const parsedId = hexIdSchema.safeParse(batchId);
    if (!parsedId.success) {
      throw new ValidationError('Некорректный идентификатор пакета CSV.');
    }

    await this.repository.validateBatch(token, parsedId.data);
    const rows = await this.repository.listRows(token, parsedId.data);
    const hasInvalid = rows.some((row) => row.validationStatus !== 'Valid');
    return buildCsvBatchSnapshot(parsedId.data, rows, hasInvalid ? 'Preview' : 'Validated');
  }

  async commitBatch(token: string, batchId: string): Promise<CsvBatchSnapshot> {
    const parsedId = hexIdSchema.safeParse(batchId);
    if (!parsedId.success) {
      throw new ValidationError('Некорректный идентификатор пакета CSV.');
    }

    await this.repository.commitBatch(token, parsedId.data);
    const rows = await this.repository.listRows(token, parsedId.data);
    return buildCsvBatchSnapshot(parsedId.data, rows, 'Imported');
  }

  async exportTransactions(token: string, query: ExportCsvQuery): Promise<CsvExportResult> {
    const parsed = exportCsvSchema.safeParse(query);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? 'Некорректные параметры экспорта CSV.'
      );
    }

    return this.repository.exportTransactions(token, parsed.data);
  }
}
