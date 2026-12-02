import type {
  MlClusteringSnapshot,
  MlForecastSummary,
  MlInstrumentReadiness,
  MlPriceForecastDetail,
  MlTrainingRun,
} from './types';

export interface IMlRepository {
  listInstrumentReadiness(token: string): Promise<MlInstrumentReadiness[]>;
  listTrainingRuns(token: string, limit?: number): Promise<MlTrainingRun[]>;
  trainPriceForecast(token: string, instrumentId: string): Promise<string>;
  trainAssetClustering(token: string, k: number): Promise<string>;
  listLatestForecasts(token: string): Promise<MlForecastSummary[]>;
  getInstrumentForecast(token: string, instrumentId: string): Promise<MlPriceForecastDetail>;
  getLatestClustering(token: string): Promise<MlClusteringSnapshot>;
}
