'use server';

import { revalidatePath } from 'next/cache';
import { requireActionSession } from '@/app/(workspace)/auth-guard';
import { container } from '@/composition/container';
import { DomainError } from '@/domain/errors';
import type { SaveUserSettingsCommand, UserSettings } from '@/domain/settings/types';
import type { AssetTag, TaggedPortfolioAsset, WorkspaceNotification } from '@/domain/workspace/types';

export async function saveUserSettingsAction(command: SaveUserSettingsCommand): Promise<{
  settings?: UserSettings | null;
  error?: string;
}> {
  try {
    const session = await requireActionSession();
    await container.settingsService.saveSettings(session.token, command);
    const settings = await container.settingsService.getSettings(session.token);
    revalidatePath('/settings');
    revalidatePath('/dashboard');
    return { settings };
  } catch (error) {
    if (error instanceof DomainError) {
      return { error: error.message };
    }
    return { error: 'Не удалось сохранить настройки пользователя.' };
  }
}

export async function saveTagAction(
  name: string,
  tagId?: string | null,
  portfolioId?: string | null
): Promise<{
  tags?: AssetTag[];
  assets?: TaggedPortfolioAsset[];
  error?: string;
}> {
  try {
    const session = await requireActionSession();
    await container.workspaceService.saveTag(session.token, name, tagId);
    const [tags, assets] = await Promise.all([
      container.workspaceService.listTags(session.token),
      portfolioId
        ? container.workspaceService.listPortfolioTaggedAssets(session.token, portfolioId)
        : Promise.resolve(undefined),
    ]);
    revalidatePath('/settings');
    revalidatePath('/dashboard');
    return { tags, assets };
  } catch (error) {
    if (error instanceof DomainError) {
      return { error: error.message };
    }
    return { error: 'Не удалось сохранить тег.' };
  }
}

export async function deleteTagAction(
  tagId: string,
  portfolioId?: string | null
): Promise<{
  tags?: AssetTag[];
  assets?: TaggedPortfolioAsset[];
  error?: string;
}> {
  try {
    const session = await requireActionSession();
    await container.workspaceService.deleteTag(session.token, tagId);
    const [tags, assets] = await Promise.all([
      container.workspaceService.listTags(session.token),
      portfolioId
        ? container.workspaceService.listPortfolioTaggedAssets(session.token, portfolioId)
        : Promise.resolve(undefined),
    ]);
    revalidatePath('/settings');
    revalidatePath('/dashboard');
    return { tags, assets };
  } catch (error) {
    if (error instanceof DomainError) {
      return { error: error.message };
    }
    return { error: 'Не удалось удалить тег.' };
  }
}

export async function toggleAssetTagAction(
  portfolioId: string,
  assetId: string,
  tagId: string,
  enabled: boolean
): Promise<{
  assets?: TaggedPortfolioAsset[];
  error?: string;
}> {
  try {
    const session = await requireActionSession();
    await container.workspaceService.setAssetTag(session.token, assetId, tagId, enabled);
    const assets = await container.workspaceService.listPortfolioTaggedAssets(
      session.token,
      portfolioId
    );
    revalidatePath('/settings');
    revalidatePath('/dashboard');
    return { assets };
  } catch (error) {
    if (error instanceof DomainError) {
      return { error: error.message };
    }
    return { error: 'Не удалось обновить теги актива.' };
  }
}

export async function dismissNotificationAction(notificationId: string): Promise<{
  notifications?: WorkspaceNotification[];
  error?: string;
}> {
  try {
    const session = await requireActionSession();
    await container.workspaceService.dismissNotification(session.token, notificationId);
    const notifications = await container.workspaceService.listNotifications(session.token, 0, 50);
    revalidatePath('/settings');
    return { notifications };
  } catch (error) {
    if (error instanceof DomainError) {
      return { error: error.message };
    }
    return { error: 'Не удалось скрыть уведомление.' };
  }
}

export async function dismissAllNotificationsAction(): Promise<{
  notifications?: WorkspaceNotification[];
  error?: string;
}> {
  try {
    const session = await requireActionSession();
    await container.workspaceService.dismissAllNotifications(session.token);
    revalidatePath('/settings');
    return { notifications: [] };
  } catch (error) {
    if (error instanceof DomainError) {
      return { error: error.message };
    }
    return { error: 'Не удалось очистить уведомления.' };
  }
}
