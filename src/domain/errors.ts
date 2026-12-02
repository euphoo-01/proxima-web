// базовые доменные ошибки, чтобы контроллеры и ui не гадали по кодам oracle
export class DomainError extends Error {
  readonly code: string;
  readonly statusCode: number;

  constructor(message: string, code: string, statusCode: number) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.statusCode = statusCode;
  }
}

export class ValidationError extends DomainError {
  constructor(message: string, code = 'VALIDATION_ERROR') {
    super(message, code, 400);
  }
}

export class AuthError extends DomainError {
  constructor(message: string, code = 'AUTH_ERROR') {
    super(message, code, 401);
  }
}

export class ForbiddenError extends DomainError {
  constructor(message: string, code = 'FORBIDDEN') {
    super(message, code, 403);
  }
}

export class NotFoundError extends DomainError {
  constructor(message: string, code = 'NOT_FOUND') {
    super(message, code, 404);
  }
}

export class ConflictError extends DomainError {
  constructor(message: string, code = 'CONFLICT') {
    super(message, code, 409);
  }
}

export class DatabaseUnavailableError extends DomainError {
  constructor(message: string, code = 'DB_UNAVAILABLE') {
    super(message, code, 503);
  }
}
