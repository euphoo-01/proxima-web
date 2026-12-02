'use client';

import Link from 'next/link';
import { useMemo, useState, useTransition } from 'react';
import { loadInstrumentForecastAction } from '@/app/(workspace)/ml/actions';
import { formatDateTimeRu, formatMoney, formatNumber } from '@/application/formatters';
import { MlClusterScatter } from '@/components/ml/ml-cluster-scatter';
import { MlForecastChart } from '@/components/ml/ml-forecast-chart';
import { StatusBadge } from '@/components/ui/status-badge';
import { formatInstrumentCategoryLabel } from '@/domain/market/types';
import type {
  MlClusteringSnapshot,
  MlForecastSummary,
  MlPriceForecastDetail,
} from '@/domain/ml/types';

export interface SelectableMlInstrument {
  instrumentId: string;
  ticker: string;
  name: string;
  currency: string;
  trained: boolean;
}

interface MlWorkspaceProps {
  selectableInstruments: SelectableMlInstrument[];
  heldInstrumentIds: string[];
  forecasts: MlForecastSummary[];
  initialForecast: MlPriceForecastDetail | null;
  clustering: MlClusteringSnapshot;
  initialTab: 'forecast' | 'clustering';
}

export function MlWorkspace({
  selectableInstruments,
  heldInstrumentIds,
  forecasts,
  initialForecast,
  clustering,
  initialTab,
}: MlWorkspaceProps) {
  const [tab, setTab] = useState<'forecast' | 'clustering'>(initialTab);
  const [selectedId, setSelectedId] = useState<string>(
    initialForecast?.instrument.instrumentId ?? selectableInstruments[0]?.instrumentId ?? ''
  );
  const [detail, setDetail] = useState<MlPriceForecastDetail | null>(initialForecast);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const heldSet = useMemo(() => new Set(heldInstrumentIds), [heldInstrumentIds]);

  const clusterRankById = useMemo(() => {
    const map = new Map<number, number>();
    clustering.clusters.forEach((c) => map.set(c.clusterId, c.rank));
    return map;
  }, [clustering.clusters]);

  // подбираем аналоги в тех же кластерах для позиций активного портфеля
  const portfolioAnalogs = useMemo(() => {
    if (clustering.status !== 'READY' || heldSet.size === 0) return [];
    return clustering.members
      .filter((m) => heldSet.has(m.instrumentId))
      .map((held) => ({
        held,
        clusterProfile: clustering.clusters.find((c) => c.clusterId === held.clusterId) ?? null,
        peers: clustering.members.filter(
          (other) => other.clusterId === held.clusterId && other.instrumentId !== held.instrumentId
        ),
      }));
  }, [clustering, heldSet]);

  function handleSelectInstrument(nextId: string) {
    setSelectedId(nextId);
    setError(null);
    startTransition(async () => {
      const res = await loadInstrumentForecastAction(nextId);
      if (res.error) {
        setError(res.error);
        return;
      }
      if (res.detail) {
        setDetail(res.detail);
      }
    });
  }

  const lastObsPrice =
    detail?.run?.qualityMetrics?.lastObservedPrice ??
    detail?.history[detail.history.length - 1]?.closePrice ??
    null;
  const day5Forecast = detail?.forecast[detail.forecast.length - 1] ?? null;
  const projectedDeltaPercent =
    lastObsPrice && day5Forecast
      ? ((day5Forecast.predictedPrice - lastObsPrice) / lastObsPrice) * 100
      : null;

  return (
    <div className="space-y-6">
      {/* переключатель вкладок ML-1 и ML-3 */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)]">
        <div className="flex">
          <button
            type="button"
            onClick={() => setTab('forecast')}
            className={`cursor-pointer border border-b-0 px-5 py-3 text-xs font-semibold tracking-wider uppercase ${
              tab === 'forecast'
                ? 'border-[var(--ink)] bg-[var(--surface-elevated)] text-[var(--ink)]'
                : 'border-transparent text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            Прогноз цены · ML-1 ({forecasts.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('clustering')}
            className={`cursor-pointer border border-b-0 px-5 py-3 text-xs font-semibold tracking-wider uppercase ${
              tab === 'clustering'
                ? 'border-[var(--ink)] bg-[var(--surface-elevated)] text-[var(--ink)]'
                : 'border-transparent text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            Кластеризация активов · ML-3
          </button>
        </div>
        <div className="pb-2 text-xs text-[var(--ink-muted)]">
          Режим чтения сохранённых моделей Oracle ML
        </div>
      </div>

      {error ? (
        <div
          role="alert"
          className="border border-[var(--loss)] bg-[var(--surface)] px-4 py-3 text-xs text-[var(--loss)]"
        >
          {error}
        </div>
      ) : null}

      {tab === 'forecast' ? (
        <div className="space-y-6">
          {/* панель выбора инструмента */}
          <section className="flex flex-wrap items-center justify-between gap-4 border border-[var(--border)] bg-[var(--surface)] p-4">
            <div className="flex flex-wrap items-center gap-3">
              <label
                htmlFor="ml-inst-select"
                className="text-xs font-semibold tracking-wider text-[var(--ink-muted)] uppercase"
              >
                Инструмент:
              </label>
              <select
                id="ml-inst-select"
                value={selectedId}
                disabled={isPending || selectableInstruments.length === 0}
                onChange={(e) => handleSelectInstrument(e.target.value)}
                className="font-mono-tabular h-10 min-w-[260px] border border-[var(--border)] bg-[var(--bg)] px-3 text-xs"
              >
                {selectableInstruments.map((opt) => (
                  <option key={opt.instrumentId} value={opt.instrumentId}>
                    {opt.ticker} ({opt.currency}) · {opt.trained ? 'ML-1 готов' : 'Не обучена'}
                    {heldSet.has(opt.instrumentId) ? ' · в портфеле' : ''}
                  </option>
                ))}
              </select>
              {isPending ? (
                <span className="text-xs text-[var(--ink-muted)]">Чтение из Oracle...</span>
              ) : null}
            </div>

            {detail ? (
              <Link
                href={`/instruments/${detail.instrument.instrumentId}`}
                className="border border-[var(--border)] px-3.5 py-2 text-xs font-medium hover:border-[var(--ink)]"
              >
                Карточка инструмента →
              </Link>
            ) : null}
          </section>

          {!detail ? (
            <section className="border border-[var(--border)] bg-[var(--surface)] p-6 text-sm text-[var(--ink-muted)]">
              Нет доступных инструментов для отображения ML-прогноза.
            </section>
          ) : detail.status === 'NOT_TRAINED' || !detail.run ? (
            <section className="border border-[var(--border)] bg-[var(--surface)] p-6 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-lg font-semibold">
                  {detail.instrument.ticker} · {detail.instrument.name}
                </h2>
                <StatusBadge tone="warn">МОДЕЛЬ НЕ ОБУЧЕНА</StatusBadge>
              </div>
              <p className="text-sm text-[var(--ink-muted)]">
                Для инструмента{' '}
                <span className="font-mono-tabular text-[var(--ink)]">
                  {detail.instrument.ticker}
                </span>{' '}
                ещё не запускалось обучение 5-дневного прогноза цены в Oracle{' '}
                <code className="font-mono-tabular text-[var(--ink)]">DBMS_DATA_MINING</code>.
                Запуск обучения инициируется вручную администратором системы (UC28) при наличии
                минимум 30 дневных котировок.
              </p>
            </section>
          ) : (
            <>
              {/* 4 KPI-карточки прогноза ML-1 */}
              <section className="grid grid-cols-1 gap-px border border-[var(--border)] bg-[var(--border)] sm:grid-cols-2 xl:grid-cols-4">
                <div className="bg-[var(--surface)] p-4">
                  <div className="text-[11px] text-[var(--ink-muted)] uppercase">
                    Последнее закрытие
                  </div>
                  <div className="font-mono-tabular mt-1.5 text-lg font-semibold">
                    {formatMoney(lastObsPrice, detail.instrument.currency, 4)}
                  </div>
                  <div className="font-mono-tabular mt-1 text-[11px] text-[var(--ink-muted)]">
                    Дата: {detail.run.qualityMetrics?.lastObservedDate ?? detail.run.trainTo ?? '—'}
                  </div>
                </div>

                <div className="bg-[var(--surface)] p-4">
                  <div className="text-[11px] text-[var(--ink-muted)] uppercase">
                    Прогноз (5-й шаг)
                  </div>
                  <div className="font-mono-tabular mt-1.5 text-lg font-semibold">
                    {formatMoney(day5Forecast?.predictedPrice ?? null, detail.instrument.currency, 4)}
                  </div>
                  <div
                    className={`font-mono-tabular mt-1 text-[11px] ${
                      projectedDeltaPercent !== null && projectedDeltaPercent >= 0
                        ? 'text-[var(--gain)]'
                        : 'text-[var(--loss)]'
                    }`}
                  >
                    {projectedDeltaPercent !== null
                      ? `${projectedDeltaPercent >= 0 ? '+' : ''}${formatNumber(projectedDeltaPercent, 2)}% к дате ${day5Forecast?.forecastDate}`
                      : '—'}
                  </div>
                </div>

                <div className="bg-[var(--surface)] p-4">
                  <div className="text-[11px] text-[var(--ink-muted)] uppercase">
                    Holdout RMSE vs Naive
                  </div>
                  <div className="font-mono-tabular mt-1.5 text-lg font-semibold">
                    {formatNumber(detail.run.qualityMetrics?.rmse, 4)} {detail.instrument.currency}
                  </div>
                  <div className="font-mono-tabular mt-1 text-[11px] text-[var(--ink-muted)]">
                    Naive RMSE: {formatNumber(detail.run.qualityMetrics?.naiveRmse, 4)} (
                    {detail.run.qualityMetrics?.holdoutRows ?? 0} набл.)
                  </div>
                </div>

                <div className="bg-[var(--surface)] p-4">
                  <div className="text-[11px] text-[var(--ink-muted)] uppercase">
                    Holdout MAE / MAPE
                  </div>
                  <div className="font-mono-tabular mt-1.5 text-lg font-semibold">
                    {formatNumber(detail.run.qualityMetrics?.mae, 4)} {detail.instrument.currency}
                  </div>
                  <div className="font-mono-tabular mt-1 text-[11px] text-[var(--ink-muted)]">
                    MAPE: {formatNumber(detail.run.qualityMetrics?.mapePercent, 2)}%
                  </div>
                </div>
              </section>

              <MlForecastChart
                ticker={detail.instrument.ticker}
                currency={detail.instrument.currency}
                history={detail.history}
                forecast={detail.forecast}
              />

              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                <section className="border border-[var(--border)] bg-[var(--surface)] lg:col-span-6">
                  <div className="border-b border-[var(--border)] px-5 py-3.5">
                    <h3 className="text-sm font-semibold tracking-wider uppercase">
                      Прогноз по шагам (
                      {detail.run.qualityMetrics?.calendarMode === 'CALENDAR_5D'
                        ? '5 календарных дней'
                        : '5 торговых дней'}
                      )
                    </h3>
                  </div>
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[var(--border)] bg-[var(--surface-elevated)] text-[11px] text-[var(--ink-muted)] uppercase">
                        <th className="px-4 py-2.5">Шаг</th>
                        <th className="px-4 py-2.5">Дата</th>
                        <th className="px-4 py-2.5 text-right">Прогнозная цена</th>
                        <th className="px-4 py-2.5 text-right">От последнего закр.</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]">
                      {detail.forecast.map((pt, idx) => {
                        const pct =
                          lastObsPrice && lastObsPrice > 0
                            ? ((pt.predictedPrice - lastObsPrice) / lastObsPrice) * 100
                            : null;
                        return (
                          <tr key={pt.forecastDate}>
                            <td className="font-mono-tabular px-4 py-2.5">T+{idx + 1}</td>
                            <td className="font-mono-tabular px-4 py-2.5">{pt.forecastDate}</td>
                            <td className="font-mono-tabular px-4 py-2.5 text-right font-semibold">
                              {formatMoney(pt.predictedPrice, detail.instrument.currency, 4)}
                            </td>
                            <td
                              className={`font-mono-tabular px-4 py-2.5 text-right ${
                                pct !== null && pct >= 0 ? 'text-[var(--gain)]' : 'text-[var(--loss)]'
                              }`}
                            >
                              {pct !== null
                                ? `${pct >= 0 ? '+' : ''}${formatNumber(pct, 2)}%`
                                : '—'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </section>

                <section className="border border-[var(--border)] bg-[var(--surface)] p-5 text-xs leading-relaxed text-[var(--ink-muted)] lg:col-span-6">
                  <h3 className="text-sm font-semibold tracking-wider text-[var(--ink)] uppercase">
                    Паспорт модели Oracle ML-1
                  </h3>
                  <dl className="font-mono-tabular mt-3 grid grid-cols-2 gap-y-2 text-xs">
                    <dt className="text-[var(--ink-muted)]">Модель Oracle:</dt>
                    <dd className="text-[var(--ink)]">{detail.run.oracleModelName}</dd>
                    <dt className="text-[var(--ink-muted)]">Алгоритм:</dt>
                    <dd className="text-[var(--ink)]">
                      {detail.run.qualityMetrics?.algorithm ?? 'GLM'} (
                      {detail.run.qualityMetrics?.regularization ?? 'Ridge'})
                    </dd>
                    <dt className="text-[var(--ink-muted)]">Дата обучения:</dt>
                    <dd className="text-[var(--ink)]">{formatDateTimeRu(detail.run.trainedAt)}</dd>
                    <dt className="text-[var(--ink-muted)]">Окно данных:</dt>
                    <dd className="text-[var(--ink)]">
                      {detail.run.trainFrom} .. {detail.run.trainTo} ({detail.run.trainingRows}{' '}
                      призн.)
                    </dd>
                    <dt className="text-[var(--ink-muted)]">Holdout-проверка:</dt>
                    <dd className="text-[var(--ink)]">
                      {detail.run.qualityMetrics?.holdoutFrom} ..{' '}
                      {detail.run.qualityMetrics?.holdoutTo}
                    </dd>
                    <dt className="text-[var(--ink-muted)]">Источник котировок:</dt>
                    <dd className="text-[var(--ink)]">
                      {detail.run.qualityMetrics?.source ?? '—'}
                    </dd>
                  </dl>
                  <p className="mt-4 border-t border-[var(--border)] pt-3">
                    5-дневный ML-прогноз строится регрессией GLM по лагам дневных доходностей и
                    скользящим средним. Ошибка holdout показывает точность на историческом
                    отложенном участке; модель не экстраполируется на долгосрочные финансовые цели и
                    не является инвестиционной рекомендацией.
                  </p>
                </section>
              </div>
            </>
          )}
        </div>
      ) : clustering.status === 'NOT_TRAINED' || !clustering.run ? (
        <section className="border border-[var(--border)] bg-[var(--surface)] p-6 space-y-2">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">Кластеризация активов (ML-3)</h2>
            <StatusBadge tone="warn">МОДЕЛЬ НЕ ОБУЧЕНА</StatusBadge>
          </div>
          <p className="text-sm text-[var(--ink-muted)]">
            Кластеризация K-Means ещё не запускалась администратором. Для запуска требуется минимум
            2 инструмента с историей не менее 20 дневных котировок каждый.
          </p>
        </section>
      ) : (
        <div className="space-y-6">
          <section className="flex flex-wrap items-center justify-between gap-4 border border-[var(--border)] bg-[var(--surface)] p-4 text-xs">
            <div className="font-mono-tabular space-x-4">
              <span>
                Модель: <strong className="text-[var(--ink)]">{clustering.run.oracleModelName}</strong>
              </span>
              <span>
                Обучена: <strong className="text-[var(--ink)]">{formatDateTimeRu(clustering.run.trainedAt)}</strong>
              </span>
              <span>
                Инструментов: <strong className="text-[var(--ink)]">{clustering.run.eligibleInstruments}</strong>{' '}
                (пропущено без истории: {clustering.run.skippedInstruments})
              </span>
            </div>
            <StatusBadge tone="accent">
              K-MEANS · {clustering.run.actualClustersCount} КЛАСТ.
            </StatusBadge>
          </section>

          {/* карточки кластеров */}
          <section className="grid grid-cols-1 gap-px border border-[var(--border)] bg-[var(--border)] md:grid-cols-3">
            {clustering.clusters.map((cluster) => (
              <div key={cluster.clusterId} className="bg-[var(--surface)] p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase">
                    Кластер #{cluster.rank} · {cluster.profileLabel}
                  </span>
                  <span className="font-mono-tabular border border-[var(--border)] px-1.5 py-0.5 text-[10px]">
                    {cluster.memberCount} инстр.
                  </span>
                </div>
                <div className="font-mono-tabular mt-3 grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <span className="block text-[10px] text-[var(--ink-muted)] uppercase">Доходность</span>
                    <span className={cluster.avgAnnualReturnPercent >= 0 ? 'text-[var(--gain)]' : 'text-[var(--loss)]'}>
                      {cluster.avgAnnualReturnPercent >= 0 ? '+' : ''}
                      {formatNumber(cluster.avgAnnualReturnPercent, 1)}%
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] text-[var(--ink-muted)] uppercase">Волат.</span>
                    <span>{formatNumber(cluster.avgAnnualVolatilityPercent, 1)}%</span>
                  </div>
                  <div>
                    <span className="block text-[10px] text-[var(--ink-muted)] uppercase">Ср. MDD</span>
                    <span className="text-[var(--warn)]">
                      -{formatNumber(cluster.avgMaxDrawdownPercent, 1)}%
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </section>

          <MlClusterScatter
            clusters={clustering.clusters}
            members={clustering.members}
            heldIds={heldSet}
          />

          {portfolioAnalogs.length > 0 ? (
            <section className="border border-[var(--border)] bg-[var(--surface)] p-5">
              <h3 className="text-sm font-semibold tracking-wider uppercase">
                Позиции активного портфеля и аналоги в кластере
              </h3>
              <div className="mt-3 divide-y divide-[var(--border)] border border-[var(--border)]">
                {portfolioAnalogs.map(({ held, clusterProfile, peers }) => (
                  <div
                    key={held.instrumentId}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                  >
                    <div>
                      <span className="font-mono-tabular font-semibold">{held.ticker}</span>{' '}
                      <span className="text-[var(--ink-muted)]">
                        → Кластер #{clusterProfile?.rank ?? held.clusterId} (
                        {clusterProfile?.profileLabel ?? '—'})
                      </span>
                    </div>
                    <div className="font-mono-tabular text-[var(--ink-muted)]">
                      Аналоги по риску:{' '}
                      {peers.length > 0 ? (
                        <span className="text-[var(--ink)]">
                          {peers.map((p) => p.ticker).join(', ')}
                        </span>
                      ) : (
                        <span>единственный инструмент в кластере</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          <section className="overflow-x-auto border border-[var(--border)] bg-[var(--surface)]">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border)] bg-[var(--surface-elevated)] text-[11px] text-[var(--ink-muted)] uppercase">
                  <th className="px-4 py-2.5">Инструмент</th>
                  <th className="px-4 py-2.5">Категория</th>
                  <th className="px-4 py-2.5">Кластер</th>
                  <th className="px-4 py-2.5 text-right">Доходн. (год.)</th>
                  <th className="px-4 py-2.5 text-right">Волат. (год.)</th>
                  <th className="px-4 py-2.5 text-right">Макс. MDD</th>
                  <th className="px-4 py-2.5 text-right">Дистанция</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {clustering.members.map((m) => (
                  <tr key={m.instrumentId} className="hover:bg-[var(--surface-elevated)]">
                    <td className="px-4 py-2.5">
                      <Link
                        href={`/instruments/${m.instrumentId}`}
                        className="font-mono-tabular font-semibold underline-offset-2 hover:underline"
                      >
                        {m.ticker}
                      </Link>
                      <span className="ml-2 text-[var(--ink-muted)]">{m.name}</span>
                      {heldSet.has(m.instrumentId) ? (
                        <span className="ml-2 border border-[var(--accent)] px-1.5 py-0.5 text-[10px] uppercase">
                          В портфеле
                        </span>
                      ) : null}
                    </td>
                    <td className="px-4 py-2.5">
                      {formatInstrumentCategoryLabel(m.instrumentType)}
                    </td>
                    <td className="font-mono-tabular px-4 py-2.5">
                      Кластер #{clusterRankById.get(m.clusterId) ?? m.clusterId}
                    </td>
                    <td
                      className={`font-mono-tabular px-4 py-2.5 text-right ${
                        m.annualReturnPercent >= 0 ? 'text-[var(--gain)]' : 'text-[var(--loss)]'
                      }`}
                    >
                      {m.annualReturnPercent >= 0 ? '+' : ''}
                      {formatNumber(m.annualReturnPercent, 2)}%
                    </td>
                    <td className="font-mono-tabular px-4 py-2.5 text-right">
                      {formatNumber(m.annualVolatilityPercent, 2)}%
                    </td>
                    <td className="font-mono-tabular px-4 py-2.5 text-right text-[var(--warn)]">
                      -{formatNumber(m.maxDrawdownPercent, 2)}%
                    </td>
                    <td className="font-mono-tabular px-4 py-2.5 text-right">
                      {formatNumber(m.clusterDistance, 4)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
      )}
    </div>
  );
}
