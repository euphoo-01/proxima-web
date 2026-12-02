import { ValidationError } from '@/domain/errors';
import type { IMlRepository } from '@/domain/ml/ml-repository';
import type {
  MlClusteringSnapshot,
  MlForecastSummary,
  MlInstrumentReadiness,
  MlPriceForecastDetail,
  MlTrainingRun,
} from '@/domain/ml/types';
import {
  listRunsLimitSchema,
  mlInstrumentIdSchema,
  trainClusteringSchema,
} from './ml-schemas';

export class MlService {
  constructor(private readonly repository: IMlRepository) {}

  async listInstrumentReadiness(token: string): Promise<MlInstrumentReadiness[]> {
    return this.repository.listInstrumentReadiness(token);
  }

  async listTrainingRuns(token: string, limit = 30): Promise<MlTrainingRun[]> {
    const parsedLimit = listRunsLimitSchema.safeParse(limit);
    if (!parsedLimit.success) {
      throw new ValidationError(parsedLimit.error.issues[0]?.message ?? 'Некорректный лимит.');
    }
    return this.repository.listTrainingRuns(token, parsedLimit.data);
  }

  async trainPriceForecast(token: string, instrumentId: string): Promise<string> {
    const parsedId = mlInstrumentIdSchema.safeParse(instrumentId);
    if (!parsedId.success) {
      throw new ValidationError(parsedId.error.issues[0]?.message ?? 'Некорректный ID инструмента.');
    }
    return this.repository.trainPriceForecast(token, parsedId.data);
  }

  async trainAssetClustering(token: string, k = 3): Promise<string> {
    const parsed = trainClusteringSchema.safeParse({ k });
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? 'Некорректное число кластеров k.'
      );
    }
    return this.repository.trainAssetClustering(token, parsed.data.k);
  }

  async listLatestForecasts(token: string): Promise<MlForecastSummary[]> {
    return this.repository.listLatestForecasts(token);
  }

  async getInstrumentForecast(
    token: string,
    instrumentId: string
  ): Promise<MlPriceForecastDetail> {
    const parsedId = mlInstrumentIdSchema.safeParse(instrumentId);
    if (!parsedId.success) {
      throw new ValidationError(parsedId.error.issues[0]?.message ?? 'Некорректный ID инструмента.');
    }
    return this.repository.getInstrumentForecast(token, parsedId.data);
  }

  async getLatestClustering(token: string): Promise<MlClusteringSnapshot> {
    return this.repository.getLatestClustering(token);
  }
}
