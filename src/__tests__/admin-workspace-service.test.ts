import { describe, expect, it } from 'vitest';
import { AdminService } from '@/application/admin/admin-service';
import { WorkspaceService } from '@/application/workspace/workspace-service';
import type { IAdminRepository } from '@/domain/admin/admin-repository';
import type {
  AdminAuditEntry,
  AdminUserRecord,
  ArchivedPortfolioRecord,
  SystemStatistics,
} from '@/domain/admin/types';
import { ConflictError, ValidationError } from '@/domain/errors';
import type {
  AssetTag,
  TaggedPortfolioAsset,
  WorkspaceNotification,
} from '@/domain/workspace/types';
import type { IWorkspaceRepository } from '@/domain/workspace/workspace-repository';
import { mapOracleError } from '@/infrastructure/oracle/oracle-errors';

class FakeAdminRepository implements IAdminRepository {
  lastActionFilter: string | null = null;

  async listUsers(): Promise<AdminUserRecord[]> {
    return [];
  }

  async setUserRole(): Promise<void> {}

  async setUserStatus(): Promise<void> {}

  async listFilteredAudit(
    _token: string,
    filter: { actorId?: string | null; action?: string | null; offset: number; limit: number }
  ): Promise<AdminAuditEntry[]> {
    this.lastActionFilter = filter.action ?? null;
    return [];
  }

  async listArchivedPortfolios(): Promise<ArchivedPortfolioRecord[]> {
    return [];
  }

  async restorePortfolio(): Promise<void> {}

  async deleteArchivedPortfolio(): Promise<void> {}

  async getStatistics(): Promise<SystemStatistics> {
    return {
      userCount: 1,
      activeUserCount: 1,
      activePortfolioCount: 0,
      archivedPortfolioCount: 0,
      transactionCount: 0,
      auditCount: 1,
    };
  }
}

class FakeWorkspaceRepository implements IWorkspaceRepository {
  lastSavedTagName: string | null = null;

  async listNotifications(): Promise<WorkspaceNotification[]> {
    return [];
  }

  async dismissNotification(): Promise<void> {}

  async dismissAllNotifications(): Promise<void> {}

  async listTags(): Promise<AssetTag[]> {
    return [];
  }

  async saveTag(_token: string, name: string): Promise<string> {
    this.lastSavedTagName = name;
    return '11111111111111111111111111111111';
  }

  async deleteTag(): Promise<void> {}

  async setAssetTag(): Promise<void> {}

  async listPortfolioTaggedAssets(): Promise<TaggedPortfolioAsset[]> {
    return [];
  }
}

const VALID_HEX = '0123456789ABCDEF0123456789ABCDEF';

describe('AdminService & WorkspaceService', () => {
  it('валидирует параметры ролей, статусов и пагинации аудита', async () => {
    const adminService = new AdminService(new FakeAdminRepository());

    await expect(adminService.setUserRole('adm', 'bad', 'Admin')).rejects.toBeInstanceOf(
      ValidationError
    );
    await expect(
      adminService.setUserStatus('adm', VALID_HEX, 'Pending' as 'Active')
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      adminService.listFilteredAudit('adm', { offset: -1, limit: 20 })
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      adminService.listFilteredAudit('adm', { offset: 0, limit: 101 })
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('валидирует теги и уведомления в WorkspaceService', async () => {
    const repo = new FakeWorkspaceRepository();
    const ws = new WorkspaceService(repo);

    const tagId = await ws.saveTag('tok', '  Дивиденды  ');
    expect(tagId).toBe('11111111111111111111111111111111');
    expect(repo.lastSavedTagName).toBe('Дивиденды');

    await expect(ws.saveTag('tok', '   ')).rejects.toBeInstanceOf(ValidationError);
    await expect(ws.listNotifications('tok', -1, 10)).rejects.toBeInstanceOf(ValidationError);
    await expect(ws.setAssetTag('tok', 'bad', VALID_HEX, true)).rejects.toBeInstanceOf(
      ValidationError
    );
  });

  it('корректно маппит ошибки Oracle 20500..20504 и 20603', () => {
    expect(mapOracleError({ errorNum: 20500, message: 'Unsupported role' })).toBeInstanceOf(
      ValidationError
    );
    expect(
      mapOracleError({ errorNum: 20501, message: 'Last active administrator must remain' })
    ).toBeInstanceOf(ConflictError);
    expect(
      mapOracleError({ errorNum: 20504, message: 'Archived portfolio required' })
    ).toBeInstanceOf(ConflictError);
    expect(mapOracleError({ errorNum: 20603, message: 'Tag name already exists' })).toBeInstanceOf(
      ConflictError
    );
  });
});
