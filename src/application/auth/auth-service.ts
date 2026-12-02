import type { IAuthRepository } from '@/domain/auth/auth-repository';
import type { AuthSession, LoginCredentials, RegisterCommand, UserRole } from '@/domain/auth/types';
import { AuthError, ValidationError } from '@/domain/errors';
import { loginSchema, registerSchema } from './auth-schemas';

// тонкий прикладной сервис: знает только интерфейс IAuthRepository, про oracle вообще не в курсе
export class AuthService {
  constructor(private readonly repository: IAuthRepository) {}

  async login(credentials: LoginCredentials): Promise<AuthSession> {
    const parsed = loginSchema.safeParse(credentials);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Некорректные данные входа.');
    }

    return this.repository.login({
      login: parsed.data.login.toLowerCase(),
      password: parsed.data.password,
    });
  }

  async register(command: RegisterCommand): Promise<{ userId: string }> {
    const parsed = registerSchema.safeParse(command);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? 'Некорректные данные регистрации.'
      );
    }

    return this.repository.register({
      login: parsed.data.login.toLowerCase(),
      password: parsed.data.password,
      displayName: parsed.data.displayName,
    });
  }

  async logout(token: string): Promise<void> {
    if (!token.trim()) return;
    await this.repository.logout(token);
  }

  async verifyActiveSession(session: AuthSession): Promise<AuthSession> {
    if (!session.token) {
      throw new AuthError('Токен сессии отсутствует.');
    }
    const role: UserRole = await this.repository.verifyRole(session.token);
    // берем актуальную роль с сервера на случай, если админ уже переназначил права
    if (role === session.identity.role) {
      return session;
    }
    return {
      ...session,
      identity: {
        ...session.identity,
        role,
      },
    };
  }
}
