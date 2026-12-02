'use client';

import { useState, useTransition } from 'react';
import {
  trainAssetClusteringAction,
  trainPriceForecastAction,
} from '@/app/(workspace)/admin/actions';
import { formatDateTimeRu, formatNumber } from '@/application/formatters';
import { StatusBadge } from '@/components/ui/status-badge';
import { formatInstrumentCategoryLabel } from '@/domain/market/types';
import type { MlInstrumentReadiness, MlTrainingRun } from '@/domain/ml/types';

interface AdminMlPanelProps {
  initialReadiness: MlInstrumentReadiness[];
  initialRuns: MlTrainingRun[];
}

export function AdminMlPanel({ initialReadiness, initialRuns }: AdminMlPanelProps) {
  const [readiness, setReadiness] = useState<MlInstrumentReadiness[]>(initialReadiness);
  const [runs, setRuns] = useState<MlTrainingRun[]>(initialRuns);
  const [clusterK, setClusterK] = useState<number>(3);
  const [activeInstrumentId, setActiveInstrumentId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const clusterReadyCount = readiness.filter((item) => item.clusterReady).length;

  function handleTrainForecast(item: MlInstrumentReadiness) {
    setError(null);
    setNotice(null);
    setActiveInstrumentId(item.instrumentId);
    startTransition(async () => {
      const res = await trainPriceForecastAction(item.instrumentId);
      setActiveInstrumentId(null);
      if (res.error) {
        setError(res.error);
        return;
      }
      if (res.readiness) setReadiness(res.readiness);
      if (res.runs) setRuns(res.runs);
      setNotice(
        `Модель ML-1 для ${item.ticker} обучена в Oracle DBMS_DATA_MINING (run ${res.runId?.slice(0, 8)}).`
      );
    });
  }

  function handleTrainClustering(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setActiveInstrumentId('CLUSTERING');
    startTransition(async () => {
      const res = await trainAssetClusteringAction(clusterK);
      setActiveInstrumentId(null);
      if (res.error) {
        setError(res.error);
        return;
      }
      if (res.readiness) setReadiness(res.readiness);
      if (res.runs) setRuns(res.runs);
      setNotice(
        `Кластеризация ML-3 (k=${clusterK}) выполнена в Oracle K-Means (run ${res.runId?.slice(0, 8)}).`
      );
    });
  }

  return (
    <section id="ml" className="space-y-6 border border-[var(--border)] bg-[var(--surface)] p-5">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)] pb-4">
        <div>
          <h2 className="text-base font-semibold tracking-wider uppercase">
            Oracle Machine Learning (`DBMS_DATA_MINING`)
          </h2>
          <p className="mt-1 text-xs text-[var(--ink-muted)]">
            Ручное обучение моделей ML-1 (5-дневный прогноз цены GLM Ridge с временным holdout) и
            ML-3 (K-Means кластеризация активов). Пользовательские страницы только читают результаты.
          </p>
        </div>
        <StatusBadge tone="accent">UC27 · UC28</StatusBadge>
      </div>

      {error ? (
        <div
          role="alert"
          className="border border-[var(--loss)] bg-[var(--bg)] px-4 py-3 text-xs text-[var(--loss)]"
        >
          {error}
        </div>
      ) : null}

      {notice ? (
        <div className="border border-[var(--gain)] bg-[var(--bg)] px-4 py-3 text-xs text-[var(--gain)]">
          {notice}
        </div>
      ) : null}

      {/* блок ML-3 кластеризация */}
      <div className="flex flex-wrap items-center justify-between gap-4 border border-[var(--border)] bg-[var(--surface-elevated)] p-4">
        <div>
          <div className="text-xs font-semibold uppercase">
            Кластеризация активов по риску и доходности (ML-3 · K-Means)
          </div>
          <p className="font-mono-tabular mt-1 text-xs text-[var(--ink-muted)]">
            Инструментов с историей ≥ 20 дневных баров: <span className="text-[var(--ink)] font-semibold">{clusterReadyCount}</span>
          </p>
        </div>

        <form onSubmit={handleTrainClustering} className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-xs text-[var(--ink-muted)]">
            <span>Кластеров k:</span>
            <select
              value={clusterK}
              onChange={(e) => setClusterK(Number(e.target.value))}
              className="font-mono-tabular h-9 border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs text-[var(--ink)]"
            >
              {[2, 3, 4, 5, 6, 7, 8].map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          </label>
          <button
            type="submit"
            disabled={isPending || clusterReadyCount < 2}
            className="cursor-pointer border border-[var(--accent)] bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-ink)] uppercase disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isPending && activeInstrumentId === 'CLUSTERING'
              ? 'Обучение K-Means...'
              : 'Запустить кластеризацию'}
          </button>
        </form>
      </div>

      {/* таблица готовности инструментов для ML-1 */}
      <div className="space-y-2">
        <h3 className="text-xs font-semibold tracking-wider text-[var(--ink-muted)] uppercase">
          Готовность инструментов к 5-дневному прогнозу (ML-1 · GLM Ridge)
        </h3>
        <div className="overflow-x-auto border border-[var(--border)]">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--surface-elevated)] text-[11px] text-[var(--ink-muted)] uppercase">
                <th className="px-3 py-2.5">Инструмент</th>
                <th className="px-3 py-2.5">Категория</th>
                <th className="px-3 py-2.5 text-right">Дн. баров</th>
                <th className="px-3 py-2.5">Окно истории</th>
                <th className="px-3 py-2.5">Источник</th>
                <th className="px-3 py-2.5">Последний holdout</th>
                <th className="px-3 py-2.5 text-right">Действие</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {readiness.map((item) => (
                <tr key={item.instrumentId} className="hover:bg-[var(--surface-elevated)]">
                  <td className="px-3 py-2.5">
                    <span className="font-mono-tabular font-semibold">{item.ticker}</span>
                    <span className="ml-2 text-[var(--ink-muted)]">{item.instrumentName}</span>
                  </td>
                  <td className="px-3 py-2.5">
                    {formatInstrumentCategoryLabel(item.instrumentType)}
                  </td>
                  <td className="font-mono-tabular px-3 py-2.5 text-right">
                    <span className={item.forecastReady ? 'text-[var(--gain)] font-semibold' : 'text-[var(--ink-muted)]'}>
                      {item.dailyBars}
                    </span>
                  </td>
                  <td className="font-mono-tabular px-3 py-2.5 text-[var(--ink-muted)]">
                    {item.minDate && item.maxDate ? `${item.minDate} .. ${item.maxDate}` : '—'}
                  </td>
                  <td className="font-mono-tabular px-3 py-2.5">{item.primarySource ?? '—'}</td>
                  <td className="font-mono-tabular px-3 py-2.5">
                    {item.lastQualityMetrics ? (
                      <span>
                        RMSE {formatNumber(item.lastQualityMetrics.rmse, 2)} · MAPE{' '}
                        {formatNumber(item.lastQualityMetrics.mapePercent, 2)}%
                      </span>
                    ) : (
                      <span className="text-[var(--ink-muted)]">Не обучалась</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <button
                      type="button"
                      disabled={isPending || !item.forecastReady}
                      onClick={() => handleTrainForecast(item)}
                      className="cursor-pointer border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-[11px] font-semibold uppercase hover:border-[var(--ink)] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      {isPending && activeInstrumentId === item.instrumentId
                        ? 'Обучение...'
                        : item.forecastReady
                          ? item.lastRunId
                            ? 'Переобучить'
                            : 'Обучить ML-1'
                          : 'Нужно ≥ 30'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* журнал обучений UC27 */}
      <div className="space-y-2">
        <h3 className="text-xs font-semibold tracking-wider text-[var(--ink-muted)] uppercase">
          Журнал обучений и метрик качества (`ml_training_runs`, {runs.length})
        </h3>
        {runs.length === 0 ? (
          <div className="border border-[var(--border)] bg-[var(--bg)] p-4 text-xs text-[var(--ink-muted)]">
            Запусков обучения пока не было. Запустите обучение любого готового инструмента (≥ 30
            баров) или кластеризацию K-Means выше.
          </div>
        ) : (
          <div className="overflow-x-auto border border-[var(--border)]">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border)] bg-[var(--surface-elevated)] text-[11px] text-[var(--ink-muted)] uppercase">
                  <th className="px-3 py-2.5">Время (UTC)</th>
                  <th className="px-3 py-2.5">Задача</th>
                  <th className="px-3 py-2.5">Инструмент</th>
                  <th className="px-3 py-2.5">Модель Oracle</th>
                  <th className="px-3 py-2.5 text-right">Выборка</th>
                  <th className="px-3 py-2.5">Метрики качества</th>
                  <th className="px-3 py-2.5">Статус</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {runs.map((run) => (
                  <tr key={run.runId} className="hover:bg-[var(--surface-elevated)]">
                    <td className="font-mono-tabular px-3 py-2.5 text-[var(--ink-muted)]">
                      {formatDateTimeRu(run.trainedAt)}
                    </td>
                    <td className="px-3 py-2.5 font-medium">
                      {run.taskType === 'PRICE_FORECAST' ? 'ML-1 Прогноз' : 'ML-3 K-Means'}
                    </td>
                    <td className="font-mono-tabular px-3 py-2.5">
                      {run.ticker ?? `Портфельный каталог`}
                    </td>
                    <td className="font-mono-tabular px-3 py-2.5 text-[var(--ink-muted)]">
                      {run.oracleModelName ?? '—'}
                    </td>
                    <td className="font-mono-tabular px-3 py-2.5 text-right">
                      {run.trainingRows}
                    </td>
                    <td className="font-mono-tabular px-3 py-2.5">
                      {run.forecastMetrics ? (
                        <span>
                          MAE {formatNumber(run.forecastMetrics.mae, 2)} · RMSE{' '}
                          {formatNumber(run.forecastMetrics.rmse, 2)} (naive{' '}
                          {formatNumber(run.forecastMetrics.naiveRmse, 2)}) · holdout{' '}
                          {run.forecastMetrics.holdoutRows}
                        </span>
                      ) : run.clusteringMetrics ? (
                        <span>
                          кластеров {run.clusteringMetrics.actualClustersCount}/
                          {run.clusteringMetrics.requestedK} · ср. дистанция{' '}
                          {formatNumber(run.clusteringMetrics.avgClusterDistance, 3)}
                        </span>
                      ) : run.errorDetail ? (
                        <span className="text-[var(--loss)]">{run.errorDetail}</span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <StatusBadge
                        tone={
                          run.status === 'Completed'
                            ? 'gain'
                            : run.status === 'Failed'
                              ? 'loss'
                              : 'warn'
                        }
                      >
                        {run.status}
                      </StatusBadge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
