import type {
  CorrectCsvRowCommand,
  CsvExportResult,
  CsvImportRow,
  ExportCsvQuery,
  PreviewCsvCommand,
} from './types';

// контракт staged-импорта csv, построчной правки, валидации и экспорта
export interface ICsvRepository {
  preview(token: string, command: PreviewCsvCommand): Promise<{ batchId: string }>;
  listRows(token: string, batchId: string): Promise<CsvImportRow[]>;
  correctRow(token: string, command: CorrectCsvRowCommand): Promise<void>;
  validateBatch(token: string, batchId: string): Promise<void>;
  commitBatch(token: string, batchId: string): Promise<void>;
  exportTransactions(token: string, query: ExportCsvQuery): Promise<CsvExportResult>;
}
