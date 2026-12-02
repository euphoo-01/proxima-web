import { describe, expect, it } from 'vitest';
import { AuthService } from '@/application/auth/auth-service';
import type { IAuthRepository } from '@/domain/auth/auth-repository';
import type { AuthSession, LoginCredentials, RegisterCommand, UserRole } from '@/domain/auth/types';
import { AuthError, ValidationError } from '@/domain/errors';

class FakeAuthRepository implements IAuthRepository {
  readonly registered: RegisterCommand[] = [];
  readonly loggedOutTokens: string[] = [];
  roleOverride: UserRole = 'PrivateInvestor';
  revokedTokens = new Set<string>();

  async register(command: RegisterCommand): Promise<{ userId: string }> {
    this.registered.push(command);
    return { userId: '00112233445566778899AABBCCDDEEFF' };
  }

  async login(credentials: LoginCredentials): Promise<AuthSession> {
    return {
      token: 'AB'.repeat(32),
      identity: {
        userId: '00112233445566778899AABBCCDDEEFF',
        login: credentials.login,
        displayName: 'Тестовый Пользователь',
        role: this.roleOverride,
      },
    };
  }

  async logout(token: string): Promise<void> {
    this.loggedOutTokens.push(token);
    this.revokedTokens.add(token);
  }

  async verifyRole(token: string): Promise<UserRole> {
    if (this.revokedTokens.has(token)) {
      throw new AuthError('Сессия отозвана.');
    }
    return this.roleOverride;
  }
}

describe('AuthService (через интерфейс IAuthRepository)', () => {
  it('нормализует логин в нижний регистр при регистрации и входе', async () => {
    const repo = new FakeAuthRepository();
    const service = new AuthService(repo);

    await service.register({
      login: '  Ivan_Investor  ',
      password: 'StrongPassword123',
      displayName: 'Иван Инвестор',
    });

    expect(repo.registered).toHaveLength(1);
    expect(repo.registered[0]?.login).toBe('ivan_investor');

    const session = await service.login({
      login: 'Ivan_Investor',
      password: 'StrongPassword123',
    });
    expect(session.identity.login).toBe('ivan_investor');
  });

  it('отклоняет короткий пароль до обращения к репозиторию', async () => {
    const repo = new FakeAuthRepository();
    const service = new AuthService(repo);

    await expect(
      service.register({
        login: 'valid_login',
        password: 'short',
        displayName: 'Имя',
      })
    ).rejects.toBeInstanceOf(ValidationError);

    expect(repo.registered).toHaveLength(0);
  });

  it('обновляет роль, если администратор сменил права активной сессии', async () => {
    const repo = new FakeAuthRepository();
    const service = new AuthService(repo);
    const session = await service.login({
      login: 'consultant',
      password: 'StrongPassword123',
    });

    repo.roleOverride = 'FinancialConsultant';
    const verified = await service.verifyActiveSession(session);
    expect(verified.identity.role).toBe('FinancialConsultant');
  });

  it('бросает AuthError при отзыве токена', async () => {
    const repo = new FakeAuthRepository();
    const service = new AuthService(repo);
    const session = await service.login({
      login: 'investor',
      password: 'StrongPassword123',
    });

    await service.logout(session.token);
    await expect(service.verifyActiveSession(session)).rejects.toBeInstanceOf(AuthError);
  });
});
