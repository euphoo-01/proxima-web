import { describe, expect, it } from 'vitest';
import {
  AuthError,
  ConflictError,
  DatabaseUnavailableError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '@/domain/errors';
import { mapOracleError } from '@/infrastructure/oracle/oracle-errors';

describe('mapOracleError', () => {
  it('превращает пользовательские ошибки ORA-203xx в доменные классы', () => {
    expect(mapOracleError({ errorNum: 20300, message: 'Invalid registration' })).toBeInstanceOf(
      ValidationError
    );
    expect(mapOracleError({ errorNum: 20301, message: 'Authentication required' })).toBeInstanceOf(
      AuthError
    );
    expect(mapOracleError({ errorNum: 20302, message: 'Administrator required' })).toBeInstanceOf(
      ForbiddenError
    );
  });

  it('распознает конфликты уникальности и сетевые обрывы Oracle', () => {
    expect(mapOracleError({ errorNum: 1, message: 'ORA-00001' })).toBeInstanceOf(ConflictError);
    expect(mapOracleError({ code: 'NJS-511', message: 'connection refused' })).toBeInstanceOf(
      DatabaseUnavailableError
    );
    expect(mapOracleError({ errorNum: 12541, message: 'TNS:no listener' })).toBeInstanceOf(
      DatabaseUnavailableError
    );
  });

  it('вытаскивает дату и порядок шага при отказе истории в ORA-20108 и ORA-20109', () => {
    const assetErr = mapOracleError({
      errorNum: 20108,
      message: 'ORA-20108: Negative historical instrument balance [2026-11-15 10:00:00 +00:00 / 1]',
    });
    expect(assetErr).toBeInstanceOf(ValidationError);
    expect(assetErr.message).toContain('[2026-11-15 10:00:00 +00:00 / 1]');

    const cashErr = mapOracleError({
      errorNum: 20109,
      message: 'ORA-20109: Negative historical cash balance [2026-11-16 09:30:00 +00:00 / 0]',
    });
    expect(cashErr).toBeInstanceOf(ValidationError);
    expect(cashErr.message).toContain('[2026-11-16 09:30:00 +00:00 / 0]');
  });

  it('корректно переводит ошибки клиентской метки, архива и неполной истории FIFO', () => {
    expect(mapOracleError({ errorNum: 20402, message: 'Client label requires consultant' })).toBeInstanceOf(
      ForbiddenError
    );
    expect(mapOracleError({ errorNum: 20401, message: 'Portfolio unavailable' })).toBeInstanceOf(
      NotFoundError
    );
    expect(mapOracleError({ errorNum: 20408, message: 'Starting positions require purchase history' })).toBeInstanceOf(
      ConflictError
    );
  });

  it('корректно переводит ошибки CSV (ORA-20600/20601) и дубликатов (ORA-20620..20622)', () => {
    const dupFile = mapOracleError({
      errorNum: 20601,
      message: 'ORA-20601: File already staged or imported for this portfolio',
    });
    expect(dupFile).toBeInstanceOf(ConflictError);
    expect(dupFile.code).toBe('CSV_FILE_ALREADY_EXISTS');

    expect(
      mapOracleError({ errorNum: 20600, message: 'ORA-20600: Unsupported CSV header' })
    ).toBeInstanceOf(ValidationError);

    expect(
      mapOracleError({
        errorNum: 20620,
        message: 'ORA-20620: keep_transaction_id must belong to member_ids',
      })
    ).toBeInstanceOf(ValidationError);

    const dupConflict = mapOracleError({
      errorNum: 20621,
      message: 'ORA-20621: Conflicting decisions across overlapping groups',
    });
    expect(dupConflict).toBeInstanceOf(ConflictError);
    expect(dupConflict.code).toBe('DUPLICATE_CONFLICT');

    expect(
      mapOracleError({ errorNum: 20622, message: 'ORA-20622: Operation no longer exists' })
    ).toBeInstanceOf(NotFoundError);
  });

  it('корректно переводит ошибки каталога и провайдеров (ORA-20700/20701)', () => {
    expect(
      mapOracleError({
        errorNum: 20700,
        message: 'ORA-20700: Unsupported external market provider source',
      })
    ).toBeInstanceOf(ValidationError);

    expect(
      mapOracleError({
        errorNum: 20701,
        message: 'ORA-20701: Instrument unavailable',
      })
    ).toBeInstanceOf(NotFoundError);
  });

  it('корректно переводит ошибки налогового расчёта (ORA-20740..20742)', () => {
    expect(
      mapOracleError({ errorNum: 20740, message: 'ORA-20740: Investor required' })
    ).toBeInstanceOf(ForbiddenError);
    expect(
      mapOracleError({ errorNum: 20741, message: 'ORA-20741: Invalid tax year' })
    ).toBeInstanceOf(ValidationError);
    expect(
      mapOracleError({ errorNum: 20742, message: 'ORA-20742: Portfolio unavailable' })
    ).toBeInstanceOf(NotFoundError);
  });
});
