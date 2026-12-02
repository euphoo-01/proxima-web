export type MlTaskType = 'PRICE_FORECAST' | 'ASSET_CLUSTERING';

export interface MlForecastQualityMetrics {
  algorithm: string;
  regularization: string;
  calendarMode: 'TRADING_5D' | 'CALENDAR_5D';
  horizonDays: number;
  source: string;
  priceBarsTotal: number;
  trainRows: number;
  holdoutRows: number;
  holdoutFrom: string | null;
  holdoutTo: string | null;
  lastObservedDate: string | null;
  lastObservedPrice: number | null;
  mae: number;
  rmse: number;
  mapePercent: number;
  naiveRmse: number;
}

export interface MlClusterProfile {
  clusterId: number;
  rank: number;
  memberCount: number;
  avgAnnualReturnPercent: number;
  avgAnnualVolatilityPercent: number;
  avgMaxDrawdownPercent: number;
  profileLabel: string;
}

export interface MlClusterMember {
  instrumentId: string;
  ticker: string;
  name: string;
  instrumentType: string;
  currency: string;
  barsCount: number;
  clusterId: number;
  clusterDistance: number;
  annualReturnPercent: number;
  annualVolatilityPercent: number;
  maxDrawdownPercent: number;
  avgDailyMovePercent: number;
}

export interface MlClusteringQualityMetrics {
  algorithm: string;
  distanceMetric: string;
  requestedK: number;
  actualClustersCount: number;
  eligibleInstruments: number;
  skippedInstruments: number;
  avgClusterDistance: number;
  clusters: MlClusterProfile[];
  instrumentFeatures: MlClusterMember[];
}

export interface MlInstrumentReadiness {
  instrumentId: string;
  ticker: string;
  instrumentName: string;
  instrumentType: string;
  currency: string;
  dailyBars: number;
  minDate: string | null;
  maxDate: string | null;
  primarySource: string | null;
  forecastReady: boolean;
  clusterReady: boolean;
  lastRunId: string | null;
  lastTrainedAt: string | null;
  lastQualityMetrics: MlForecastQualityMetrics | null;
}

export interface MlTrainingRun {
  runId: string;
  modelId: string;
  modelName: string;
  taskType: MlTaskType;
  algorithm: string;
  instrumentId: string | null;
  ticker: string | null;
  instrumentName: string | null;
  instrumentType: string | null;
  currency: string | null;
  oracleModelName: string | null;
  trainedAt: string;
  trainingRows: number;
  trainFrom: string | null;
  trainTo: string | null;
  status: string;
  forecastMetrics: MlForecastQualityMetrics | null;
  clusteringMetrics: MlClusteringQualityMetrics | null;
  errorDetail: string | null;
}

export interface MlForecastSummary {
  runId: string;
  instrumentId: string;
  ticker: string;
  instrumentName: string;
  instrumentType: string;
  currency: string;
  oracleModelName: string;
  trainedAt: string;
  trainingRows: number;
  trainFrom: string | null;
  trainTo: string | null;
  qualityMetrics: MlForecastQualityMetrics | null;
  firstForecastDate: string | null;
  lastForecastDate: string | null;
  lastPredictedPrice: number | null;
}

export interface MlHistoryPoint {
  priceDate: string;
  closePrice: number;
}

export interface MlForecastPoint {
  forecastDate: string;
  predictedPrice: number;
}

export interface MlPriceForecastDetail {
  status: 'READY' | 'NOT_TRAINED';
  instrument: {
    instrumentId: string;
    ticker: string;
    name: string;
    instrumentType: string;
    currency: string;
  };
  run: {
    runId: string;
    oracleModelName: string;
    trainedAt: string;
    trainingRows: number;
    trainFrom: string | null;
    trainTo: string | null;
    qualityMetrics: MlForecastQualityMetrics | null;
  } | null;
  history: MlHistoryPoint[];
  forecast: MlForecastPoint[];
}

export interface MlClusteringSnapshot {
  status: 'READY' | 'NOT_TRAINED';
  run: {
    runId: string;
    oracleModelName: string;
    trainedAt: string;
    trainingRows: number;
    trainFrom: string | null;
    trainTo: string | null;
    requestedK: number;
    actualClustersCount: number;
    eligibleInstruments: number;
    skippedInstruments: number;
    avgClusterDistance: number;
  } | null;
  clusters: MlClusterProfile[];
  members: MlClusterMember[];
}
