import {
  AuthError,
  ConflictError,
  DatabaseUnavailableError,
  DomainError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '@/domain/errors';

interface OracleLikeError {
  errorNum?: number;
  code?: string;
  message?: string;
}

// переводим суровые коды ora-/njs- в внятные доменные ошибки без утечки потрохов бд на фронт
export function mapOracleError(error: unknown): DomainError {
  if (error instanceof DomainError) {
    return error;
  }

  const ora = (typeof error === 'object' && error !== null ? error : {}) as OracleLikeError;
  const num = ora.errorNum;
  const code = ora.code ?? '';
  const message = ora.message ?? '';

  if (num === 20300 || num === 20201) {
    return new ValidationError(
      'Проверьте логин (3–64 латинских символа, цифры или _.-), имя и пароль (12–128 символов).'
    );
  }

  if (num === 20301) {
    if (message.includes('Authentication required')) {
      return new AuthError('Сессия истекла или была отозвана. Войдите снова.');
    }
    return new AuthError('Неверный логин или пароль, либо учётная запись заблокирована.');
  }

  if (num === 20302 || num === 20500 || num === 20501) {
    return new ForbiddenError('Недостаточно прав для выполнения операции.');
  }

  if (num === 1) {
    return new ConflictError('Запись с такими ключевыми параметрами уже существует.');
  }

  if (num === 1403) {
    return new NotFoundError('Запрошенный ресурс не найден.');
  }

  if (
    code.startsWith('NJS-') ||
    code === 'ECONNREFUSED' ||
    code === 'ETIMEDOUT' ||
    num === 12170 ||
    num === 12514 ||
    num === 12541 ||
    num === 50000
  ) {
    return new DatabaseUnavailableError(
      'База данных Oracle сейчас недоступна. Проверьте, запущен ли контейнер и параметры подключения.'
    );
  }

  return new DomainError('Ошибка при обращении к Oracle Database.', 'ORACLE_ERROR', 500);
}
