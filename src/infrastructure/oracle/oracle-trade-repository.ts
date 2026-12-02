import oracledb from 'oracledb';
import type { CashBalance } from '@/domain/cash/types';
import type { ITradeRepository } from '@/domain/trades/trade-repository';
import type {
  CorrectHistoryEntryCommand,
  LedgerTransaction,
  PostTradeCommand,
  RealizedPnlEntry,
  TradeActivity,
  TradePosition,
  TransactionKind,
} from '@/domain/trades/types';
import { formatOracleDate, toOracleUtcTimestampString } from './oracle-date';
import { hexToRaw, rawToHex, readCursorRows, withOracleConnection } from './oracle-pool';

interface PositionRow {
  ASSET_ID: string;
  TICKER: string;
  NAME: string;
  CURRENCY: string;
  QUANTITY: number;
  AVERAGE_BUY_PRICE: number | null;
  IS_ARCHIVED: number;
}

interface BalanceRow {
  CURRENCY: string;
  CASH_BALANCE: number;
}

interface RealizedRow {
  TRANSACTION_ID: string;
  ASSET_ID: string;
  CURRENCY: string;
  TRADE_DATE: Date | string;
  NET_PROCEEDS: number;
  FIFO_COST: number;
  REALIZED_PNL: number;
}

interface TradeActivityOutBinds {
  p_fifo_complete: number | null;
  p_positions: oracledb.ResultSet<PositionRow>;
  p_balances: oracledb.ResultSet<BalanceRow>;
  p_results: oracledb.ResultSet<RealizedRow>;
}

interface TransactionRow {
  TRANSACTION_ID: string;
  ASSET_ID: string | null;
  TYPE: string;
  TRADE_DATE: Date | string;
  QUANTITY: number;
  PRICE: number;
  GROSS_AMOUNT: number;
  CURRENCY: string;
  FEE_AMOUNT: number;
  TAX_AMOUNT: number;
  BROKER: string | null;
  EXTERNAL_ID: string | null;
  OPERATION_ORDER: number;
}

interface ListTxOutBinds {
  p_result: oracledb.ResultSet<TransactionRow>;
}

interface PostTradeOutBinds {
  p_id: Buffer | null;
}

export class OracleTradeRepository implements ITradeRepository {
  async getTradeActivity(token: string, portfolioId: string): Promise<TradeActivity> {
    return withOracleConnection(async (conn) => {
      try {
        const exec = await conn.execute<TradeActivityOutBinds>(
          `BEGIN
             proxima_owner.pkg_portfolios.get_trade_activity(
               p_token         => :p_token,
               p_portfolio_id  => :p_portfolio_id,
               p_fifo_complete => :p_fifo_complete,
               p_positions     => :p_positions,
               p_balances      => :p_balances,
               p_results       => :p_results
             );
           END;`,
          {
            p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_portfolio_id: {
              val: hexToRaw(portfolioId),
              dir: oracledb.BIND_IN,
              type: oracledb.BUFFER,
            },
            p_fifo_complete: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER },
            p_positions: { dir: oracledb.BIND_OUT, type: oracledb.CURSOR },
            p_balances: { dir: oracledb.BIND_OUT, type: oracledb.CURSOR },
            p_results: { dir: oracledb.BIND_OUT, type: oracledb.CURSOR },
          }
        );

        const [positionRows, balanceRows, resultRows] = await Promise.all([
          exec.outBinds?.p_positions
            ? readCursorRows(exec.outBinds.p_positions)
            : Promise.resolve([]),
          exec.outBinds?.p_balances ? readCursorRows(exec.outBinds.p_balances) : Promise.resolve([]),
          exec.outBinds?.p_results ? readCursorRows(exec.outBinds.p_results) : Promise.resolve([]),
        ]);

        const positions: TradePosition[] = positionRows.map((row) => ({
          assetId: row.ASSET_ID,
          ticker: row.TICKER,
          name: row.NAME,
          currency: row.CURRENCY,
          quantity: Number(row.QUANTITY ?? 0),
          averageBuyPrice:
            row.AVERAGE_BUY_PRICE !== null && row.AVERAGE_BUY_PRICE !== undefined
              ? Number(row.AVERAGE_BUY_PRICE)
              : null,
          isArchived: Number(row.IS_ARCHIVED) === 1,
        }));

        const balances: CashBalance[] = balanceRows.map((row) => ({
          currency: row.CURRENCY,
          balance: Number(row.CASH_BALANCE ?? 0),
        }));

        const realizedResults: RealizedPnlEntry[] = resultRows.map((row) => ({
          transactionId: row.TRANSACTION_ID,
          assetId: row.ASSET_ID,
          currency: row.CURRENCY,
          tradeDate: formatOracleDate(row.TRADE_DATE),
          netProceeds: Number(row.NET_PROCEEDS ?? 0),
          fifoCost: Number(row.FIFO_COST ?? 0),
          realizedPnl: Number(row.REALIZED_PNL ?? 0),
        }));

        return {
          fifoComplete: Number(exec.outBinds?.p_fifo_complete ?? 0) === 1,
          positions,
          balances,
          realizedResults,
        };
      } finally {
        // get_trade_activity ставит FOR UPDATE на строку портфеля — обязательно откатываем read-транзакцию
        try {
          await conn.rollback();
        } catch {
          // игнорируем при оборвавшемся соединении
        }
      }
    });
  }

  async listTransactions(token: string, portfolioId: string): Promise<LedgerTransaction[]> {
    return withOracleConnection(async (conn) => {
      const exec = await conn.execute<ListTxOutBinds>(
        `BEGIN
           proxima_owner.pkg_portfolios.list_transactions(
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
        }
      );

      const rows = exec.outBinds?.p_result ? await readCursorRows(exec.outBinds.p_result) : [];
      return rows.map((row) => ({
        transactionId: row.TRANSACTION_ID,
        assetId: row.ASSET_ID ?? null,
        type: row.TYPE as TransactionKind,
        tradeDate: formatOracleDate(row.TRADE_DATE),
        quantity: Number(row.QUANTITY ?? 0),
        price: Number(row.PRICE ?? 0),
        grossAmount: Number(row.GROSS_AMOUNT ?? 0),
        currency: row.CURRENCY,
        feeAmount: Number(row.FEE_AMOUNT ?? 0),
        taxAmount: Number(row.TAX_AMOUNT ?? 0),
        broker: row.BROKER ?? null,
        externalId: row.EXTERNAL_ID ?? null,
        operationOrder: Number(row.OPERATION_ORDER ?? 0),
      }));
    });
  }

  async postTradeEntry(token: string, command: PostTradeCommand): Promise<{ transactionId: string }> {
    const utcString = toOracleUtcTimestampString(command.tradeDateIso);

    return withOracleConnection(
      async (conn) => {
        const exec = await conn.execute<PostTradeOutBinds>(
          `BEGIN
             proxima_owner.pkg_portfolios.post_trade_entry(
               p_token         => :p_token,
               p_portfolio_id  => :p_portfolio_id,
               p_instrument_id => :p_instrument_id,
               p_type          => :p_type,
               p_trade_date    => TO_TIMESTAMP_TZ(:p_trade_date, 'YYYY-MM-DD"T"HH24:MI:SS.FF3TZH:TZM'),
               p_quantity      => :p_quantity,
               p_price         => :p_price,
               p_fee_amount    => :p_fee_amount,
               p_id            => :p_id
             );
           END;`,
          {
            p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_portfolio_id: {
              val: hexToRaw(command.portfolioId),
              dir: oracledb.BIND_IN,
              type: oracledb.BUFFER,
            },
            p_instrument_id: {
              val: hexToRaw(command.instrumentId),
              dir: oracledb.BIND_IN,
              type: oracledb.BUFFER,
            },
            p_type: { val: command.type, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_trade_date: { val: utcString, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_quantity: { val: command.quantity, dir: oracledb.BIND_IN, type: oracledb.NUMBER },
            p_price: { val: command.price, dir: oracledb.BIND_IN, type: oracledb.NUMBER },
            p_fee_amount: { val: command.feeAmount, dir: oracledb.BIND_IN, type: oracledb.NUMBER },
            p_id: { dir: oracledb.BIND_OUT, type: oracledb.BUFFER, maxSize: 16 },
          }
        );

        return { transactionId: rawToHex(exec.outBinds?.p_id) };
      },
      { transactional: true }
    );
  }

  async correctHistoryEntry(token: string, command: CorrectHistoryEntryCommand): Promise<void> {
    const utcString = toOracleUtcTimestampString(command.tradeDateIso);

    await withOracleConnection(
      async (conn) => {
        await conn.execute(
          `BEGIN
             proxima_owner.pkg_portfolios.correct_history_entry(
               p_token           => :p_token,
               p_portfolio_id    => :p_portfolio_id,
               p_transaction_id  => :p_transaction_id,
               p_trade_date      => TO_TIMESTAMP_TZ(:p_trade_date, 'YYYY-MM-DD"T"HH24:MI:SS.FF3TZH:TZM'),
               p_quantity        => :p_quantity,
               p_price           => :p_price,
               p_cash_amount     => :p_cash_amount,
               p_fee_amount      => :p_fee_amount,
               p_operation_order => :p_operation_order
             );
           END;`,
          {
            p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_portfolio_id: {
              val: hexToRaw(command.portfolioId),
              dir: oracledb.BIND_IN,
              type: oracledb.BUFFER,
            },
            p_transaction_id: {
              val: hexToRaw(command.transactionId),
              dir: oracledb.BIND_IN,
              type: oracledb.BUFFER,
            },
            p_trade_date: { val: utcString, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_quantity: { val: command.quantity, dir: oracledb.BIND_IN, type: oracledb.NUMBER },
            p_price: { val: command.price, dir: oracledb.BIND_IN, type: oracledb.NUMBER },
            p_cash_amount: { val: command.cashAmount, dir: oracledb.BIND_IN, type: oracledb.NUMBER },
            p_fee_amount: { val: command.feeAmount, dir: oracledb.BIND_IN, type: oracledb.NUMBER },
            p_operation_order: {
              val: command.operationOrder,
              dir: oracledb.BIND_IN,
              type: oracledb.NUMBER,
            },
          }
        );
      },
      { transactional: true }
    );
  }

  async deleteHistoryEntry(
    token: string,
    portfolioId: string,
    transactionId: string
  ): Promise<void> {
    await withOracleConnection(
      async (conn) => {
        await conn.execute(
          `BEGIN
             proxima_owner.pkg_portfolios.delete_history_entry(
               p_token          => :p_token,
               p_portfolio_id   => :p_portfolio_id,
               p_transaction_id => :p_transaction_id
             );
           END;`,
          {
            p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_portfolio_id: {
              val: hexToRaw(portfolioId),
              dir: oracledb.BIND_IN,
              type: oracledb.BUFFER,
            },
            p_transaction_id: {
              val: hexToRaw(transactionId),
              dir: oracledb.BIND_IN,
              type: oracledb.BUFFER,
            },
          }
        );
      },
      { transactional: true }
    );
  }
}
