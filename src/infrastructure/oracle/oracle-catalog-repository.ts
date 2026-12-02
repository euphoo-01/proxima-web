import oracledb from 'oracledb';
import type { ICatalogRepository } from '@/domain/catalog/catalog-repository';
import type {
  CatalogSnapshot,
  CurrencyItem,
  InstrumentItem,
  ServerInfo,
} from '@/domain/catalog/types';
import { readCursorRows, withOracleConnection } from './oracle-pool';

interface ServerInfoRow {
  DATABASE_NAME: string;
  SESSION_USER: string;
  SERVER_TIME: Date | string;
}

interface CurrencyRow {
  CODE: string;
  NAME: string;
  SYMBOL: string;
}

interface InstrumentRow {
  INSTRUMENT_ID: string;
  TICKER: string;
  NAME: string;
  CURRENCY_CODE: string;
  INSTRUMENT_TYPE: string;
}

interface CursorBind<T> {
  p_result: oracledb.ResultSet<T>;
}

function formatServerTime(value: Date | string): string {
  if (value instanceof Date) {
    return value.toISOString();
  }
  return String(value);
}

// читаем справочники через публичный пакет pkg_reference одним коннектом из пула
export class OracleCatalogRepository implements ICatalogRepository {
  async readSnapshot(): Promise<CatalogSnapshot> {
    return withOracleConnection(async (conn) => {
      const serverExec = await conn.execute<CursorBind<ServerInfoRow>>(
        `BEGIN proxima_owner.pkg_reference.get_server_info(:p_result); END;`,
        { p_result: { dir: oracledb.BIND_OUT, type: oracledb.CURSOR } }
      );
      const serverRows = serverExec.outBinds?.p_result
        ? await readCursorRows(serverExec.outBinds.p_result)
        : [];

      const currenciesExec = await conn.execute<CursorBind<CurrencyRow>>(
        `BEGIN proxima_owner.pkg_reference.list_currencies(:p_result); END;`,
        { p_result: { dir: oracledb.BIND_OUT, type: oracledb.CURSOR } }
      );
      const currencyRows = currenciesExec.outBinds?.p_result
        ? await readCursorRows(currenciesExec.outBinds.p_result)
        : [];

      const instrumentsExec = await conn.execute<CursorBind<InstrumentRow>>(
        `BEGIN proxima_owner.pkg_reference.list_instruments(:p_result); END;`,
        { p_result: { dir: oracledb.BIND_OUT, type: oracledb.CURSOR } }
      );
      const instrumentRows = instrumentsExec.outBinds?.p_result
        ? await readCursorRows(instrumentsExec.outBinds.p_result)
        : [];

      const firstServer = serverRows[0];
      const server: ServerInfo = firstServer
        ? {
            databaseName: firstServer.DATABASE_NAME,
            sessionUser: firstServer.SESSION_USER,
            serverTime: formatServerTime(firstServer.SERVER_TIME),
          }
        : { databaseName: 'UNKNOWN', sessionUser: 'PROXIMA_APP', serverTime: '' };

      const currencies: CurrencyItem[] = currencyRows.map((row) => ({
        code: row.CODE,
        name: row.NAME,
        symbol: row.SYMBOL,
      }));

      const instruments: InstrumentItem[] = instrumentRows.map((row) => ({
        instrumentId: row.INSTRUMENT_ID,
        ticker: row.TICKER,
        name: row.NAME,
        currencyCode: row.CURRENCY_CODE,
        instrumentType: row.INSTRUMENT_TYPE,
      }));

      return { server, currencies, instruments };
    });
  }
}
