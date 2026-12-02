import oracledb from 'oracledb';
import type { IAuthRepository } from '@/domain/auth/auth-repository';
import {
  isUserRole,
  type AuthSession,
  type LoginCredentials,
  type RegisterCommand,
  type UserRole,
} from '@/domain/auth/types';
import { AuthError } from '@/domain/errors';
import { rawToHex, withOracleConnection } from './oracle-pool';

interface LoginOutBinds {
  p_token: string | null;
  p_user_id: Buffer | null;
  p_role: string | null;
  p_canonical_login: string | null;
  p_display_name: string | null;
}

interface RegisterOutBinds {
  p_user_id: Buffer | null;
}

interface VerifyRoleOutBinds {
  p_role: string | null;
}

// дергаем процедуры pkg_auth под proxima_app, напрямую к users и auth_sessions лезть нельзя
export class OracleAuthRepository implements IAuthRepository {
  async register(command: RegisterCommand): Promise<{ userId: string }> {
    return withOracleConnection(async (conn) => {
      const result = await conn.execute<RegisterOutBinds>(
        `BEGIN
           proxima_owner.pkg_auth.register_user(
             p_login        => :p_login,
             p_password     => :p_password,
             p_display_name => :p_display_name,
             p_user_id      => :p_user_id
           );
         END;`,
        {
          p_login: { val: command.login, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_password: { val: command.password, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_display_name: {
            val: command.displayName,
            dir: oracledb.BIND_IN,
            type: oracledb.STRING,
          },
          p_user_id: { dir: oracledb.BIND_OUT, type: oracledb.BUFFER, maxSize: 16 },
        }
      );

      return { userId: rawToHex(result.outBinds?.p_user_id) };
    });
  }

  async login(credentials: LoginCredentials): Promise<AuthSession> {
    return withOracleConnection(async (conn) => {
      // используем 7-параметровую перегрузку, она сразу отдает канонический логин и display_name
      const result = await conn.execute<LoginOutBinds>(
        `BEGIN
           proxima_owner.pkg_auth.login(
             p_login           => :p_login,
             p_password        => :p_password,
             p_token           => :p_token,
             p_user_id         => :p_user_id,
             p_role            => :p_role,
             p_canonical_login => :p_canonical_login,
             p_display_name    => :p_display_name
           );
         END;`,
        {
          p_login: { val: credentials.login, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_password: { val: credentials.password, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_token: { dir: oracledb.BIND_OUT, type: oracledb.STRING, maxSize: 128 },
          p_user_id: { dir: oracledb.BIND_OUT, type: oracledb.BUFFER, maxSize: 16 },
          p_role: { dir: oracledb.BIND_OUT, type: oracledb.STRING, maxSize: 64 },
          p_canonical_login: { dir: oracledb.BIND_OUT, type: oracledb.STRING, maxSize: 128 },
          p_display_name: { dir: oracledb.BIND_OUT, type: oracledb.STRING, maxSize: 256 },
        }
      );

      const binds = result.outBinds;
      if (!binds?.p_token || !binds.p_role || !isUserRole(binds.p_role)) {
        throw new AuthError('Oracle вернул некорректные параметры сессии.');
      }

      return {
        token: binds.p_token,
        identity: {
          userId: rawToHex(binds.p_user_id),
          login: binds.p_canonical_login ?? credentials.login.trim().toLowerCase(),
          displayName: binds.p_display_name ?? credentials.login.trim(),
          role: binds.p_role,
        },
      };
    });
  }

  async logout(token: string): Promise<void> {
    await withOracleConnection(async (conn) => {
      await conn.execute(
        `BEGIN proxima_owner.pkg_auth.logout(p_token => :p_token); END;`,
        { p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING } }
      );
    });
  }

  async verifyRole(token: string): Promise<UserRole> {
    return withOracleConnection(async (conn) => {
      const result = await conn.execute<VerifyRoleOutBinds>(
        `BEGIN :p_role := proxima_owner.pkg_auth.user_role(p_token => :p_token); END;`,
        {
          p_role: { dir: oracledb.BIND_OUT, type: oracledb.STRING, maxSize: 64 },
          p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
        }
      );

      const role = result.outBinds?.p_role ?? '';
      if (!isUserRole(role)) {
        throw new AuthError('Роль сессии не подтверждена.');
      }
      return role;
    });
  }
}
