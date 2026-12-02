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

// берём первую осмысленную строку без хвоста ORA-06512, чтобы не светить стектрейс pl/sql
function extractCleanOracleLine(message: string): string {
  const firstLine = message.split(/\r?\n/)[0] ?? message;
  return firstLine.replace(/^ORA-\d{5}:\s*/i, '').trim();
}

function mapCsvErrorMessage(rawMessage: string): DomainError {
  const clean = extractCleanOracleLine(rawMessage);
  if (clean.includes('Investor or consultant')) {
    return new ForbiddenError('Операция доступна только инвестору или финансовому консультанту.');
  }
  if (
    clean.includes('Portfolio unavailable') ||
    clean.includes('Batch unavailable') ||
    clean.includes('Row unavailable')
  ) {
    return new NotFoundError('Портфель, пакет CSV или строка недоступны.');
  }
  if (clean.includes('Batch already imported')) {
    return new ConflictError(
      'Этот пакет CSV уже импортирован — повторное применение и правка запрещены.',
      'CSV_BATCH_IMPORTED'
    );
  }
  if (clean.includes('Unsupported CSV header')) {
    return new ValidationError(
      'Неподдерживаемый заголовок CSV. Ожидается канонический 10-колоночный (или 8-колоночный) формат.'
    );
  }
  if (clean.includes('CSV row limit exceeded')) {
    return new ValidationError(
      'Превышен лимит импорта: не более 1000 строк данных в одном файле.'
    );
  }
  if (clean.includes('CSV must contain 1..262144 characters')) {
    return new ValidationError(
      'Файл CSV должен содержать от 1 до 262 144 символов и иметь непустое имя.'
    );
  }
  if (clean.includes('CSV contains no data rows') || clean.includes('Empty batch')) {
    return new ValidationError('В CSV-файле нет ни одной строки с операциями.');
  }
  if (clean.includes('Correct invalid rows before validation')) {
    return new ValidationError(
      'Сначала исправьте все строки с ошибками, затем повторите проверку пакета.'
    );
  }
  if (clean.includes('Export start date must not exceed end date')) {
    return new ValidationError('Дата начала периода экспорта не может быть позже даты окончания.');
  }
  if (clean.includes('CSV record exceeds 8000 characters')) {
    return new ValidationError('Длина одной логической записи CSV превышает 8000 символов.');
  }
  if (clean.includes('Invalid replacement row length')) {
    return new ValidationError('Заменяющая строка не должна быть пустой и длиннее 8000 символов.');
  }
  return new ValidationError(clean || 'Ошибка проверки CSV на стороне Oracle.');
}

function mapDuplicatesErrorMessage(rawMessage: string): ValidationError {
  const clean = extractCleanOracleLine(rawMessage);
  if (clean.includes('At least one group decision required')) {
    return new ValidationError('Выберите решение хотя бы для одной группы дубликатов.');
  }
  if (clean.includes('exceed 24-hour similarity window')) {
    return new ValidationError('Операции в группе выходят за 24-часовое окно сравнения.');
  }
  if (clean.includes('keep_transaction_id must belong to member_ids')) {
    return new ValidationError(
      'Выбранная сохраняемая операция должна входить в состав своей группы дубликатов.'
    );
  }
  if (clean.includes('identical instrument, currency, quantity and price')) {
    return new ValidationError(
      'Участники группы различаются по типу, инструменту, валюте, количеству или сумме.'
    );
  }
  return new ValidationError(clean || 'Некорректные параметры разбора дубликатов.');
}

// переводим ошибки конкретных строк import_rows без сырого ORA-префикса
export function formatCsvRowError(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const simPrefix = 'Batch history validation failed; offending row not isolated:';
  if (trimmed.startsWith(simPrefix)) {
    const inner = trimmed.slice(simPrefix.length).trim();
    const numMatch = inner.match(/^ORA-(\d{5})/i);
    if (numMatch) {
      const mapped = mapOracleError({ errorNum: Number(numMatch[1]), message: inner });
      return `Симуляция истории не пройдена (виновная строка пакета не изолирована): ${mapped.message}`;
    }
    return `Симуляция истории не пройдена: ${extractCleanOracleLine(inner)}`;
  }

  const clean = extractCleanOracleLine(trimmed);
  if (clean.includes('Expected ISO8601 timestamp with timezone')) {
    return 'Дата должна быть в формате ISO-8601 с часовым поясом (например, 2026-11-10T10:00:00Z).';
  }
  if (clean.includes('Operation timestamp must not be in the future')) {
    return 'Дата операции не может быть в будущем.';
  }
  if (clean.includes('Unknown currency')) {
    return 'Неизвестный трёхбуквенный код валюты.';
  }
  if (clean.includes('Invalid currency')) {
    return 'Некорректный код валюты (ожидаются 3 заглавные латинские буквы).';
  }
  if (clean.includes('Unknown ticker/currency')) {
    return 'Инструмент с такой парой тикера и валюты не найден в каталоге.';
  }
  if (clean.includes('Unsupported operation type')) {
    return 'Неподдерживаемый тип операции (допустимы Deposit, Withdrawal, Buy, Sell).';
  }
  if (clean.includes('Invalid decimal number')) {
    return 'Некорректное числовое значение (используйте точку без разделителей тысяч).';
  }
  if (clean.includes('Trade quantity and price must be positive')) {
    return 'Для сделки количество и цена должны быть строго больше нуля.';
  }
  if (clean.includes('Trade amount disagrees with quantity and price')) {
    return 'Поле amount расходится с произведением quantity × price.';
  }
  if (clean.includes('Cash requires empty ticker, zero quantity/price and amount column')) {
    return 'Для Deposit/Withdrawal нужны 10 колонок, пустой тикер, нулевые quantity/price и положительный amount.';
  }
  if (clean.includes('Invalid fee or operation order')) {
    return 'Комиссия должна быть ≥ 0, а operation_order — целым числом ≥ 0.';
  }
  if (clean.includes('Expected 8 or 10 CSV columns')) {
    return 'Ожидается 8 или 10 колонок CSV в записи.';
  }
  if (clean.includes('Unclosed quoted field')) {
    return 'Незакрытая двойная кавычка в записи CSV.';
  }
  return clean;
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

  if (num === 20302) {
    return new ForbiddenError('Недостаточно прав для выполнения операции.');
  }

  if (num === 20500) {
    return new ValidationError('Указана неподдерживаемая роль пользователя.');
  }

  if (num === 20501) {
    return new ConflictError(
      'Нельзя заблокировать или понизить роль последнего активного администратора.',
      'LAST_ADMIN_PROTECTED'
    );
  }

  if (num === 20502) {
    return new ValidationError('Указан неподдерживаемый статус учётной записи.');
  }

  if (num === 20503) {
    return new ValidationError(
      'Некорректные параметры пагинации журнала аудита (offset ≥ 0, limit 1..100).'
    );
  }

  if (num === 20504) {
    return new ConflictError(
      'Операция доступна только для архивного портфеля.',
      'ARCHIVED_PORTFOLIO_REQUIRED'
    );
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

  if (num === 20601) {
    if (message.includes('Resource unavailable')) {
      return new NotFoundError('Запрошенный ресурс недоступен или перенесён в архив.');
    }
    return new ConflictError(
      'Этот файл уже загружался или импортирован в выбранный портфель.',
      'CSV_FILE_ALREADY_EXISTS'
    );
  }

  if (num === 20602) {
    const clean = extractCleanOracleLine(message);
    if (clean.includes('Risk-free rate and currency must be supplied together')) {
      return new ValidationError('Безрисковую ставку и её валюту нужно указывать вместе.');
    }
    if (clean.includes('Invalid risk-free rate or currency') || clean.includes('Unknown risk-free currency')) {
      return new ValidationError('Укажите безрисковую ставку > -100% и допустимую 3-буквенную валюту.');
    }
    if (clean.includes('Invalid goal parameters')) {
      return new ValidationError(
        'Проверьте название цели (1–255 символов), целевую сумму (> 0), ежемесячное пополнение (≥ 0) и ожидаемую доходность (> -100%).'
      );
    }
    if (clean.includes('Unknown goal currency')) {
      return new ValidationError('Указанная валюта цели не найдена в справочнике.');
    }
    if (clean.includes('Capital must be nonnegative and months an integer from 0 to 1200')) {
      return new ValidationError(
        'Начальный капитал должен быть ≥ 0, а горизонт — целым числом от 0 до 1200 месяцев.'
      );
    }
    if (clean.includes('Projection exceeds supported numeric range')) {
      return new ValidationError(
        'Итоговая сумма прогноза выходит за поддерживаемый числовой диапазон — уменьшите горизонт или ставку доходности.'
      );
    }
    if (clean.includes('Invalid stored goal assumptions')) {
      return new ValidationError('Сохранённые допущения цели некорректны.');
    }
    return new ValidationError(clean || 'Некорректные параметры настроек или цели.');
  }

  if (num === 20603) {
    return new ConflictError('Тег с таким названием уже существует.', 'TAG_ALREADY_EXISTS');
  }

  if (num === 20600) {
    return mapCsvErrorMessage(message);
  }

  if (num === 20620) {
    return mapDuplicatesErrorMessage(message);
  }

  if (num === 20621) {
    return new ConflictError(
      'Конфликт решений в пересекающихся группах: одна операция одновременно оставлена и помечена на удаление.',
      'DUPLICATE_CONFLICT'
    );
  }

  if (num === 20622) {
    return new NotFoundError(
      'Одна из операций в группе дубликатов уже изменена или удалена. Обновите список групп.'
    );
  }

  if (num === 20700) {
    const clean = extractCleanOracleLine(message);
    if (clean.includes('Unsupported external market provider source')) {
      return new ValidationError('Неразрешённый источник рыночных котировок.');
    }
    if (clean.includes('Unsupported external exchange rate source')) {
      return new ValidationError('Неразрешённый источник курсов валют.');
    }
    if (clean.includes('Invalid catalog instrument parameters')) {
      return new ValidationError(
        'Некорректные параметры инструмента (допустимы категории Stock, ETF, Cryptocurrency).'
      );
    }
    if (clean.includes('Invalid OHLC prices') || clean.includes('Invalid bar open time or volume')) {
      return new ValidationError('Котировка не прошла проверку целостности OHLCV.');
    }
    return new ValidationError(clean || 'Некорректные параметры рыночного справочника Oracle.');
  }

  if (num === 20701) {
    return new NotFoundError('Инструмент не найден в каталоге.');
  }

  if (num === 20740) {
    return new ForbiddenError('Расчёт налогов доступен только инвестору или консультанту.');
  }

  if (num === 20741) {
    return new ValidationError('Укажите корректный налоговый год, профиль и режим налогообложения.');
  }

  if (num === 20742) {
    return new NotFoundError('Портфель недоступен для налогового расчёта или перенесён в архив.');
  }

  if (num === 20760) {
    return new ForbiddenError(
      'Запуск обучения и просмотр журнала ML-моделей доступны только администратору.'
    );
  }

  if (num === 20761) {
    const clean = extractCleanOracleLine(message);
    if (clean.includes('minimum 30 daily bars')) {
      return new ValidationError(
        'Для обучения ML-1 (прогноз цены) требуется минимум 30 дневных котировок по инструменту.'
      );
    }
    if (clean.includes('Cluster count k must be an integer between 2 and 8')) {
      return new ValidationError('Число кластеров k должно быть целым от 2 до 8.');
    }
    if (clean.includes('at least 20 daily bars for requested cluster count')) {
      return new ValidationError(
        'Недостаточно инструментов с историей ≥ 20 дневных баров для выбранного числа кластеров k.'
      );
    }
    if (clean.includes('Limit must be an integer between 1 and 200')) {
      return new ValidationError('Лимит записей журнала обучения должен быть от 1 до 200.');
    }
    return new ValidationError(clean || 'Некорректные параметры запуска Oracle Machine Learning.');
  }

  if (num === 20762) {
    return new NotFoundError('Инструмент не найден в каталоге.');
  }

  if (num === 20763) {
    return new DomainError(
      'Ошибка обучения модели Oracle Machine Learning. Подробности зафиксированы в журнале запусков.',
      'ML_TRAINING_ERROR',
      500
    );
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
