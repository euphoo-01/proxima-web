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
});
