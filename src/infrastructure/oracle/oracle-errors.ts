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

// вытаскиваем [дата / порядок] из ошибки oracle replay, чтобы пользователь видел конкретный шаг
function extractBracketStep(message: string): string | null {
  const match = message.match(/\[([^\]]+)\]/);
  return match ? match[1] : null;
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

  if (num === 20400 || num === 20720 || num === 20100 || num === 20101) {
    return new ForbiddenError('Операция доступна только инвестору или финансовому консультанту.');
  }

  if (num === 20402) {
    return new ForbiddenError('Клиентская метка разрешена только финансовому консультанту.');
  }

  if (num === 20102 || num === 20401 || num === 20722) {
    return new NotFoundError('Портфель недоступен или перенесён в архив.');
  }

  if (num === 20408) {
    return new ConflictError(
      'У портфеля неполная история начальных позиций: операции и пересчёт FIFO заблокированы до восстановления истории.'
    );
  }

  if (num === 20108) {
    const step = extractBracketStep(message);
    return new ValidationError(
      step
        ? `Недостаточно актива в истории на шаге [${step}]. Изменение отклонено атомарно.`
        : 'Недостаточно актива в истории операций. Изменение отклонено атомарно.'
    );
  }

  if (num === 20109) {
    const step = extractBracketStep(message);
    return new ValidationError(
      step
        ? `Недостаточно денежных средств на шаге [${step}]. Операция отклонена атомарно.`
        : 'Недостаточно денежных средств для проведения операции. Изменение отклонено атомарно.'
    );
  }

  if (num === 20103) {
    return new ValidationError(
      'Дубликат даты и порядка операции (или некорректный номер порядка). Укажите другой порядковый номер внутри даты.'
    );
  }

  if (num === 20104) {
    return new ValidationError(
      'Операция не поддерживается: отдельные ноги валютного обмена нельзя редактировать или удалять.'
    );
  }

  if (
    num === 20403 ||
    num === 20404 ||
    num === 20405 ||
    num === 20406 ||
    num === 20407 ||
    num === 20409 ||
    num === 20105 ||
    num === 20106 ||
    num === 20107 ||
    num === 20110 ||
    num === 20111 ||
    num === 20112 ||
    num === 20113 ||
    num === 20721
  ) {
    if (num === 20403 || num === 20110) {
      return new ValidationError('Укажите корректное название портфеля.');
    }
    if (num === 20404) {
      return new ValidationError('Указанная валюта не найдена в справочнике.');
    }
    if (num === 20405) {
      return new ValidationError('Превышена допустимая длина текстового поля портфеля.');
    }
    if (num === 20406) {
      return new ValidationError('Укажите положительную сумму и дату не из будущего.');
    }
    if (num === 20407 || num === 20106) {
      return new ValidationError(
        'Проверьте дату (не в будущем), положительные количество/цену и неотрицательную комиссию.'
      );
    }
    if (num === 20409) {
      return new ValidationError(
        'Для обмена нужны две разные валюты, дата не из будущего, положительные суммы списания/зачисления и комиссия ≥ 0.'
      );
    }
    if (num === 20113) {
      return new NotFoundError('Операция больше не существует в журнале.');
    }
    if (num === 20721) {
      return new ValidationError('Укажите корректную дату оценки (не в будущем).');
    }
    return new ValidationError('Параметры операции не прошли серверную проверку в Oracle.');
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
