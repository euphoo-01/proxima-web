'use server';

import { revalidatePath } from 'next/cache';
import { requireActionSession } from '@/app/(workspace)/auth-guard';
import { container } from '@/composition/container';
import { DomainError } from '@/domain/errors';
import type { MlInstrumentReadiness, MlTrainingRun } from '@/domain/ml/types';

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
