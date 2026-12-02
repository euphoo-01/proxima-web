import oracledb from 'oracledb';
import type { IMlRepository } from '@/domain/ml/ml-repository';
import type {
  MlClusterMember,
  MlClusterProfile,
  MlClusteringQualityMetrics,
  MlClusteringSnapshot,
  MlForecastQualityMetrics,
  MlForecastSummary,
  MlInstrumentReadiness,
  MlPriceForecastDetail,
  MlTaskType,
  MlTrainingRun,
} from '@/domain/ml/types';
import {
  hexToRaw,
  rawToHex,
  readCursorRows,
  readOracleClob,
  withOracleConnection,
} from './oracle-pool';

interface ReadinessRow {
  INSTRUMENT_ID: string;
  TICKER: string;
  INSTRUMENT_NAME: string;
  INSTRUMENT_TYPE: string;
  CURRENCY: string;
  DAILY_BARS: number;
  MIN_DATE: Date | string | null;
  MAX_DATE: Date | string | null;
  PRIMARY_SOURCE: string | null;
  FORECAST_READY: number;
  CLUSTER_READY: number;
  LAST_RUN_ID: string | null;
  LAST_TRAINED_AT: Date | string | null;
  LAST_QUALITY_METRICS: oracledb.Lob | string | null;
}

interface TrainingRunRow {
  RUN_ID: string;
  MODEL_ID: string;
  MODEL_NAME: string;
  TASK_TYPE: string;
  ALGORITHM: string;
  INSTRUMENT_ID: string | null;
  TICKER: string | null;
  INSTRUMENT_NAME: string | null;
  INSTRUMENT_TYPE: string | null;
  CURRENCY: string | null;
  ORACLE_MODEL_NAME: string | null;
  TRAINED_AT: Date | string;
  TRAINING_ROWS: number;
  TRAIN_FROM: Date | string | null;
  TRAIN_TO: Date | string | null;
  STATUS: string;
  QUALITY_METRICS: oracledb.Lob | string | null;
}

interface LatestForecastRow {
  RUN_ID: string;
  INSTRUMENT_ID: string;
  TICKER: string;
  INSTRUMENT_NAME: string;
  INSTRUMENT_TYPE: string;
  CURRENCY: string;
  ORACLE_MODEL_NAME: string;
  TRAINED_AT: Date | string;
  TRAINING_ROWS: number;
  TRAIN_FROM: Date | string | null;
  TRAIN_TO: Date | string | null;
  QUALITY_METRICS: oracledb.Lob | string | null;
  FIRST_FORECAST_DATE: Date | string | null;
  LAST_FORECAST_DATE: Date | string | null;
  LAST_PREDICTED_PRICE: number | null;
}

interface CursorOutBinds<T> {
  p_result: oracledb.ResultSet<T>;
}

interface ClobOutBinds {
  p_result: oracledb.Lob | string | null;
}

interface RunOutBinds {
  p_run_id: Buffer | string | null;
}

function formatDateOnly(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  if (typeof value === 'string') return value.slice(0, 10);
  const yyyy = value.getFullYear();
  const mm = String(value.getMonth() + 1).padStart(2, '0');
  const dd = String(value.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function formatIsoTimestamp(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function parseJsonSafe(raw: string): Record<string, unknown> | null {
  if (!raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function mapForecastQualityMetrics(
  obj: Record<string, unknown> | null
): MlForecastQualityMetrics | null {
  if (!obj || typeof obj.rmse !== 'number') return null;
  return {
    algorithm: String(obj.algorithm ?? 'ALGO_GENERALIZED_LINEAR_MODEL'),
    regularization: String(obj.regularization ?? 'Ridge 0.05'),
    calendarMode: obj.calendar_mode === 'CALENDAR_5D' ? 'CALENDAR_5D' : 'TRADING_5D',
    horizonDays: Number(obj.horizon_days ?? 5),
    source: String(obj.source ?? ''),
    priceBarsTotal: Number(obj.price_bars_total ?? 0),
    trainRows: Number(obj.train_rows ?? 0),
    holdoutRows: Number(obj.holdout_rows ?? 0),
    holdoutFrom: typeof obj.holdout_from === 'string' ? obj.holdout_from : null,
    holdoutTo: typeof obj.holdout_to === 'string' ? obj.holdout_to : null,
    lastObservedDate: typeof obj.last_observed_date === 'string' ? obj.last_observed_date : null,
    lastObservedPrice:
      typeof obj.last_observed_price === 'number' ? obj.last_observed_price : null,
    mae: Number(obj.mae ?? 0),
    rmse: Number(obj.rmse ?? 0),
    mapePercent: Number(obj.mape_percent ?? 0),
    naiveRmse: Number(obj.naive_rmse ?? 0),
  };
}

function mapClusterProfile(raw: Record<string, unknown>): MlClusterProfile {
  return {
    clusterId: Number(raw.cluster_id ?? 0),
    rank: Number(raw.rank ?? 0),
    memberCount: Number(raw.member_count ?? 0),
    avgAnnualReturnPercent: Number(raw.avg_annual_return_percent ?? 0),
    avgAnnualVolatilityPercent: Number(raw.avg_annual_volatility_percent ?? 0),
    avgMaxDrawdownPercent: Number(raw.avg_max_drawdown_percent ?? 0),
    profileLabel: String(raw.profile_label ?? ''),
  };
}

function mapClusterMember(raw: Record<string, unknown>): MlClusterMember {
  return {
    instrumentId: String(raw.instrument_id ?? ''),
    ticker: String(raw.ticker ?? ''),
    name: String(raw.name ?? ''),
    instrumentType: String(raw.instrument_type ?? ''),
    currency: String(raw.currency ?? 'USD'),
    barsCount: Number(raw.bars_count ?? 0),
    clusterId: Number(raw.cluster_id ?? 0),
    clusterDistance: Number(raw.cluster_distance ?? 0),
    annualReturnPercent: Number(raw.annual_return_percent ?? 0),
    annualVolatilityPercent: Number(raw.annual_volatility_percent ?? 0),
    maxDrawdownPercent: Number(raw.max_drawdown_percent ?? 0),
    avgDailyMovePercent: Number(raw.avg_daily_move_percent ?? 0),
  };
}

function mapClusteringQualityMetrics(
  obj: Record<string, unknown> | null
): MlClusteringQualityMetrics | null {
  if (!obj || typeof obj.requested_k !== 'number') return null;
  const rawClusters = Array.isArray(obj.clusters) ? obj.clusters : [];
  const rawFeatures = Array.isArray(obj.instrument_features) ? obj.instrument_features : [];
  return {
    algorithm: String(obj.algorithm ?? 'ALGO_KMEANS'),
    distanceMetric: String(obj.distance_metric ?? 'KMNS_EUCLIDEAN'),
    requestedK: Number(obj.requested_k ?? 0),
    actualClustersCount: Number(obj.actual_clusters_count ?? 0),
    eligibleInstruments: Number(obj.eligible_instruments ?? 0),
    skippedInstruments: Number(obj.skipped_instruments ?? 0),
    avgClusterDistance: Number(obj.avg_cluster_distance ?? 0),
    clusters: rawClusters.map((c) => mapClusterProfile((c ?? {}) as Record<string, unknown>)),
    instrumentFeatures: rawFeatures.map((m) =>
      mapClusterMember((m ?? {}) as Record<string, unknown>)
    ),
  };
}

export class OracleMlRepository implements IMlRepository {
  async listInstrumentReadiness(token: string): Promise<MlInstrumentReadiness[]> {
    return withOracleConnection(async (conn) => {
      const exec = await conn.execute<CursorOutBinds<ReadinessRow>>(
        `BEGIN
           proxima_owner.pkg_ml.list_instrument_readiness(
             p_token  => :p_token,
             p_result => :p_result
           );
         END;`,
        {
          p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_result: { dir: oracledb.BIND_OUT, type: oracledb.CURSOR },
        }
      );

      const rows = exec.outBinds?.p_result ? await readCursorRows(exec.outBinds.p_result) : [];
      const result: MlInstrumentReadiness[] = [];
      for (const row of rows) {
        const metricsStr = await readOracleClob(row.LAST_QUALITY_METRICS);
        result.push({
          instrumentId: row.INSTRUMENT_ID,
          ticker: row.TICKER,
          instrumentName: row.INSTRUMENT_NAME,
          instrumentType: row.INSTRUMENT_TYPE,
          currency: row.CURRENCY,
          dailyBars: Number(row.DAILY_BARS),
          minDate: formatDateOnly(row.MIN_DATE),
          maxDate: formatDateOnly(row.MAX_DATE),
          primarySource: row.PRIMARY_SOURCE ?? null,
          forecastReady: Number(row.FORECAST_READY) === 1,
          clusterReady: Number(row.CLUSTER_READY) === 1,
          lastRunId: row.LAST_RUN_ID ?? null,
          lastTrainedAt: formatIsoTimestamp(row.LAST_TRAINED_AT),
          lastQualityMetrics: mapForecastQualityMetrics(parseJsonSafe(metricsStr)),
        });
      }
      return result;
    });
  }

  async listTrainingRuns(token: string, limit = 30): Promise<MlTrainingRun[]> {
    return withOracleConnection(async (conn) => {
      const exec = await conn.execute<CursorOutBinds<TrainingRunRow>>(
        `BEGIN
           proxima_owner.pkg_ml.list_training_runs(
             p_token  => :p_token,
             p_limit  => :p_limit,
             p_result => :p_result
           );
         END;`,
        {
          p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_limit: { val: limit, dir: oracledb.BIND_IN, type: oracledb.NUMBER },
          p_result: { dir: oracledb.BIND_OUT, type: oracledb.CURSOR },
        }
      );

      const rows = exec.outBinds?.p_result ? await readCursorRows(exec.outBinds.p_result) : [];
      const runs: MlTrainingRun[] = [];
      for (const row of rows) {
        const qmStr = await readOracleClob(row.QUALITY_METRICS);
        const qmObj = parseJsonSafe(qmStr);
        const taskType: MlTaskType =
          row.TASK_TYPE === 'ASSET_CLUSTERING' ? 'ASSET_CLUSTERING' : 'PRICE_FORECAST';
        const errorDetail = typeof qmObj?.error === 'string' ? qmObj.error : null;
        runs.push({
          runId: row.RUN_ID,
          modelId: row.MODEL_ID,
          modelName: row.MODEL_NAME,
          taskType,
          algorithm: row.ALGORITHM,
          instrumentId: row.INSTRUMENT_ID ?? null,
          ticker: row.TICKER ?? null,
          instrumentName: row.INSTRUMENT_NAME ?? null,
          instrumentType: row.INSTRUMENT_TYPE ?? null,
          currency: row.CURRENCY ?? null,
          oracleModelName: row.ORACLE_MODEL_NAME ?? null,
          trainedAt: formatIsoTimestamp(row.TRAINED_AT) ?? '',
          trainingRows: Number(row.TRAINING_ROWS),
          trainFrom: formatDateOnly(row.TRAIN_FROM),
          trainTo: formatDateOnly(row.TRAIN_TO),
          status: row.STATUS,
          forecastMetrics:
            taskType === 'PRICE_FORECAST' ? mapForecastQualityMetrics(qmObj) : null,
          clusteringMetrics:
            taskType === 'ASSET_CLUSTERING' ? mapClusteringQualityMetrics(qmObj) : null,
          errorDetail,
        });
      }
      return runs;
    });
  }

  async trainPriceForecast(token: string, instrumentId: string): Promise<string> {
    return withOracleConnection(async (conn) => {
      const exec = await conn.execute<RunOutBinds>(
        `BEGIN
           proxima_owner.pkg_ml.train_price_forecast(
             p_token         => :p_token,
             p_instrument_id => :p_instrument_id,
             p_run_id        => :p_run_id
           );
         END;`,
        {
          p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_instrument_id: {
            val: hexToRaw(instrumentId),
            dir: oracledb.BIND_IN,
            type: oracledb.BUFFER,
          },
          p_run_id: { dir: oracledb.BIND_OUT, type: oracledb.BUFFER, maxSize: 16 },
        }
      );

      return rawToHex(exec.outBinds?.p_run_id);
    });
  }

  async trainAssetClustering(token: string, k: number): Promise<string> {
    return withOracleConnection(async (conn) => {
      const exec = await conn.execute<RunOutBinds>(
        `BEGIN
           proxima_owner.pkg_ml.train_asset_clustering(
             p_token  => :p_token,
             p_k      => :p_k,
             p_run_id => :p_run_id
           );
         END;`,
        {
          p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_k: { val: k, dir: oracledb.BIND_IN, type: oracledb.NUMBER },
          p_run_id: { dir: oracledb.BIND_OUT, type: oracledb.BUFFER, maxSize: 16 },
        }
      );

      return rawToHex(exec.outBinds?.p_run_id);
    });
  }

  async listLatestForecasts(token: string): Promise<MlForecastSummary[]> {
    return withOracleConnection(async (conn) => {
      const exec = await conn.execute<CursorOutBinds<LatestForecastRow>>(
        `BEGIN
           proxima_owner.pkg_ml.list_latest_forecasts(
             p_token  => :p_token,
             p_result => :p_result
           );
         END;`,
        {
          p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_result: { dir: oracledb.BIND_OUT, type: oracledb.CURSOR },
        }
      );

      const rows = exec.outBinds?.p_result ? await readCursorRows(exec.outBinds.p_result) : [];
      const items: MlForecastSummary[] = [];
      for (const row of rows) {
        const qmStr = await readOracleClob(row.QUALITY_METRICS);
        items.push({
          runId: row.RUN_ID,
          instrumentId: row.INSTRUMENT_ID,
          ticker: row.TICKER,
          instrumentName: row.INSTRUMENT_NAME,
          instrumentType: row.INSTRUMENT_TYPE,
          currency: row.CURRENCY,
          oracleModelName: row.ORACLE_MODEL_NAME,
          trainedAt: formatIsoTimestamp(row.TRAINED_AT) ?? '',
          trainingRows: Number(row.TRAINING_ROWS),
          trainFrom: formatDateOnly(row.TRAIN_FROM),
          trainTo: formatDateOnly(row.TRAIN_TO),
          qualityMetrics: mapForecastQualityMetrics(parseJsonSafe(qmStr)),
          firstForecastDate: formatDateOnly(row.FIRST_FORECAST_DATE),
          lastForecastDate: formatDateOnly(row.LAST_FORECAST_DATE),
          lastPredictedPrice:
            row.LAST_PREDICTED_PRICE !== null && row.LAST_PREDICTED_PRICE !== undefined
              ? Number(row.LAST_PREDICTED_PRICE)
              : null,
        });
      }
      return items;
    });
  }

  async getInstrumentForecast(token: string, instrumentId: string): Promise<MlPriceForecastDetail> {
    return withOracleConnection(async (conn) => {
      const exec = await conn.execute<ClobOutBinds>(
        `BEGIN
           proxima_owner.pkg_ml.get_instrument_forecast(
             p_token         => :p_token,
             p_instrument_id => :p_instrument_id,
             p_result        => :p_result
           );
         END;`,
        {
          p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_instrument_id: {
            val: hexToRaw(instrumentId),
            dir: oracledb.BIND_IN,
            type: oracledb.BUFFER,
          },
          p_result: { dir: oracledb.BIND_OUT, type: oracledb.CLOB },
        }
      );

      const jsonText = await readOracleClob(exec.outBinds?.p_result);
      const root = parseJsonSafe(jsonText) ?? {};
      const inst = (root.instrument ?? {}) as Record<string, unknown>;
      const runObj =
        root.run && typeof root.run === 'object' ? (root.run as Record<string, unknown>) : null;
      const historyRaw = Array.isArray(root.history) ? root.history : [];
      const forecastRaw = Array.isArray(root.forecast) ? root.forecast : [];

      return {
        status: root.status === 'READY' ? 'READY' : 'NOT_TRAINED',
        instrument: {
          instrumentId: String(inst.instrument_id ?? instrumentId),
          ticker: String(inst.ticker ?? ''),
          name: String(inst.name ?? ''),
          instrumentType: String(inst.instrument_type ?? ''),
          currency: String(inst.currency ?? 'USD'),
        },
        run: runObj
          ? {
              runId: String(runObj.run_id ?? ''),
              oracleModelName: String(runObj.oracle_model_name ?? ''),
              trainedAt: String(runObj.trained_at ?? ''),
              trainingRows: Number(runObj.training_rows ?? 0),
              trainFrom: typeof runObj.train_from === 'string' ? runObj.train_from : null,
              trainTo: typeof runObj.train_to === 'string' ? runObj.train_to : null,
              qualityMetrics: mapForecastQualityMetrics(
                runObj.quality_metrics && typeof runObj.quality_metrics === 'object'
                  ? (runObj.quality_metrics as Record<string, unknown>)
                  : null
              ),
            }
          : null,
        history: historyRaw.map((h) => {
          const item = (h ?? {}) as Record<string, unknown>;
          return {
            priceDate: String(item.price_date ?? ''),
            closePrice: Number(item.close_price ?? 0),
          };
        }),
        forecast: forecastRaw.map((f) => {
          const item = (f ?? {}) as Record<string, unknown>;
          return {
            forecastDate: String(item.forecast_date ?? ''),
            predictedPrice: Number(item.predicted_price ?? 0),
          };
        }),
      };
    });
  }

  async getLatestClustering(token: string): Promise<MlClusteringSnapshot> {
    return withOracleConnection(async (conn) => {
      const exec = await conn.execute<ClobOutBinds>(
        `BEGIN
           proxima_owner.pkg_ml.get_latest_clustering(
             p_token  => :p_token,
             p_result => :p_result
           );
         END;`,
        {
          p_token: { val: token, dir: oracledb.BIND_IN, type: oracledb.STRING },
          p_result: { dir: oracledb.BIND_OUT, type: oracledb.CLOB },
        }
      );

      const jsonText = await readOracleClob(exec.outBinds?.p_result);
      const root = parseJsonSafe(jsonText) ?? {};
      const runObj =
        root.run && typeof root.run === 'object' ? (root.run as Record<string, unknown>) : null;
      const clustersRaw = Array.isArray(root.clusters) ? root.clusters : [];
      const membersRaw = Array.isArray(root.members) ? root.members : [];

      return {
        status: root.status === 'READY' ? 'READY' : 'NOT_TRAINED',
        run: runObj
          ? {
              runId: String(runObj.run_id ?? ''),
              oracleModelName: String(runObj.oracle_model_name ?? ''),
              trainedAt: String(runObj.trained_at ?? ''),
              trainingRows: Number(runObj.training_rows ?? 0),
              trainFrom: typeof runObj.train_from === 'string' ? runObj.train_from : null,
              trainTo: typeof runObj.train_to === 'string' ? runObj.train_to : null,
              requestedK: Number(runObj.requested_k ?? 0),
              actualClustersCount: Number(runObj.actual_clusters_count ?? 0),
              eligibleInstruments: Number(runObj.eligible_instruments ?? 0),
              skippedInstruments: Number(runObj.skipped_instruments ?? 0),
              avgClusterDistance: Number(runObj.avg_cluster_distance ?? 0),
            }
          : null,
        clusters: clustersRaw.map((c) => mapClusterProfile((c ?? {}) as Record<string, unknown>)),
        members: membersRaw.map((m) => mapClusterMember((m ?? {}) as Record<string, unknown>)),
      };
    });
  }
}
