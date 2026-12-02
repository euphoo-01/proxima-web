export type CsvValidationStatus = 'Valid' | 'Invalid';

export type CsvBatchStatus = 'Preview' | 'Validated' | 'Imported';

export type CsvOperationType = 'Deposit' | 'Withdrawal' | 'Buy' | 'Sell';

export interface CsvParsedRow {
  tradeDate: string;
  instrumentId: string | null;
  ticker: string | null;
  type: CsvOperationType;
  quantity: number;
  price: number;
  currency: string;
  fee: number;
  amount: number;
  operationOrder: number;
}

export interface CsvImportRow {
  rowNumber: number;
  rawData: string;
  parsed: CsvParsedRow | null;
  validationStatus: CsvValidationStatus;
  errorMessage: string | null;
  executionOrder: number | null;
}

export interface CsvBatchSnapshot {
  batchId: string;
  status: CsvBatchStatus;
  totalRows: number;
  validCount: number;
  invalidCount: number;
  historyError: string | null;
  rows: CsvImportRow[];
}

export interface PreviewCsvCommand {
  portfolioId: string;
  fileName: string;
  content: string;
  resume?: boolean;
}

export interface CorrectCsvRowCommand {
  batchId: string;
  rowNumber: number;
  rawData: string;
}

export interface ExportCsvQuery {
  portfolioId: string;
  fromDateIso?: string | null;
  toDateIso?: string | null;
}

export interface CsvExportResult {
  content: string;
  rowCount: number;
  fxSkippedCount: number;
}
