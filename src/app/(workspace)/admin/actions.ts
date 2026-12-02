'use server';

import { revalidatePath } from 'next/cache';
import { requireActionSession } from '@/app/(workspace)/auth-guard';
import { container } from '@/composition/container';
import type {
  AccountStatus,
  AdminAuditEntry,
  AdminAuditFilter,
  AdminUserRecord,
  ArchivedPortfolioRecord,
  SystemStatistics,
} from '@/domain/admin/types';
import type { UserRole } from '@/domain/auth/types';
import { DomainError } from '@/domain/errors';
import type { MlInstrumentReadiness, MlTrainingRun } from '@/domain/ml/types';

async function requireAdminSession() {
  const session = await requireActionSession();
  if (session.identity.role !== 'Admin') {
    throw new DomainError('Операция доступна только администратору.', 'FORBIDDEN', 403);
  }
  return session;
}

export async function setUserRoleAction(
  userId: string,
  role: UserRole
): Promise<{
  users?: AdminUserRecord[];
  stats?: SystemStatistics;
  error?: string;
}> {
  try {
    const session = await requireAdminSession();
    await container.adminService.setUserRole(session.token, userId, role);
    const [users, stats] = await Promise.all([
      container.adminService.listUsers(session.token),
      container.adminService.getStatistics(session.token),
    ]);
    revalidatePath('/admin');
    return { users, stats };
  } catch (error) {
    if (error instanceof DomainError) {
      return { error: error.message };
    }
    return { error: 'Не удалось изменить роль пользователя.' };
  }
}

export async function setUserStatusAction(
  userId: string,
  status: AccountStatus
): Promise<{
  users?: AdminUserRecord[];
  stats?: SystemStatistics;
  error?: string;
}> {
  try {
    const session = await requireAdminSession();
    await container.adminService.setUserStatus(session.token, userId, status);
    const [users, stats] = await Promise.all([
      container.adminService.listUsers(session.token),
      container.adminService.getStatistics(session.token),
    ]);
    revalidatePath('/admin');
    return { users, stats };
  } catch (error) {
    if (error instanceof DomainError) {
      return { error: error.message };
    }
    return { error: 'Не удалось изменить статус учётной записи.' };
  }
}

export async function loadAuditLogAction(filter: AdminAuditFilter): Promise<{
  entries?: AdminAuditEntry[];
  error?: string;
}> {
  try {
    const session = await requireAdminSession();
    const entries = await container.adminService.listFilteredAudit(session.token, filter);
    return { entries };
  } catch (error) {
    if (error instanceof DomainError) {
      return { error: error.message };
    }
    return { error: 'Не удалось загрузить журнал аудита.' };
  }
}

export async function restoreArchivedPortfolioAction(portfolioId: string): Promise<{
  archivedPortfolios?: ArchivedPortfolioRecord[];
  stats?: SystemStatistics;
  error?: string;
}> {
  try {
    const session = await requireAdminSession();
    await container.adminService.restorePortfolio(session.token, portfolioId);
    const [archivedPortfolios, stats] = await Promise.all([
      container.adminService.listArchivedPortfolios(session.token),
      container.adminService.getStatistics(session.token),
    ]);
    revalidatePath('/admin');
    return { archivedPortfolios, stats };
  } catch (error) {
    if (error instanceof DomainError) {
      return { error: error.message };
    }
    return { error: 'Не удалось восстановить портфель из архива.' };
  }
}

export async function deleteArchivedPortfolioAction(portfolioId: string): Promise<{
  archivedPortfolios?: ArchivedPortfolioRecord[];
  stats?: SystemStatistics;
  error?: string;
}> {
  try {
    const session = await requireAdminSession();
    await container.adminService.deleteArchivedPortfolio(session.token, portfolioId);
    const [archivedPortfolios, stats] = await Promise.all([
      container.adminService.listArchivedPortfolios(session.token),
      container.adminService.getStatistics(session.token),
    ]);
    revalidatePath('/admin');
    return { archivedPortfolios, stats };
  } catch (error) {
    if (error instanceof DomainError) {
      return { error: error.message };
    }
    return { error: 'Не удалось окончательно удалить архивный портфель.' };
  }
}

export async function trainPriceForecastAction(instrumentId: string): Promise<{
  runId?: string;
  readiness?: MlInstrumentReadiness[];
  runs?: MlTrainingRun[];
  error?: string;
}> {
  try {
    const session = await requireActionSession();
    if (session.identity.role !== 'Admin') {
      return { error: 'Обучение ML-моделей доступно только администратору.' };
    }
    const runId = await container.mlService.trainPriceForecast(session.token, instrumentId);
    const [readiness, runs] = await Promise.all([
      container.mlService.listInstrumentReadiness(session.token),
      container.mlService.listTrainingRuns(session.token, 30),
    ]);
    revalidatePath('/admin');
    revalidatePath('/ml');
    return { runId, readiness, runs };
  } catch (error) {
    if (error instanceof DomainError) {
      return { error: error.message };
    }
    return { error: 'Не удалось обучить модель прогноза цены в Oracle ML.' };
  }
}

export async function trainAssetClusteringAction(k: number): Promise<{
  runId?: string;
  readiness?: MlInstrumentReadiness[];
  runs?: MlTrainingRun[];
  error?: string;
}> {
  try {
    const session = await requireActionSession();
    if (session.identity.role !== 'Admin') {
      return { error: 'Обучение ML-моделей доступно только администратору.' };
    }
    const runId = await container.mlService.trainAssetClustering(session.token, k);
    const [readiness, runs] = await Promise.all([
      container.mlService.listInstrumentReadiness(session.token),
      container.mlService.listTrainingRuns(session.token, 30),
    ]);
    revalidatePath('/admin');
    revalidatePath('/ml');
    return { runId, readiness, runs };
  } catch (error) {
    if (error instanceof DomainError) {
      return { error: error.message };
    }
    return { error: 'Не удалось обучить кластеризацию активов в Oracle ML.' };
  }
}
