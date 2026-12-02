import oracledb from 'oracledb';
import type { ICashRepository } from '@/domain/cash/cash-repository';
import type {
  CashActivity,
  CashBalance,
  CashEntryType,
  CashOperation,
  ExchangeOperation,
  PortfolioValuationSnapshot,
  PostCashCommand,
  PostExchangeCommand,
  ValuationIssue,
} from '@/domain/cash/types';
import { formatOracleDate, toOracleUtcTimestampString } from './oracle-date';
import { hexToRaw, rawToHex, readCursorRows, withOracleConnection } from './oracle-pool';

interface BalanceRow {
  CURRENCY: string;
  CASH_BALANCE: number;
}

interface CashOpRow {
  TRANSACTION_ID: string;
  TYPE: string;
  TRADE_DATE: Date | string;
  CURRENCY: string;
  GROSS_AMOUNT: number;
}

interface CashActivityOutBinds {
  p_balances: oracledb.ResultSet<BalanceRow>;
  p_operations: oracledb.ResultSet<CashOpRow>;
}

type ExchangeTuple = [Date | string, string, number, string, number, number];

interface ExchangeOutBinds {
  p_result: oracledb.ResultSet<ExchangeTuple>;
}

interface PostCashOutBinds {
  p_id: Buffer | null;
}

interface SnapshotRow {
  BASE_CURRENCY: string;
  AS_OF_TIME: Date | string;
  TOTAL_VALUE: number | null;
  CASH_VALUE: number | null;
  ASSET_VALUE: number | null;
  NET_EXTERNAL_FLOWS: number | null;
  PNL: number | null;
  ROI_PERCENT: number | null;
  MISSING_COUNT: number;
  ISSUES_JSON: string | null;
  VALUATION_JSON: string | null;
}

interface SnapshotOutBinds {
  p_result: oracledb.ResultSet<SnapshotRow>;
}

interface RawIssue {
  kind?: unknown;
  resource_id?: unknown;
  currency?: unknown;
  label?: unknown;
}

function parseIssues(raw: string | null | undefined): ValuationIssue[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.map((entry) => {
      const item = (typeof entry === 'object' && entry !== null ? entry : {}) as RawIssue;
      return {
        kind: typeof item.kind === 'string' ? item.kind : 'unknown',
        resourceId: typeof item.resource_id === 'string' ? item.resource_id : null,
        currency: typeof item.currency === 'string' ? item.currency : null,
        label: typeof item.label === 'string' ? item.label : null,
      };
    });
  } catch {
    return [];
  }
}

export class OracleCashRepository implements ICashRepository {
  async getCashActivity(token: string, portfolioId: string): Promise<CashActivity> {
    return withOracleConnection(async (conn) => {
      try {
        const exec = await conn.execute<CashActivityOutBinds>(
          `BEGIN
             proxima_owner.pkg_portfolios.get_cash_activity(
               p_token        => :p_token,
               p_portfolio_id => :p_portfolio_id,
               p_balances     => :p_balances,
               p_operations   => :p_operations
             );
           END;`,
          {
            p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_portfolio_id: {
              val: hexToRaw(portfolioId),
              dir: oracledb.BIND_IN,
              type: oracledb.BUFFER,
            },
            p_balances: { dir: oracledb.BIND_OUT, type: oracledb.CURSOR },
            p_operations: { dir: oracledb.BIND_OUT, type: oracledb.CURSOR },
          }
        );

        const [balanceRows, opRows] = await Promise.all([
          exec.outBinds?.p_balances ? readCursorRows(exec.outBinds.p_balances) : Promise.resolve([]),
          exec.outBinds?.p_operations
            ? readCursorRows(exec.outBinds.p_operations)
            : Promise.resolve([]),
        ]);

        const balances: CashBalance[] = balanceRows.map((row) => ({
          currency: row.CURRENCY,
          balance: Number(row.CASH_BALANCE ?? 0),
        }));

        const operations: CashOperation[] = opRows.map((row) => ({
          transactionId: row.TRANSACTION_ID,
          type: (row.TYPE === 'Withdrawal' ? 'Withdrawal' : 'Deposit') as CashEntryType,
          tradeDate: formatOracleDate(row.TRADE_DATE),
          currency: row.CURRENCY,
          amount: Number(row.GROSS_AMOUNT ?? 0),
        }));

        return { balances, operations };
      } finally {
        // pkg_ledger.get_balances берет FOR UPDATE на строку портфеля — снимаем лок до возврата в пул
        try {
          await conn.rollback();
        } catch {
          // соединение могло уже оборваться
        }
      }
    });
  }

  async getExchangeHistory(token: string, portfolioId: string): Promise<ExchangeOperation[]> {
    return withOracleConnection(async (conn) => {
      // в курсоре get_exchange_history дублируются имена колонок currency и gross_amount,
      // поэтому читаем кортежами в OUT_FORMAT_ARRAY по точным позициям [0..5]
      const exec = await conn.execute<ExchangeOutBinds>(
        `BEGIN
           proxima_owner.pkg_portfolios.get_exchange_history(
             p_token        => :p_token,
             p_portfolio_id => :p_portfolio_id,
             p_result       => :p_result
           );
         END;`,
        {
          p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_portfolio_id: {
            val: hexToRaw(portfolioId),
            dir: oracledb.BIND_IN,
            type: oracledb.BUFFER,
          },
          p_result: { dir: oracledb.BIND_OUT, type: oracledb.CURSOR },
        },
        { outFormat: oracledb.OUT_FORMAT_ARRAY }
      );

      const rows = exec.outBinds?.p_result ? await readCursorRows(exec.outBinds.p_result) : [];
      return rows.map((row) => ({
        tradeDate: formatOracleDate(row[0]),
        fromCurrency: String(row[1]),
        debitAmount: Number(row[2] ?? 0),
        toCurrency: String(row[3]),
        creditAmount: Number(row[4] ?? 0),
        feeAmount: Number(row[5] ?? 0),
      }));
    });
  }

  async postCashEntry(token: string, command: PostCashCommand): Promise<{ transactionId: string }> {
    const utcString = toOracleUtcTimestampString(command.tradeDateIso);

    return withOracleConnection(
      async (conn) => {
        const exec = await conn.execute<PostCashOutBinds>(
          `BEGIN
             proxima_owner.pkg_portfolios.post_cash_entry(
               p_token        => :p_token,
               p_portfolio_id => :p_portfolio_id,
               p_type         => :p_type,
               p_trade_date   => TO_TIMESTAMP_TZ(:p_trade_date, 'YYYY-MM-DD"T"HH24:MI:SS.FF3TZH:TZM'),
               p_amount       => :p_amount,
               p_currency     => :p_currency,
               p_id           => :p_id
             );
           END;`,
          {
            p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_portfolio_id: {
              val: hexToRaw(command.portfolioId),
              dir: oracledb.BIND_IN,
              type: oracledb.BUFFER,
            },
            p_type: { val: command.type, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_trade_date: { val: utcString, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_amount: { val: command.amount, dir: oracledb.BIND_IN, type: oracledb.NUMBER },
            p_currency: { val: command.currency, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_id: { dir: oracledb.BIND_OUT, type: oracledb.BUFFER, maxSize: 16 },
          }
        );

        return { transactionId: rawToHex(exec.outBinds?.p_id) };
      },
      { transactional: true }
    );
  }

  async postExchange(token: string, command: PostExchangeCommand): Promise<void> {
    const utcString = toOracleUtcTimestampString(command.tradeDateIso);

    await withOracleConnection(
      async (conn) => {
        await conn.execute(
          `BEGIN
             proxima_owner.pkg_portfolios.post_exchange(
               p_token        => :p_token,
               p_portfolio_id => :p_portfolio_id,
               p_trade_date   => TO_TIMESTAMP_TZ(:p_trade_date, 'YYYY-MM-DD"T"HH24:MI:SS.FF3TZH:TZM'),
               p_from         => :p_from,
               p_to           => :p_to,
               p_debit        => :p_debit,
               p_credit       => :p_credit,
               p_fee          => :p_fee
             );
           END;`,
          {
            p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_portfolio_id: {
              val: hexToRaw(command.portfolioId),
              dir: oracledb.BIND_IN,
              type: oracledb.BUFFER,
            },
            p_trade_date: { val: utcString, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_from: { val: command.fromCurrency, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_to: { val: command.toCurrency, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_debit: { val: command.debitAmount, dir: oracledb.BIND_IN, type: oracledb.NUMBER },
            p_credit: { val: command.creditAmount, dir: oracledb.BIND_IN, type: oracledb.NUMBER },
            p_fee: { val: command.feeAmount, dir: oracledb.BIND_IN, type: oracledb.NUMBER },
          }
        );
      },
      { transactional: true }
    );
  }

  async getValuationSnapshot(
    token: string,
    portfolioId: string,
    asOfIso: string
  ): Promise<PortfolioValuationSnapshot> {
    const utcString = toOracleUtcTimestampString(asOfIso);

    return withOracleConnection(async (conn) => {
      const exec = await conn.execute<SnapshotOutBinds>(
        `BEGIN
           proxima_owner.pkg_analytics.snapshot_as_of(
             p_token        => :p_token,
             p_portfolio_id => :p_portfolio_id,
             p_as_of        => TO_TIMESTAMP_TZ(:p_as_of, 'YYYY-MM-DD"T"HH24:MI:SS.FF3TZH:TZM'),
             p_result       => :p_result
           );
         END;`,
        {
          p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_portfolio_id: {
            val: hexToRaw(portfolioId),
            dir: oracledb.BIND_IN,
            type: oracledb.BUFFER,
          },
          p_as_of: { val: utcString, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_result: { dir: oracledb.BIND_OUT, type: oracledb.CURSOR },
        }
      );

      const rows = exec.outBinds?.p_result ? await readCursorRows(exec.outBinds.p_result) : [];
      const row = rows[0];
      if (!row) {
        return {
          baseCurrency: 'USD',
          asOfTime: asOfIso,
          totalValue: null,
          cashValue: null,
          assetValue: null,
          netExternalFlows: null,
          pnl: null,
          roiPercent: null,
          missingCount: 0,
          issues: [],
          valuationDetailsJson: null,
        };
      }

      return {
        baseCurrency: row.BASE_CURRENCY,
        asOfTime: formatOracleDate(row.AS_OF_TIME),
        totalValue: row.TOTAL_VALUE !== null ? Number(row.TOTAL_VALUE) : null,
        cashValue: row.CASH_VALUE !== null ? Number(row.CASH_VALUE) : null,
        assetValue: row.ASSET_VALUE !== null ? Number(row.ASSET_VALUE) : null,
        netExternalFlows:
          row.NET_EXTERNAL_FLOWS !== null ? Number(row.NET_EXTERNAL_FLOWS) : null,
        pnl: row.PNL !== null ? Number(row.PNL) : null,
        roiPercent: row.ROI_PERCENT !== null ? Number(row.ROI_PERCENT) : null,
        missingCount: Number(row.MISSING_COUNT ?? 0),
        issues: parseIssues(row.ISSUES_JSON),
        valuationDetailsJson: row.VALUATION_JSON ?? null,
      };
    });
  }
}
