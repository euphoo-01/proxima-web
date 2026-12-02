import { ValidationError } from '@/domain/errors';
import type { AssetTag, TaggedPortfolioAsset, WorkspaceNotification } from '@/domain/workspace/types';
import type { IWorkspaceRepository } from '@/domain/workspace/workspace-repository';
import {
  notificationsPageSchema,
  tagNameSchema,
  workspaceHexIdSchema,
} from './workspace-schemas';

export class WorkspaceService {
  constructor(private readonly repository: IWorkspaceRepository) {}

  async listNotifications(
    token: string,
    offset = 0,
    limit = 50
  ): Promise<WorkspaceNotification[]> {
    const parsed = notificationsPageSchema.safeParse({ offset, limit });
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? 'Некорректные параметры пагинации уведомлений.'
      );
    }
    return this.repository.listNotifications(token, parsed.data.offset, parsed.data.limit);
  }

  async dismissNotification(token: string, notificationId: string): Promise<void> {
    const parsedId = workspaceHexIdSchema.safeParse(notificationId);
    if (!parsedId.success) {
      throw new ValidationError(parsedId.error.issues[0]?.message ?? 'Некорректный ID уведомления.');
    }
    await this.repository.dismissNotification(token, parsedId.data);
  }

  async dismissAllNotifications(token: string): Promise<void> {
    await this.repository.dismissAllNotifications(token);
  }

  async listTags(token: string): Promise<AssetTag[]> {
    return this.repository.listTags(token);
  }

  async saveTag(token: string, name: string, tagId?: string | null): Promise<string> {
    const parsedName = tagNameSchema.safeParse(name);
    if (!parsedName.success) {
      throw new ValidationError(parsedName.error.issues[0]?.message ?? 'Некорректное имя тега.');
    }
    let normalizedTagId: string | null = null;
    if (tagId) {
      const parsedId = workspaceHexIdSchema.safeParse(tagId);
      if (!parsedId.success) {
        throw new ValidationError(parsedId.error.issues[0]?.message ?? 'Некорректный ID тега.');
      }
      normalizedTagId = parsedId.data;
    }
    return this.repository.saveTag(token, parsedName.data, normalizedTagId);
  }

  async deleteTag(token: string, tagId: string): Promise<void> {
    const parsedId = workspaceHexIdSchema.safeParse(tagId);
    if (!parsedId.success) {
      throw new ValidationError(parsedId.error.issues[0]?.message ?? 'Некорректный ID тега.');
    }
    await this.repository.deleteTag(token, parsedId.data);
  }

  async setAssetTag(
    token: string,
    assetId: string,
    tagId: string,
    enabled: boolean
  ): Promise<void> {
    const parsedAsset = workspaceHexIdSchema.safeParse(assetId);
    const parsedTag = workspaceHexIdSchema.safeParse(tagId);
    if (!parsedAsset.success || !parsedTag.success) {
      throw new ValidationError('Некорректный идентификатор актива или тега.');
    }
    await this.repository.setAssetTag(token, parsedAsset.data, parsedTag.data, enabled);
  }

  async listPortfolioTaggedAssets(
    token: string,
    portfolioId: string
  ): Promise<TaggedPortfolioAsset[]> {
    const parsedId = workspaceHexIdSchema.safeParse(portfolioId);
    if (!parsedId.success) {
      throw new ValidationError(parsedId.error.issues[0]?.message ?? 'Некорректный ID портфеля.');
    }
    return this.repository.listPortfolioTaggedAssets(token, parsedId.data);
  }
}
