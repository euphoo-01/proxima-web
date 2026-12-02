import type { UserRole } from '@/domain/auth/types';
import type {
  AccountStatus,
  AdminAuditEntry,
  AdminAuditFilter,
  AdminUserRecord,
  ArchivedPortfolioRecord,
  SystemStatistics,
} from './types';

export interface IAdminRepository {
  listUsers(token: string): Promise<AdminUserRecord[]>;
  setUserRole(token: string, userId: string, role: UserRole): Promise<void>;
  setUserStatus(token: string, userId: string, status: AccountStatus): Promise<void>;
  listFilteredAudit(token: string, filter: AdminAuditFilter): Promise<AdminAuditEntry[]>;
  listArchivedPortfolios(token: string): Promise<ArchivedPortfolioRecord[]>;
  restorePortfolio(token: string, portfolioId: string): Promise<void>;
  deleteArchivedPortfolio(token: string, portfolioId: string): Promise<void>;
  getStatistics(token: string): Promise<SystemStatistics>;
}
