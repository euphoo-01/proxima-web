import oracledb from 'oracledb';
import type { ICsvRepository } from '@/domain/csv/csv-repository';
import type {
  CorrectCsvRowCommand,
  CsvExportResult,
  CsvImportRow,
  CsvOperationType,
  CsvParsedRow,
  CsvValidationStatus,
  ExportCsvQuery,
  PreviewCsvCommand,
} from '@/domain/csv/types';
import { toOracleUtcTimestampString } from './oracle-date';
import { formatCsvRowError } from './oracle-errors';
import {
  hexToRaw,
  rawToHex,
  readCursorRows,
  readOracleClob,
  withOracleConnection,
} from './oracle-pool';

interface CsvRowRecord {
  ROW_NUMBER: number;
  RAW_DATA: oracledb.Lob | string | null;
  PARSED_DATA: oracledb.Lob | string | null;
  VALIDATION_STATUS: string;
  ERROR_MESSAGE: string | null;
}

interface PreviewOutBinds {
  p_batch_id: Buffer | null;
}

interface ListRowsOutBinds {
  p_result: oracledb.ResultSet<CsvRowRecord>;
}

interface ExportOutBinds {
  p_row_count: number | null;
  p_fx_skipped_count: number | null;
  p_content: oracledb.Lob | string | null;
}

interface RawParsedJson {
  trade_date?: unknown;
  instrument_id?: unknown;
  ticker?: unknown;
  type?: unknown;
  quantity?: unknown;
  price?: unknown;
  currency?: unknown;
  fee?: unknown;
  amount?: unknown;
  operation_order?: unknown;
}

function parseCsvJson(raw: string): CsvParsedRow | null {
  if (!raw) return null;
  try {
    const obj = JSON.parse(raw) as RawParsedJson;
    const type = String(obj.type ?? '') as CsvOperationType;
    return {
      tradeDate: typeof obj.trade_date === 'string' ? obj.trade_date : '',
      instrumentId: typeof obj.instrument_id === 'string' ? obj.instrument_id : null,
      ticker: typeof obj.ticker === 'string' && obj.ticker.length > 0 ? obj.ticker : null,
      type,
      quantity: Number(obj.quantity ?? 0),
      price: Number(obj.price ?? 0),
      currency: typeof obj.currency === 'string' ? obj.currency : '',
      fee: Number(obj.fee ?? 0),
      amount: Number(obj.amount ?? 0),
      operationOrder: Number(obj.operation_order ?? 0),
    };
  } catch {
    return null;
  }
}

export class OracleCsvRepository implements ICsvRepository {
  async preview(token: string, command: PreviewCsvCommand): Promise<{ batchId: string }> {
    return withOracleConnection(
      async (conn) => {
        const exec = await conn.execute<PreviewOutBinds>(
          `BEGIN
             proxima_owner.pkg_csv.preview(
               p_token        => :p_token,
               p_portfolio_id => :p_portfolio_id,
               p_file_name    => :p_file_name,
               p_content      => :p_content,
               p_batch_id     => :p_batch_id,
               p_resume       => :p_resume
             );
           END;`,
          {
            p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_portfolio_id: {
              val: hexToRaw(command.portfolioId),
              dir: oracledb.BIND_IN,
              type: oracledb.BUFFER,
            },
            p_file_name: { val: command.fileName, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_content: { val: command.content, dir: oracledb.BIND_IN, type: oracledb.CLOB },
            p_batch_id: { dir: oracledb.BIND_OUT, type: oracledb.BUFFER, maxSize: 16 },
            p_resume: { val: command.resume ? 1 : 0, dir: oracledb.BIND_IN, type: oracledb.NUMBER },
          }
        );

        return { batchId: rawToHex(exec.outBinds?.p_batch_id) };
      },
      { transactional: true }
    );
  }

  async listRows(token: string, batchId: string): Promise<CsvImportRow[]> {
    return withOracleConnection(async (conn) => {
      const exec = await conn.execute<ListRowsOutBinds>(
        `BEGIN
           proxima_owner.pkg_csv.list_rows(
             p_token    => :p_token,
             p_batch_id => :p_batch_id,
             p_result   => :p_result
           );
         END;`,
        {
          p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_batch_id: {
            val: hexToRaw(batchId),
            dir: oracledb.BIND_IN,
            type: oracledb.BUFFER,
          },
          p_result: { dir: oracledb.BIND_OUT, type: oracledb.CURSOR },
        }
      );

      const records = exec.outBinds?.p_result ? await readCursorRows(exec.outBinds.p_result) : [];

      return Promise.all(
        records.map(async (row) => {
          const [rawData, parsedText] = await Promise.all([
            readOracleClob(row.RAW_DATA),
            readOracleClob(row.PARSED_DATA),
          ]);
          const validationStatus: CsvValidationStatus =
            row.VALIDATION_STATUS === 'Valid' ? 'Valid' : 'Invalid';

          return {
            rowNumber: Number(row.ROW_NUMBER),
            rawData,
            parsed: parseCsvJson(parsedText),
            validationStatus,
            errorMessage: formatCsvRowError(row.ERROR_MESSAGE),
            executionOrder: null,
          };
        })
      );
    });
  }

  async correctRow(token: string, command: CorrectCsvRowCommand): Promise<void> {
    await withOracleConnection(
      async (conn) => {
        await conn.execute(
          `BEGIN
             proxima_owner.pkg_csv.correct_row(
               p_token      => :p_token,
               p_batch_id   => :p_batch_id,
               p_row_number => :p_row_number,
               p_raw_data   => :p_raw_data
             );
           END;`,
          {
            p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_batch_id: {
              val: hexToRaw(command.batchId),
              dir: oracledb.BIND_IN,
              type: oracledb.BUFFER,
            },
            p_row_number: { val: command.rowNumber, dir: oracledb.BIND_IN, type: oracledb.NUMBER },
            p_raw_data: { val: command.rawData, dir: oracledb.BIND_IN, type: oracledb.CLOB },
          }
        );
      },
      { transactional: true }
    );
  }

  async validateBatch(token: string, batchId: string): Promise<void> {
    await withOracleConnection(
      async (conn) => {
        // pkg_csv.validate_batch сам откатывает симуляцию до savepoint и меняет статус пакета в бд
        await conn.execute(
          `BEGIN
             proxima_owner.pkg_csv.validate_batch(
               p_token    => :p_token,
               p_batch_id => :p_batch_id
             );
           END;`,
          {
            p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_batch_id: {
              val: hexToRaw(batchId),
              dir: oracledb.BIND_IN,
              type: oracledb.BUFFER,
            },
          }
        );
      },
      { transactional: true }
    );
  }

  async commitBatch(token: string, batchId: string): Promise<void> {
    await withOracleConnection(
      async (conn) => {
        await conn.execute(
          `BEGIN
             proxima_owner.pkg_csv.commit_batch(
               p_token    => :p_token,
               p_batch_id => :p_batch_id
             );
           END;`,
          {
            p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_batch_id: {
              val: hexToRaw(batchId),
              dir: oracledb.BIND_IN,
              type: oracledb.BUFFER,
            },
          }
        );
      },
      { transactional: true }
    );
  }

  async exportTransactions(token: string, query: ExportCsvQuery): Promise<CsvExportResult> {
    const fromUtc = query.fromDateIso ? toOracleUtcTimestampString(query.fromDateIso) : null;
    const toUtc = query.toDateIso ? toOracleUtcTimestampString(query.toDateIso) : null;

    return withOracleConnection(async (conn) => {
      const exec = await conn.execute<ExportOutBinds>(
        `BEGIN
           proxima_owner.pkg_csv.export_transactions(
             p_token            => :p_token,
             p_portfolio_id     => :p_portfolio_id,
             p_from_date        => CASE
                                     WHEN :p_from_date IS NULL THEN NULL
                                     ELSE TO_TIMESTAMP_TZ(:p_from_date, 'YYYY-MM-DD"T"HH24:MI:SS.FF3TZH:TZM')
                                   END,
             p_to_date          => CASE
                                     WHEN :p_to_date IS NULL THEN NULL
                                     ELSE TO_TIMESTAMP_TZ(:p_to_date, 'YYYY-MM-DD"T"HH24:MI:SS.FF3TZH:TZM')
                                   END,
             p_row_count        => :p_row_count,
             p_fx_skipped_count => :p_fx_skipped_count,
             p_content          => :p_content
           );
         END;`,
        {
          p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_portfolio_id: {
            val: hexToRaw(query.portfolioId),
            dir: oracledb.BIND_IN,
            type: oracledb.BUFFER,
          },
          p_from_date: { val: fromUtc, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_to_date: { val: toUtc, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_row_count: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER },
          p_fx_skipped_count: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER },
          p_content: { dir: oracledb.BIND_OUT, type: oracledb.CLOB },
        }
      );

      const content = await readOracleClob(exec.outBinds?.p_content);
      return {
        content,
        rowCount: Number(exec.outBinds?.p_row_count ?? 0),
        fxSkippedCount: Number(exec.outBinds?.p_fx_skipped_count ?? 0),
      };
    });
  }
}
