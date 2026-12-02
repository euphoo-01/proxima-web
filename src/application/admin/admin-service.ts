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
import { ValidationError } from '@/domain/errors';
import {
  adminAccountStatusSchema,
  adminAuditFilterSchema,
  adminPortfolioIdSchema,
  adminRoleSchema,
  adminUserIdSchema,
} from './admin-schemas';

export class AdminService {
  constructor(private readonly repository: IAdminRepository) {}

  async listUsers(token: string): Promise<AdminUserRecord[]> {
    return this.repository.listUsers(token);
  }

  async setUserRole(token: string, userId: string, role: UserRole): Promise<void> {
    const parsedId = adminUserIdSchema.safeParse(userId);
    if (!parsedId.success) {
      throw new ValidationError(parsedId.error.issues[0]?.message ?? 'Некорректный ID пользователя.');
    }
    const parsedRole = adminRoleSchema.safeParse(role);
    if (!parsedRole.success) {
      throw new ValidationError('Недопустимая роль пользователя.');
    }
    await this.repository.setUserRole(token, parsedId.data, parsedRole.data);
  }

  async setUserStatus(token: string, userId: string, status: AccountStatus): Promise<void> {
    const parsedId = adminUserIdSchema.safeParse(userId);
    if (!parsedId.success) {
      throw new ValidationError(parsedId.error.issues[0]?.message ?? 'Некорректный ID пользователя.');
    }
    const parsedStatus = adminAccountStatusSchema.safeParse(status);
    if (!parsedStatus.success) {
      throw new ValidationError('Недопустимый статус учётной записи.');
    }
    await this.repository.setUserStatus(token, parsedId.data, parsedStatus.data);
  }

  async listFilteredAudit(token: string, filter: AdminAuditFilter): Promise<AdminAuditEntry[]> {
    const parsed = adminAuditFilterSchema.safeParse(filter);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? 'Некорректные параметры фильтрации журнала аудита.'
      );
    }
    return this.repository.listFilteredAudit(token, parsed.data);
  }

  async listArchivedPortfolios(token: string): Promise<ArchivedPortfolioRecord[]> {
    return this.repository.listArchivedPortfolios(token);
  }

  async restorePortfolio(token: string, portfolioId: string): Promise<void> {
    const parsedId = adminPortfolioIdSchema.safeParse(portfolioId);
    if (!parsedId.success) {
      throw new ValidationError(parsedId.error.issues[0]?.message ?? 'Некорректный ID портфеля.');
    }
    await this.repository.restorePortfolio(token, parsedId.data);
  }

  async deleteArchivedPortfolio(token: string, portfolioId: string): Promise<void> {
    const parsedId = adminPortfolioIdSchema.safeParse(portfolioId);
    if (!parsedId.success) {
      throw new ValidationError(parsedId.error.issues[0]?.message ?? 'Некорректный ID портфеля.');
    }
    await this.repository.deleteArchivedPortfolio(token, parsedId.data);
  }

  async getStatistics(token: string): Promise<SystemStatistics> {
    return this.repository.getStatistics(token);
  }
}
