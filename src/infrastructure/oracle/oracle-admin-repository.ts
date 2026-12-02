import oracledb from 'oracledb';
import type { IAdminRepository } from '@/domain/admin/admin-repository';
import type {
  AccountStatus,
  AdminAuditEntry,
  AdminAuditFilter,
  AdminUserRecord,
  ArchivedPortfolioRecord,
  SystemStatistics,
} from '@/domain/admin/types';
import type { UserRole } from '@/domain/auth/types';
import { hexToRaw, readCursorRows, readOracleClob, withOracleConnection } from './oracle-pool';

interface AdminUserRow {
  USER_ID: string;
  LOGIN: string;
  DISPLAY_NAME: string;
  ROLE: UserRole;
  ACCOUNT_STATUS: AccountStatus;
  FAILED_UNLOCK_ATTEMPTS: number;
  CREATED_AT: Date | string;
  UPDATED_AT: Date | string;
}

interface AdminAuditRow {
  AUDIT_ID: string;
  USER_ID: string | null;
  LOGIN: string | null;
  ACTION: string;
  TIMESTAMP: Date | string;
  METADATA_JSON: oracledb.Lob | string | null;
}

interface ArchivedPortfolioRow {
  PORTFOLIO_ID: string;
  OWNER_USER_ID: string;
  LOGIN: string;
  NAME: string;
  DESCRIPTION: string | null;
  CLIENT_LABEL: string | null;
  BASE_CURRENCY: string;
  UPDATED_AT: Date | string;
}

interface StatsRow {
  USER_COUNT: number;
  ACTIVE_USER_COUNT: number;
  ACTIVE_PORTFOLIO_COUNT: number;
  ARCHIVED_PORTFOLIO_COUNT: number;
  TRANSACTION_COUNT: number;
  AUDIT_COUNT: number;
}

interface CursorOutBinds<T> {
  p_result: oracledb.ResultSet<T>;
}

function formatIso(value: Date | string): string {
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

export class OracleAdminRepository implements IAdminRepository {
  async listUsers(token: string): Promise<AdminUserRecord[]> {
    return withOracleConnection(async (conn) => {
      const exec = await conn.execute<CursorOutBinds<AdminUserRow>>(
        `BEGIN
           proxima_owner.pkg_admin.list_users(
             p_token  => :p_token,
             p_result => :p_result
           );
         END;`,
        {
          p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_result: { dir: oracledb.BIND_OUT, type: oracledb.CURSOR },
        }
      );

      const rows = exec.outBinds?.p_result ? await readCursorRows(exec.outBinds.p_result) : [];
      return rows.map((row) => ({
        userId: row.USER_ID,
        login: row.LOGIN,
        displayName: row.DISPLAY_NAME,
        role: row.ROLE,
        accountStatus: row.ACCOUNT_STATUS,
        failedUnlockAttempts: Number(row.FAILED_UNLOCK_ATTEMPTS ?? 0),
        createdAt: formatIso(row.CREATED_AT),
        updatedAt: formatIso(row.UPDATED_AT),
      }));
    });
  }

  async setUserRole(token: string, userId: string, role: UserRole): Promise<void> {
    await withOracleConnection(
      async (conn) => {
        await conn.execute(
          `BEGIN
             proxima_owner.pkg_admin.set_role(
               p_token   => :p_token,
               p_user_id => :p_user_id,
               p_role    => :p_role
             );
           END;`,
          {
            p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_user_id: { val: hexToRaw(userId), dir: oracledb.BIND_IN, type: oracledb.BUFFER },
            p_role: { val: role, dir: oracledb.BIND_IN, type: oracledb.STRING },
          }
        );
      },
      { transactional: true }
    );
  }

  async setUserStatus(token: string, userId: string, status: AccountStatus): Promise<void> {
    await withOracleConnection(
      async (conn) => {
        await conn.execute(
          `BEGIN
             proxima_owner.pkg_admin.set_status(
               p_token   => :p_token,
               p_user_id => :p_user_id,
               p_status  => :p_status
             );
           END;`,
          {
            p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_user_id: { val: hexToRaw(userId), dir: oracledb.BIND_IN, type: oracledb.BUFFER },
            p_status: { val: status, dir: oracledb.BIND_IN, type: oracledb.STRING },
          }
        );
      },
      { transactional: true }
    );
  }

  async listFilteredAudit(token: string, filter: AdminAuditFilter): Promise<AdminAuditEntry[]> {
    return withOracleConnection(async (conn) => {
      const exec = await conn.execute<CursorOutBinds<AdminAuditRow>>(
        `BEGIN
           proxima_owner.pkg_admin.list_filtered_audit(
             p_token    => :p_token,
             p_actor_id => :p_actor_id,
             p_action   => :p_action,
             p_offset   => :p_offset,
             p_limit    => :p_limit,
             p_result   => :p_result
           );
         END;`,
        {
          p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_actor_id: {
            val: filter.actorId ? hexToRaw(filter.actorId) : null,
            dir: oracledb.BIND_IN,
            type: oracledb.BUFFER,
          },
          p_action: {
            val: filter.action && filter.action.trim() ? filter.action.trim() : null,
            dir: oracledb.BIND_IN,
            type: oracledb.STRING,
          },
          p_offset: { val: filter.offset, dir: oracledb.BIND_IN, type: oracledb.NUMBER },
          p_limit: { val: filter.limit, dir: oracledb.BIND_IN, type: oracledb.NUMBER },
          p_result: { dir: oracledb.BIND_OUT, type: oracledb.CURSOR },
        }
      );

      const rows = exec.outBinds?.p_result ? await readCursorRows(exec.outBinds.p_result) : [];
      const entries: AdminAuditEntry[] = [];
      for (const row of rows) {
        const meta = row.METADATA_JSON ? await readOracleClob(row.METADATA_JSON) : null;
        entries.push({
          auditId: row.AUDIT_ID,
          userId: row.USER_ID ?? null,
          login: row.LOGIN ?? null,
          action: row.ACTION,
          timestamp: formatIso(row.TIMESTAMP),
          metadataJson: meta && meta.trim() ? meta : null,
        });
      }
      return entries;
    });
  }

  async listArchivedPortfolios(token: string): Promise<ArchivedPortfolioRecord[]> {
    return withOracleConnection(async (conn) => {
      const exec = await conn.execute<CursorOutBinds<ArchivedPortfolioRow>>(
        `BEGIN
           proxima_owner.pkg_admin.list_archived_portfolios(
             p_token  => :p_token,
             p_result => :p_result
           );
         END;`,
        {
          p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_result: { dir: oracledb.BIND_OUT, type: oracledb.CURSOR },
        }
      );

      const rows = exec.outBinds?.p_result ? await readCursorRows(exec.outBinds.p_result) : [];
      return rows.map((row) => ({
        portfolioId: row.PORTFOLIO_ID,
        ownerUserId: row.OWNER_USER_ID,
        ownerLogin: row.LOGIN,
        name: row.NAME,
        description: row.DESCRIPTION ?? null,
        clientLabel: row.CLIENT_LABEL ?? null,
        baseCurrency: row.BASE_CURRENCY,
        updatedAt: formatIso(row.UPDATED_AT),
      }));
    });
  }

  async restorePortfolio(token: string, portfolioId: string): Promise<void> {
    await withOracleConnection(
      async (conn) => {
        await conn.execute(
          `BEGIN
             proxima_owner.pkg_admin.restore_portfolio(
               p_token => :p_token,
               p_id    => :p_id
             );
           END;`,
          {
            p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_id: { val: hexToRaw(portfolioId), dir: oracledb.BIND_IN, type: oracledb.BUFFER },
          }
        );
      },
      { transactional: true }
    );
  }

  async deleteArchivedPortfolio(token: string, portfolioId: string): Promise<void> {
    await withOracleConnection(
      async (conn) => {
        await conn.execute(
          `BEGIN
             proxima_owner.pkg_admin.delete_archived_portfolio(
               p_token => :p_token,
               p_id    => :p_id
             );
           END;`,
          {
            p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
            p_id: { val: hexToRaw(portfolioId), dir: oracledb.BIND_IN, type: oracledb.BUFFER },
          }
        );
      },
      { transactional: true }
    );
  }

  async getStatistics(token: string): Promise<SystemStatistics> {
    return withOracleConnection(async (conn) => {
      const exec = await conn.execute<CursorOutBinds<StatsRow>>(
        `BEGIN
           proxima_owner.pkg_admin.get_statistics(
             p_token  => :p_token,
             p_result => :p_result
           );
         END;`,
        {
          p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_result: { dir: oracledb.BIND_OUT, type: oracledb.CURSOR },
        }
      );

      const rows = exec.outBinds?.p_result ? await readCursorRows(exec.outBinds.p_result) : [];
      const row = rows[0];
      return {
        userCount: Number(row?.USER_COUNT ?? 0),
        activeUserCount: Number(row?.ACTIVE_USER_COUNT ?? 0),
        activePortfolioCount: Number(row?.ACTIVE_PORTFOLIO_COUNT ?? 0),
        archivedPortfolioCount: Number(row?.ARCHIVED_PORTFOLIO_COUNT ?? 0),
        transactionCount: Number(row?.TRANSACTION_COUNT ?? 0),
        auditCount: Number(row?.AUDIT_COUNT ?? 0),
      };
    });
  }
}
