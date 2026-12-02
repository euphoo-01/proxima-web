'use client';

import Link from 'next/link';
import { useState, useTransition } from 'react';
import {
  loadDashboardAnalyticsAction,
  refreshPortfolioPositionsQuotesAction,
  saveRiskFreeRateAction,
} from '@/app/(workspace)/dashboard/actions';
import { formatMoney, formatNumber, formatQty } from '@/application/formatters';
import { ValueSeriesChart } from '@/components/analytics/value-series-chart';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/ui/status-badge';
import type {
  InstrumentVwapResult,
  PortfolioPeriodAnalytics,
  PortfolioRiskMetrics,
  VwapCalculationStatus,
} from '@/domain/analytics/types';
import type { CashBalance, ValuationIssue } from '@/domain/cash/types';
import type { TradePosition } from '@/domain/trades/types';

interface DashboardAnalyticsProps {
  portfolioId: string;
  baseCurrency: string;
  fifoComplete: boolean;
  balances: CashBalance[];
  positions: TradePosition[];
  instrumentIdByPosKey: Record<string, string>;
  initialAnalytics: PortfolioPeriodAnalytics;
  initialVwapByInstrumentId: Record<string, InstrumentVwapResult>;
  currencies: string[];
}

function calendarLabel(mode: PortfolioRiskMetrics['calendarMode']): string {
  switch (mode) {
    case 'TRADING_252':
      return '252 торг. дн.';
    case 'CRYPTO_365':
      return '365 дн. (крипто)';
    case 'MIXED_365':
      return '365 дн. (смешанный)';
    case 'CALENDAR_365':
      return '365 кал. дн.';
  }
}

function vwapStatusLabel(status: VwapCalculationStatus): string {
  switch (status) {
    case 'COMPLETE':
      return 'Полные объёмы';
    case 'PARTIAL_VOLUME':
      return 'Частичные объёмы';
    case 'MISSING_VOLUME':
      return 'Нет объёмов';
    case 'NO_PRICE_DATA':
      return 'Нет котировок';
  }
}

function vwapStatusTone(status: VwapCalculationStatus): 'gain' | 'warn' | 'loss' | 'neutral' {
  if (status === 'COMPLETE') return 'gain';
  if (status === 'PARTIAL_VOLUME') return 'warn';
  if (status === 'MISSING_VOLUME') return 'warn';
  return 'neutral';
}

function formatIssueText(issue: ValuationIssue): string {
  const target = issue.label ? `${issue.label}` : issue.currency ?? '';
  switch (issue.kind) {
    case 'price':
      return `Отсутствует рыночная котировка для инструмента ${target}.`;
    case 'cash_fx':
      return `Отсутствует курс валюты ${issue.currency ?? ''} к базовой валюте портфеля.`;
    case 'asset_fx':
      return `Отсутствует курс конвертации актива ${target} (${issue.currency ?? ''}).`;
    case 'external_flow_fx':
      return `Не найден исторический курс для внешнего пополнения/вывода (${issue.currency ?? ''}) на ${issue.label ?? ''}.`;
    case 'opening_position':
      return `Начальная позиция ${target} не имеет истории покупок (FIFO).`;
    case 'twr_nonpositive_base':
      return `Неположительная база расчёта TWR на дату ${issue.label ?? ''}.`;
    default:
      return `${issue.kind} ${target}`.trim();
  }
}

export function DashboardAnalytics({
  portfolioId,
  baseCurrency,
  fifoComplete,
  balances,
  positions,
  instrumentIdByPosKey,
  initialAnalytics,
  initialVwapByInstrumentId,
  currencies,
}: DashboardAnalyticsProps) {
  const [analytics, setAnalytics] = useState<PortfolioPeriodAnalytics>(initialAnalytics);
  const [vwapMap, setVwapMap] =
    useState<Record<string, InstrumentVwapResult>>(initialVwapByInstrumentId);
  const [fromInput, setFromInput] = useState(initialAnalytics.fromDate);
  const [toInput, setToInput] = useState(initialAnalytics.toDate);
  const [preset, setPreset] = useState<'30d' | '90d' | '1y' | 'all' | 'custom'>('all');

  const [rfInput, setRfInput] = useState(
    initialAnalytics.risk.riskFreeRatePercent !== null
      ? String(initialAnalytics.risk.riskFreeRatePercent)
      : '4.5'
  );
  const [rfCurrency, setRfCurrency] = useState(
    initialAnalytics.risk.riskFreeCurrency ?? baseCurrency
  );

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const positionInstrumentIds = Array.from(
    new Set(
      positions
        .map((p) => instrumentIdByPosKey[`${p.ticker}|${p.currency}`])
        .filter((id): id is string => Boolean(id))
    )
  );

  function loadPeriod(
    nextFrom: string | null,
    nextTo: string | null,
    nextPreset: '30d' | '90d' | '1y' | 'all' | 'custom'
  ) {
    setError(null);
    setNotice(null);
    setPreset(nextPreset);
    startTransition(async () => {
      const res = await loadDashboardAnalyticsAction({
        portfolioId,
        fromDate: nextFrom,
        toDate: nextTo,
        instrumentIds: positionInstrumentIds,
      });
      if (!res.data) {
        setError(res.error ?? 'Не удалось загрузить аналитику периода.');
        return;
      }
      setAnalytics(res.data.analytics);
      setVwapMap(res.data.vwapByInstrumentId);
      setFromInput(res.data.analytics.fromDate);
      setToInput(res.data.analytics.toDate);
    });
  }

  function applyQuickDays(days: number, tag: '30d' | '90d' | '1y') {
    const now = new Date();
    const from = new Date(now.getTime() - days * 86_400_000);
    loadPeriod(from.toISOString().slice(0, 10), now.toISOString().slice(0, 10), tag);
  }

  function handleSaveRiskFree(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const rate = Number(rfInput.replace(',', '.'));
    if (!Number.isFinite(rate)) {
      setError('Укажите числовое значение безрисковой ставки.');
      return;
    }

    startTransition(async () => {
      const saveRes = await saveRiskFreeRateAction({
        riskFreeRatePercent: rate,
        riskFreeCurrency: rfCurrency,
      });
      if (!saveRes.ok) {
        setError(saveRes.error ?? 'Не удалось сохранить безрисковую ставку.');
        return;
      }
      const reloadRes = await loadDashboardAnalyticsAction({
        portfolioId,
        fromDate: preset === 'all' ? null : fromInput,
        toDate: preset === 'all' ? null : toInput,
        instrumentIds: positionInstrumentIds,
      });
      if (reloadRes.data) {
        setAnalytics(reloadRes.data.analytics);
        setVwapMap(reloadRes.data.vwapByInstrumentId);
      }
      setNotice(`Безрисковая ставка ${formatNumber(rate, 2)}% (${rfCurrency}) сохранена в Oracle.`);
    });
  }

  function handleRefreshMarket() {
    setError(null);
    setNotice(null);
    startTransition(async () => {
      const refreshRes = await refreshPortfolioPositionsQuotesAction({
        instrumentIds: positionInstrumentIds,
        daysBack: 90,
      });
      if (refreshRes.error) {
        setError(refreshRes.error);
        return;
      }
      const reloadRes = await loadDashboardAnalyticsAction({
        portfolioId,
        fromDate: preset === 'all' ? null : fromInput,
        toDate: preset === 'all' ? null : toInput,
        instrumentIds: positionInstrumentIds,
      });
      if (reloadRes.data) {
        setAnalytics(reloadRes.data.analytics);
        setVwapMap(reloadRes.data.vwapByInstrumentId);
      }
      const warn =
        refreshRes.warnings && refreshRes.warnings.length > 0
          ? ` (${refreshRes.warnings.slice(0, 2).join('; ')})`
          : '';
      setNotice(`Обновлено рыночных записей: ${refreshRes.syncedCount ?? 0}${warn}.`);
    });
  }

  const risk = analytics.risk;
  const pnlPositive = analytics.pnl !== null && analytics.pnl >= 0;

  return (
    <div className="space-y-6">
      {/* панель выбора периода и синхронизации котировок */}
      <div className="flex flex-wrap items-center justify-between gap-4 border border-[var(--border)] bg-[var(--surface)] p-4">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              ['30d', '30Д', () => applyQuickDays(30, '30d')],
              ['90d', '90Д', () => applyQuickDays(90, '90d')],
              ['1y', '1Г', () => applyQuickDays(365, '1y')],
              ['all', 'Всё время', () => loadPeriod(null, null, 'all')],
            ] as const
          ).map(([key, label, action]) => (
            <button
              key={key}
              type="button"
              disabled={isPending}
              onClick={action}
              className={`cursor-pointer border px-3 py-1.5 text-xs font-semibold uppercase ${
                preset === key
                  ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)]'
                  : 'border-[var(--border)] text-[var(--ink-muted)] hover:border-[var(--ink)] hover:text-[var(--ink)]'
              }`}
            >
              {label}
            </button>
          ))}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              loadPeriod(fromInput, toInput, 'custom');
            }}
            className="ml-0 flex flex-wrap items-center gap-2 sm:ml-2"
          >
            <input
              type="date"
              value={fromInput}
              onChange={(e) => setFromInput(e.target.value)}
              className="font-mono-tabular h-8 border border-[var(--border)] bg-[var(--surface-elevated)] px-2 text-xs text-[var(--ink)]"
              aria-label="Дата начала периода"
            />
            <span className="text-xs text-[var(--ink-muted)]">—</span>
            <input
              type="date"
              value={toInput}
              onChange={(e) => setToInput(e.target.value)}
              className="font-mono-tabular h-8 border border-[var(--border)] bg-[var(--surface-elevated)] px-2 text-xs text-[var(--ink)]"
              aria-label="Дата окончания периода"
            />
            <Button type="submit" variant="secondary" size="sm" loading={isPending}>
              Показать
            </Button>
          </form>
        </div>

        <Button type="button" size="sm" loading={isPending} onClick={handleRefreshMarket}>
          Обновить котировки и курсы НБРБ
        </Button>
      </div>

      {error ? (
        <div
          role="alert"
          className="border border-[var(--loss)] bg-[var(--surface-elevated)] px-4 py-3 text-xs text-[var(--loss)]"
        >
          {error}
        </div>
      ) : null}

      {notice ? (
        <div
          role="status"
          className="border border-[var(--gain)] bg-[var(--surface-elevated)] px-4 py-3 text-xs text-[var(--gain)]"
        >
          {notice}
        </div>
      ) : null}

      {/* ключевые расчётные метрики портфеля */}
      <section className="grid grid-cols-1 border border-[var(--border)] bg-[var(--surface)] md:grid-cols-2 xl:grid-cols-6">
        <div className="border-b border-[var(--border)] p-5 xl:border-r xl:border-b-0">
          <div className="text-[11px] text-[var(--ink-muted)] uppercase">Стоимость портфеля</div>
          <div className="font-mono-tabular mt-2 text-xl font-semibold">
            {formatMoney(analytics.endValue, baseCurrency)}
          </div>
          <div className="font-mono-tabular mt-1.5 text-[11px] text-[var(--ink-muted)]">
            {analytics.endCashValue !== null && analytics.endAssetValue !== null
              ? `Деньги: ${formatNumber(analytics.endCashValue, 2)} · Активы: ${formatNumber(analytics.endAssetValue, 2)}`
              : `Остатков валют: ${balances.length}`}
          </div>
        </div>

        <div className="border-b border-[var(--border)] p-5 xl:border-r xl:border-b-0">
          <div className="text-[11px] text-[var(--ink-muted)] uppercase">P&amp;L и ROI периода</div>
          <div
            className={`font-mono-tabular mt-2 text-xl font-semibold ${
              analytics.pnl === null
                ? ''
                : pnlPositive
                  ? 'text-[var(--gain)]'
                  : 'text-[var(--loss)]'
            }`}
          >
            {analytics.pnl !== null
              ? `${analytics.pnl >= 0 ? '+' : ''}${formatMoney(analytics.pnl, baseCurrency)}`
              : '—'}
          </div>
          <div className="font-mono-tabular mt-1.5 text-[11px] text-[var(--ink-muted)]">
            ROI:{' '}
            {analytics.roiPercent !== null
              ? `${analytics.roiPercent >= 0 ? '+' : ''}${formatNumber(analytics.roiPercent, 2)}%`
              : 'Нет базы'}
          </div>
        </div>

        <div className="border-b border-[var(--border)] p-5 xl:border-r xl:border-b-0">
          <div className="text-[11px] text-[var(--ink-muted)] uppercase">Доходность TWR</div>
          <div
            className={`font-mono-tabular mt-2 text-xl font-semibold ${
              analytics.twrPercent === null
                ? ''
                : analytics.twrPercent >= 0
                  ? 'text-[var(--gain)]'
                  : 'text-[var(--loss)]'
            }`}
          >
            {analytics.twrPercent !== null
              ? `${analytics.twrPercent >= 0 ? '+' : ''}${formatNumber(analytics.twrPercent, 2)}%`
              : '—'}
          </div>
          <div className="font-mono-tabular mt-1.5 text-[11px] text-[var(--ink-muted)]">
            Очищена от вводов/выводов ({analytics.activeDays} дн.)
          </div>
        </div>

        <div className="border-b border-[var(--border)] p-5 xl:border-r xl:border-b-0">
          <div className="text-[11px] text-[var(--ink-muted)] uppercase">Волатильность (год.)</div>
          <div className="font-mono-tabular mt-2 text-xl font-semibold">
            {risk.volatilityAnnualPercent !== null
              ? `${formatNumber(risk.volatilityAnnualPercent, 2)}%`
              : '—'}
          </div>
          <div className="font-mono-tabular mt-1.5 text-[11px] text-[var(--ink-muted)]">
            {calendarLabel(risk.calendarMode)} · {risk.returnCount} набл.
          </div>
        </div>

        <div className="border-b border-[var(--border)] p-5 xl:border-r xl:border-b-0">
          <div className="text-[11px] text-[var(--ink-muted)] uppercase">Коэффициент Шарпа</div>
          <div className="font-mono-tabular mt-2 text-xl font-semibold">
            {risk.sharpeRatio !== null ? formatNumber(risk.sharpeRatio, 3) : '—'}
          </div>
          <div className="font-mono-tabular mt-1.5 text-[11px] text-[var(--ink-muted)]">
            {risk.riskFreeStatus === 'CONFIGURED' && risk.riskFreeRatePercent !== null
              ? `Rf ${formatNumber(risk.riskFreeRatePercent, 2)}% (${risk.riskFreeCurrency})`
              : risk.riskFreeStatus === 'RISK_FREE_CURRENCY_MISMATCH'
                ? `Валюта Rf (${risk.riskFreeCurrency}) ≠ ${baseCurrency}`
                : 'Безрисковая ставка не задана'}
          </div>
        </div>

        <div className="p-5">
          <div className="text-[11px] text-[var(--ink-muted)] uppercase">Max Drawdown (MDD)</div>
          <div className="font-mono-tabular mt-2 text-xl font-semibold text-[var(--loss)]">
            {risk.maxDrawdownPercent !== null
              ? `-${formatNumber(risk.maxDrawdownPercent, 2)}%`
              : '—'}
          </div>
          <div className="font-mono-tabular mt-1.5 text-[11px] text-[var(--ink-muted)]">
            {risk.mddPeakDate && risk.mddTroughDate
              ? `${risk.mddPeakDate} → ${risk.mddTroughDate}`
              : 'Нет просадок'}
          </div>
        </div>
      </section>

      {/* настройка безрисковой ставки для коэффициента Шарпа */}
      <form
        onSubmit={handleSaveRiskFree}
        className="flex flex-wrap items-center justify-between gap-4 border border-[var(--border)] bg-[var(--surface)] px-5 py-3.5 text-xs"
      >
        <div className="text-[var(--ink-muted)]">
          Безрисковая ставка для расчёта коэффициента Шарпа (должна совпадать с базовой валютой{' '}
          <span className="font-mono-tabular text-[var(--ink)]">{baseCurrency}</span>):
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={rfInput}
            onChange={(e) => setRfInput(e.target.value)}
            inputMode="decimal"
            aria-label="Безрисковая ставка %"
            className="font-mono-tabular h-8 w-24 border border-[var(--border)] bg-[var(--surface-elevated)] px-2.5 text-xs text-[var(--ink)]"
          />
          <span className="font-mono-tabular text-[var(--ink-muted)]">%</span>
          <select
            value={rfCurrency}
            onChange={(e) => setRfCurrency(e.target.value)}
            aria-label="Валюта безрисковой ставки"
            className="font-mono-tabular h-8 border border-[var(--border)] bg-[var(--surface-elevated)] px-2 text-xs text-[var(--ink)]"
          >
            {currencies.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>
          <Button type="submit" variant="secondary" size="sm" loading={isPending}>
            Сохранить ставку Rf
          </Button>
        </div>
      </form>

      {/* график динамики и просадки */}
      <ValueSeriesChart series={analytics.series} baseCurrency={baseCurrency} />

      {/* честная диагностика неполноты данных */}
      {analytics.missingCount > 0 || !fifoComplete || risk.calculationStatus === 'INSUFFICIENT_DATA' ? (
        <section
          role="region"
          aria-label="Диагностика полноты данных"
          className="border border-[var(--warn)] bg-[var(--surface)] p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-3">
            <div className="flex items-center gap-2.5">
              <StatusBadge tone="warn">Контроль неполноты данных</StatusBadge>
              <span className="text-xs text-[var(--ink-muted)]">
                Oracle не подменяет отсутствующие котировки или курсы нулями.
              </span>
            </div>
            <Link
              href="/instruments"
              className="text-xs font-medium underline underline-offset-4 hover:text-[var(--ink)]"
            >
              Перейти в каталог и котировки
            </Link>
          </div>

          <ul className="mt-3 space-y-1.5 text-xs text-[var(--ink)]">
            {!fifoComplete ? (
              <li>• У портфеля неполная история начальных покупок FIFO.</li>
            ) : null}
            {risk.calculationStatus === 'INSUFFICIENT_DATA' ? (
              <li>
                • Для расчёта годовой волатильности и MDD требуется минимум 2 полных дневных
                наблюдения за период (сейчас: {risk.returnCount}).
              </li>
            ) : null}
            {analytics.issues.map((issue, idx) => (
              <li key={`${issue.kind}-${idx}`}>• {formatIssueText(issue)}</li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* позиции портфеля + рыночный VWAP */}
      {positions.length > 0 ? (
        <section className="border border-[var(--border)] bg-[var(--surface)]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-5 py-3.5">
            <h2 className="text-sm font-semibold tracking-wider uppercase">
              Открытые позиции и рыночный VWAP ({analytics.fromDate} — {analytics.toDate})
            </h2>
            <Link
              href="/trades"
              className="text-xs text-[var(--ink-muted)] underline underline-offset-4 hover:text-[var(--ink)]"
            >
              Управление сделками
            </Link>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--border)] bg-[var(--surface-elevated)] text-xs text-[var(--ink-muted)] uppercase">
                  <th className="px-5 py-3 font-medium">Тикер</th>
                  <th className="px-5 py-3 font-medium">Наименование</th>
                  <th className="px-5 py-3 text-right font-medium">Количество</th>
                  <th className="px-5 py-3 text-right font-medium">Средняя FIFO</th>
                  <th className="px-5 py-3 text-right font-medium">Рыночный VWAP</th>
                  <th className="px-5 py-3 font-medium">Статус объёмов</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {positions.map((pos) => {
                  const instId = instrumentIdByPosKey[`${pos.ticker}|${pos.currency}`];
                  const vwap = instId ? vwapMap[instId] : undefined;

                  return (
                    <tr key={pos.assetId} className="hover:bg-[var(--surface-elevated)]">
                      <td className="font-mono-tabular px-5 py-3 font-semibold">
                        {instId ? (
                          <Link
                            href={`/instruments/${instId}`}
                            className="underline decoration-[var(--border)] underline-offset-4 hover:decoration-[var(--accent)]"
                          >
                            {pos.ticker}
                          </Link>
                        ) : (
                          pos.ticker
                        )}
                      </td>
                      <td className="px-5 py-3">{pos.name}</td>
                      <td className="font-mono-tabular px-5 py-3 text-right">
                        {formatQty(pos.quantity)}
                      </td>
                      <td className="font-mono-tabular px-5 py-3 text-right">
                        {formatMoney(pos.averageBuyPrice, pos.currency, 4)}
                      </td>
                      <td className="font-mono-tabular px-5 py-3 text-right font-semibold">
                        {vwap && vwap.vwap !== null
                          ? formatMoney(vwap.vwap, vwap.currency, 4)
                          : '—'}
                      </td>
                      <td className="px-5 py-3">
                        {vwap ? (
                          <StatusBadge tone={vwapStatusTone(vwap.calculationStatus)}>
                            {vwapStatusLabel(vwap.calculationStatus)} ({vwap.volumeBars}/
                            {vwap.totalBars})
                          </StatusBadge>
                        ) : (
                          <span className="text-xs text-[var(--ink-muted)]">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </div>
  );
}
