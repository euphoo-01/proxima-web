import type { AssetTag, TaggedPortfolioAsset, WorkspaceNotification } from './types';

export interface IWorkspaceRepository {
  listNotifications(token: string, offset: number, limit: number): Promise<WorkspaceNotification[]>;
  dismissNotification(token: string, notificationId: string): Promise<void>;
  dismissAllNotifications(token: string): Promise<void>;
  listTags(token: string): Promise<AssetTag[]>;
  saveTag(token: string, name: string, tagId?: string | null): Promise<string>;
  deleteTag(token: string, tagId: string): Promise<void>;
  setAssetTag(token: string, assetId: string, tagId: string, enabled: boolean): Promise<void>;
  listPortfolioTaggedAssets(token: string, portfolioId: string): Promise<TaggedPortfolioAsset[]>;
}
