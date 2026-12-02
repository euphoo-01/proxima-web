import { describe, expect, it } from 'vitest';
import {
  AuthError,
  ConflictError,
  DatabaseUnavailableError,
  ForbiddenError,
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
});
