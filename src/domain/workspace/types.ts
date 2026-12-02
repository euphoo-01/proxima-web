export type NotificationSeverity = 'Info' | 'Success' | 'Warning' | 'Error';

export interface WorkspaceNotification {
  notificationId: string;
  title: string;
  message: string;
  source: string;
  severity: NotificationSeverity;
  createdAtUtc: string;
}

export interface AssetTag {
  tagId: string;
  name: string;
}

export interface TaggedPortfolioAsset {
  assetId: string;
  ticker: string;
  name: string;
  instrumentType: string;
  currency: string;
  quantity: number;
  tags: string[];
}
