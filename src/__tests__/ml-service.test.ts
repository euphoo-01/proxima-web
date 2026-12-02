import { describe, expect, it } from 'vitest';
import { MlService } from '@/application/ml/ml-service';
import {
  DomainError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '@/domain/errors';
import type { IMlRepository } from '@/domain/ml/ml-repository';
import type {
  MlClusteringSnapshot,
  MlForecastSummary,
  MlInstrumentReadiness,
  MlPriceForecastDetail,
  MlTrainingRun,
} from '@/domain/ml/types';
import { mapOracleError } from '@/infrastructure/oracle/oracle-errors';

class FakeMlRepository implements IMlRepository {
  lastTrainedInstrumentId: string | null = null;
  lastClusterK: number | null = null;
  lastLimit: number | null = null;

  async listInstrumentReadiness(): Promise<MlInstrumentReadiness[]> {
    return [];
  }

  async listTrainingRuns(_token: string, limit?: number): Promise<MlTrainingRun[]> {
    this.lastLimit = limit ?? null;
    return [];
  }

  async trainPriceForecast(_token: string, instrumentId: string): Promise<string> {
    this.lastTrainedInstrumentId = instrumentId;
    return 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
  }

  async trainAssetClustering(_token: string, k: number): Promise<string> {
    this.lastClusterK = k;
    return 'CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC';
  }

  async listLatestForecasts(): Promise<MlForecastSummary[]> {
    return [];
  }

  async getInstrumentForecast(_token: string, instrumentId: string): Promise<MlPriceForecastDetail> {
    return {
      status: 'NOT_TRAINED',
      instrument: {
        instrumentId,
        ticker: 'AAPL',
        name: 'Apple Inc.',
        instrumentType: 'Stock',
        currency: 'USD',
      },
      run: null,
      history: [],
      forecast: [],
    };
  }

  async getLatestClustering(): Promise<MlClusteringSnapshot> {
    return {
      status: 'NOT_TRAINED',
      run: null,
      clusters: [],
      members: [],
    };
  }
}

const VALID_ID = '0123456789ABCDEF0123456789ABCDEF';

describe('MlService', () => {
  it('нормализует hex ID и валидирует k и limit перед вызовом репозитория', async () => {
    const repo = new FakeMlRepository();
    const service = new MlService(repo);

    const fcRun = await service.trainPriceForecast('adm', VALID_ID.toLowerCase());
    expect(fcRun).toBe('BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB');
    expect(repo.lastTrainedInstrumentId).toBe(VALID_ID);

    const clRun = await service.trainAssetClustering('adm', 4);
    expect(clRun).toBe('CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC');
    expect(repo.lastClusterK).toBe(4);

    await service.listTrainingRuns('adm', 50);
    expect(repo.lastLimit).toBe(50);
  });

  it('отклоняет некорректные k, limit и ID инструмента', async () => {
    const repo = new FakeMlRepository();
    const service = new MlService(repo);

    await expect(service.trainPriceForecast('adm', 'bad-id')).rejects.toBeInstanceOf(
      ValidationError
    );
    await expect(service.trainAssetClustering('adm', 1)).rejects.toBeInstanceOf(ValidationError);
    await expect(service.trainAssetClustering('adm', 9)).rejects.toBeInstanceOf(ValidationError);
    await expect(service.trainAssetClustering('adm', 2.5)).rejects.toBeInstanceOf(ValidationError);
    await expect(service.listTrainingRuns('adm', 0)).rejects.toBeInstanceOf(ValidationError);
    await expect(service.listTrainingRuns('adm', 201)).rejects.toBeInstanceOf(ValidationError);
  });

  it('маппит коды ошибок Oracle 20760..20763 в доменные ошибки', () => {
    expect(
      mapOracleError({ errorNum: 20760, message: 'ORA-20760: Administrator role required' })
    ).toBeInstanceOf(ForbiddenError);
    expect(
      mapOracleError({
        errorNum: 20761,
        message: 'ORA-20761: Insufficient daily price history for ML-1 forecast (minimum 30 daily bars required)',
      })
    ).toBeInstanceOf(ValidationError);
    expect(
      mapOracleError({ errorNum: 20762, message: 'ORA-20762: Instrument not found' })
    ).toBeInstanceOf(NotFoundError);
    expect(
      mapOracleError({ errorNum: 20763, message: 'ORA-20763: Oracle ML-1 training failed' })
    ).toBeInstanceOf(DomainError);
  });
});
