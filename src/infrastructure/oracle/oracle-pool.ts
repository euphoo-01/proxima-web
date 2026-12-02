import oracledb from 'oracledb';
import { DatabaseUnavailableError } from '@/domain/errors';
import { getOracleConfig } from './oracle-config';
import { mapOracleError } from './oracle-errors';

// работаем в thin mode без instant client, возвращаем строки как объекты и clob сразу строкой
oracledb.outFormat = oracledb.OUT_FORMAT_OBJECT;
oracledb.fetchAsString = [oracledb.CLOB];

const globalForOracle = globalThis as typeof globalThis & {
  __proximaOraclePoolPromise?: Promise<oracledb.Pool>;
};

async function createPool(): Promise<oracledb.Pool> {
  const config = getOracleConfig();
  if (!config) {
    throw new DatabaseUnavailableError(
      'Не заданы параметры подключения к Oracle (ORACLE_PASSWORD / .env.oracle).'
    );
  }

  try {
    return await oracledb.createPool({
      user: config.user,
      password: config.password,
      connectString: config.connectString,
      poolMin: 1,
      poolMax: 10,
      poolIncrement: 1,
      connectTimeout: 8,
    });
  } catch (error) {
    // сбрасываем кэш промиса, иначе упавший старт пула залипнет до перезапуска сервера
    globalForOracle.__proximaOraclePoolPromise = undefined;
    throw mapOracleError(error);
  }
}

async function getPool(): Promise<oracledb.Pool> {
  if (!globalForOracle.__proximaOraclePoolPromise) {
    globalForOracle.__proximaOraclePoolPromise = createPool();
  }
  return globalForOracle.__proximaOraclePoolPromise;
}

export async function withOracleConnection<T>(
  work: (conn: oracledb.Connection) => Promise<T>,
  options: { transactional?: boolean } = {}
): Promise<T> {
  const pool = await getPool();
  let conn: oracledb.Connection | undefined;

  try {
    conn = await pool.getConnection();
    const result = await work(conn);
    if (options.transactional) {
      await conn.commit();
    }
    return result;
  } catch (error) {
    if (options.transactional && conn) {
      try {
        await conn.rollback();
      } catch {
        // если соединение уже отвалилось, откат не пройдёт — не маскируем исходную ошибку
      }
    }
    throw mapOracleError(error);
  } finally {
    if (conn) {
      try {
        await conn.close();
      } catch {
        // молча глотаем ошибку закрытия, чтобы не затереть результат
      }
    }
  }
}

export async function readCursorRows<T>(cursor: oracledb.ResultSet<T>): Promise<T[]> {
  try {
    const rows: T[] = [];
    // читаем порциями, а не бесконечным maxRows, чтобы не уронить память при больших курсорах
    while (true) {
      const batch = await cursor.getRows(200);
      if (batch.length === 0) break;
      rows.push(...batch);
    }
    return rows;
  } finally {
    await cursor.close();
  }
}

export function rawToHex(value: Buffer | Uint8Array | string | null | undefined): string {
  if (!value) return '';
  if (typeof value === 'string') return value.toUpperCase();
  return Buffer.from(value).toString('hex').toUpperCase();
}

export function hexToRaw(hex: string): Buffer {
  return Buffer.from(hex.trim(), 'hex');
}

// безопасно вычитываем временный или табличный clob целиком и обязательно закрываем lob-дескриптор
export async function readOracleClob(
  value: oracledb.Lob | string | null | undefined
): Promise<string> {
  if (!value) return '';
  if (typeof value === 'string') return value;

  try {
    const data = await value.getData();
    if (!data) return '';
    return typeof data === 'string' ? data : Buffer.from(data).toString('utf8');
  } finally {
    try {
      value.destroy();
    } catch {
      // уже закрыт драйвером или при обрыве соединения
    }
  }
}

// закрываем пул в cli-скриптах и тестах, чтобы node не висел на живом коннекте poolMin
export async function closeOraclePool(): Promise<void> {
  const poolPromise = globalForOracle.__proximaOraclePoolPromise;
  if (!poolPromise) return;
  globalForOracle.__proximaOraclePoolPromise = undefined;
  try {
    const pool = await poolPromise;
    await pool.close(2);
  } catch {
    // пул мог не успеть подняться или уже закрыт
  }
}
