import type { AuthSession, LoginCredentials, RegisterCommand, UserRole } from './types';

// сначала контракт, потом oracle-реализация — чтобы легко подменять на мок в тестах
export interface IAuthRepository {
  register(command: RegisterCommand): Promise<{ userId: string }>;
  login(credentials: LoginCredentials): Promise<AuthSession>;
  logout(token: string): Promise<void>;
  verifyRole(token: string): Promise<UserRole>;
}
