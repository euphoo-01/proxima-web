import oracledb from 'oracledb';
import type { IPortfolioRepository } from '@/domain/portfolios/portfolio-repository';
import type {
  CreatePortfolioCommand,
  Portfolio,
  PortfolioAsset,
  UpdatePortfolioCommand,
} from '@/domain/portfolios/types';
import { formatOracleDate } from './oracle-date';
import { hexToRaw, rawToHex, readCursorRows, withOracleConnection } from './oracle-pool';

interface PortfolioRow {
  PORTFOLIO_ID: string;
  NAME: string;
  DESCRIPTION: string | null;
  CLIENT_LABEL: string | null;
  BASE_CURRENCY: string;
  IS_ARCHIVED: number;
  CREATED_AT: Date | string;
  UPDATED_AT: Date | string;
}

interface AssetRow {
  ASSET_ID: string;
  INSTRUMENT_ID: string;
  TICKER: string;
  NAME: string;
  CURRENCY: string;
  QUANTITY: number;
  AVERAGE_BUY_PRICE: number | null;
  CURRENT_PRICE: number | null;
  IS_ARCHIVED: number;
}

interface CursorBind<T> {
  p_result: oracledb.ResultSet<T>;
}

interface CreatePortfolioOutBinds {
  p_id: Buffer | null;
}

// вся работа с портфелями строго через pkg_portfolios под proxima_app
export class OraclePortfolioRepository implements IPortfolioRepository {
  async listPortfolios(token: string): Promise<Portfolio[]> {
    return withOracleConnection(async (conn) => {
      const exec = await conn.execute<CursorBind<PortfolioRow>>(
        `BEGIN proxima_owner.pkg_portfolios.list_portfolios(:p_token, :p_result); END;`,
        {
          p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_result: { dir: oracledb.BIND_OUT, type: oracledb.CURSOR },
        }
      );

      const rows = exec.outBinds?.p_result ? await readCursorRows(exec.outBinds.p_result) : [];
      return rows.map((row) => ({
        portfolioId: row.PORTFOLIO_ID,
        name: row.NAME,
        description: row.DESCRIPTION ?? null,
        clientLabel: row.CLIENT_LABEL ?? null,
        baseCurrency: row.BASE_CURRENCY,
        isArchived: Number(row.IS_ARCHIVED) === 1,
        createdAt: formatOracleDate(row.CREATED_AT),
        updatedAt: formatOracleDate(row.UPDATED_AT),
      }));
    });
  }

  async createPortfolio(
    token: string,
    command: CreatePortfolioCommand
  ): Promise<{ portfolioId: string }> {
    return withOracleConnection(
      async (conn) => {
        const exec = await conn.execute<CreatePortfolioOutBinds>(
          `BEGIN
             proxima_owner.pkg_portfolios.create_portfolio(
               p_token         => :p_token,
               p_name          => :p_name,
               p_base_currency => :p_base_currency,
               p_description   => :p_description,
               p_client_label  => :p_client_label,
               p_id            => :p_id
             );
           END;`,
          {
            p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_name: { val: command.name, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_base_currency: {
              val: command.baseCurrency,
              dir: oracledb.BIND_IN,
              type: oracledb.STRING,
            },
            p_description: {
              val: command.description,
              dir: oracledb.BIND_IN,
              type: oracledb.STRING,
            },
            p_client_label: {
              val: command.clientLabel,
              dir: oracledb.BIND_IN,
              type: oracledb.STRING,
            },
            p_id: { dir: oracledb.BIND_OUT, type: oracledb.BUFFER, maxSize: 16 },
          }
        );

        return { portfolioId: rawToHex(exec.outBinds?.p_id) };
      },
      { transactional: true }
    );
  }

  async updatePortfolio(token: string, command: UpdatePortfolioCommand): Promise<void> {
    await withOracleConnection(
      async (conn) => {
        await conn.execute(
          `BEGIN
             proxima_owner.pkg_portfolios.update_portfolio(
               p_token        => :p_token,
               p_id           => :p_id,
               p_name         => :p_name,
               p_description  => :p_description,
               p_client_label => :p_client_label
             );
           END;`,
          {
            p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_id: { val: hexToRaw(command.portfolioId), dir: oracledb.BIND_IN, type: oracledb.BUFFER },
            p_name: { val: command.name, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_description: {
              val: command.description,
              dir: oracledb.BIND_IN,
              type: oracledb.STRING,
            },
            p_client_label: {
              val: command.clientLabel,
              dir: oracledb.BIND_IN,
              type: oracledb.STRING,
            },
          }
        );
      },
      { transactional: true }
    );
  }

  async archivePortfolio(token: string, portfolioId: string): Promise<void> {
    await withOracleConnection(
      async (conn) => {
        await conn.execute(
          `BEGIN
             proxima_owner.pkg_portfolios.archive_portfolio(
               p_token => :p_token,
               p_id    => :p_id
             );
           END;`,
          {
            p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_id: { val: hexToRaw(portfolioId), dir: oracledb.BIND_IN, type: oracledb.BUFFER },
          }
        );
      },
      { transactional: true }
    );
  }

  async listAssets(token: string, portfolioId: string): Promise<PortfolioAsset[]> {
    return withOracleConnection(async (conn) => {
      const exec = await conn.execute<CursorBind<AssetRow>>(
        `BEGIN proxima_owner.pkg_portfolios.list_assets(:p_token, :p_portfolio_id, :p_result); END;`,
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
        assetId: row.ASSET_ID,
        instrumentId: row.INSTRUMENT_ID,
        ticker: row.TICKER,
        name: row.NAME,
        currency: row.CURRENCY,
        quantity: Number(row.QUANTITY ?? 0),
        averageBuyPrice:
          row.AVERAGE_BUY_PRICE !== null && row.AVERAGE_BUY_PRICE !== undefined
            ? Number(row.AVERAGE_BUY_PRICE)
            : null,
        currentPrice:
          row.CURRENT_PRICE !== null && row.CURRENT_PRICE !== undefined
            ? Number(row.CURRENT_PRICE)
            : null,
        isArchived: Number(row.IS_ARCHIVED) === 1,
      }));
    });
  }
}
