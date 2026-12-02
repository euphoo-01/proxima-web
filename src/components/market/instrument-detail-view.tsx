'use client';

import Link from 'next/link';
import { useState, useTransition } from 'react';
import { loadInstrumentAnalyticsAction } from '@/app/(workspace)/instruments/[instrumentId]/actions';
import { refreshInstrumentQuotesAction } from '@/app/(workspace)/instruments/actions';
import { formatDateTimeRu, formatMoney, formatNumber } from '@/application/formatters';
import { PriceHistoryChart } from '@/components/analytics/price-history-chart';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/ui/status-badge';
import type {
  InstrumentRiskResult,
  InstrumentVwapResult,
  VwapCalculationStatus,
} from '@/domain/analytics/types';
import {
  formatInstrumentCategoryLabel,
  type MarketInstrumentRecord,
  type PriceHistoryPoint,
} from '@/domain/market/types';

interface InstrumentDetailViewProps {
  initialInstrument: MarketInstrumentRecord;
  initialFromDate: string;
  initialToDate: string;
  initialVwap: InstrumentVwapResult;
  initialRisk: InstrumentRiskResult | null;
  initialHistory: PriceHistoryPoint[];
}

function vwapStatusLabel(status: VwapCalculationStatus): string {
  switch (status) {
    case 'COMPLETE':
      return 'Полные объёмы';
    case 'PARTIAL_VOLUME':
      return 'Частичные объёмы';
    case 'MISSING_VOLUME':
      return 'Нет объёмов (VWAP недоступен)';
    case 'NO_PRICE_DATA':
      return 'Нет котировок';
  }
}

export function InstrumentDetailView({
  initialInstrument,
  initialFromDate,
  initialToDate,
  initialVwap,
  initialRisk,
  initialHistory,
}: InstrumentDetailViewProps) {
  const [instrument, setInstrument] = useState(initialInstrument);
  const [fromDate, setFromDate] = useState(initialFromDate);
  const [toDate, setToDate] = useState(initialToDate);
  const [vwap, setVwap] = useState(initialVwap);
  const [risk, setRisk] = useState(initialRisk);
  const [history, setHistory] = useState(initialHistory);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function reloadRange(nextFrom: string, nextTo: string) {
    setError(null);
    setNotice(null);
    setFromDate(nextFrom);
    setToDate(nextTo);
    startTransition(async () => {
      const res = await loadInstrumentAnalyticsAction({
        instrumentId: instrument.instrumentId,
        instrumentType: instrument.instrumentType,
        fromDate: nextFrom,
        toDate: nextTo,
      });
      if (!res.data) {
        setError(res.error ?? 'Не удалось загрузить аналитику периода.');
        return;
      }
      setVwap(res.data.vwap);
      setRisk(res.data.risk);
      setHistory(res.data.history);
    });
  }

  function applyDays(days: number) {
    const now = new Date();
    const start = new Date(now.getTime() - days * 86_400_000);
    reloadRange(start.toISOString().slice(0, 10), now.toISOString().slice(0, 10));
  }

  function handleRefreshQuotes() {
    setError(null);
    setNotice(null);
    startTransition(async () => {
      const sync = await refreshInstrumentQuotesAction(instrument.instrumentId, 90);
      if (!sync.result) {
        setError(sync.error ?? 'Не удалось обновить котировки.');
        return;
      }
      setInstrument(sync.result.instrument);
      const reload = await loadInstrumentAnalyticsAction({
        instrumentId: instrument.instrumentId,
        instrumentType: instrument.instrumentType,
        fromDate,
        toDate,
      });
      if (reload.data) {
        setVwap(reload.data.vwap);
        setRisk(reload.data.risk);
        setHistory(reload.data.history);
      }
      setNotice(
        `Загружено баров: ${sync.result.syncedBars}.${sync.result.warning ? ` ${sync.result.warning}` : ''}`
      );
    });
  }

  return (
    <div className="space-y-6">
      {/* шапка карточки инструмента */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border)] pb-5">
        <div>
          <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-[var(--ink-muted)]">
            <Link href="/instruments" className="underline underline-offset-4 hover:text-[var(--ink)]">
              ← Каталог инструментов
            </Link>
            <span>/</span>
            <span className="font-mono-tabular">{instrument.ticker}</span>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
              {instrument.ticker} · {instrument.name}
            </h1>
            <StatusBadge tone="accent">
              {formatInstrumentCategoryLabel(instrument.instrumentType)}
            </StatusBadge>
            <StatusBadge tone="neutral">{instrument.currencyCode}</StatusBadge>
          </div>
          <p className="font-mono-tabular mt-1.5 text-xs text-[var(--ink-muted)]">
            Биржа: {instrument.exchange ?? '—'} · Последняя котировка:{' '}
            <span className="text-[var(--ink)]">
              {instrument.lastPrice !== null
                ? formatMoney(instrument.lastPrice, instrument.currencyCode, 4)
                : 'Нет данных'}
            </span>
            {instrument.lastPriceSource ? ` (${instrument.lastPriceSource})` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Link
            href={`/ml?instrument=${instrument.instrumentId}`}
            className="inline-flex h-10 items-center border border-[var(--border)] bg-[var(--surface-elevated)] px-4 text-xs font-medium hover:border-[var(--ink)]"
          >
            ML-прогноз
          </Link>
          <Button type="button" loading={isPending} onClick={handleRefreshQuotes}>
            Обновить котировки (90 дн.)
          </Button>
        </div>
      </div>

      {/* выбор периода */}
      <div className="flex flex-wrap items-center gap-2 border border-[var(--border)] bg-[var(--surface)] p-4">
        {[30, 90, 365].map((days) => (
          <Button
            key={days}
            type="button"
            variant="secondary"
            size="sm"
            disabled={isPending}
            onClick={() => applyDays(days)}
          >
            {days === 365 ? '1 год' : `${days} дн.`}
          </Button>
        ))}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            reloadRange(fromDate, toDate);
          }}
          className="ml-0 flex flex-wrap items-center gap-2 sm:ml-2"
        >
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="font-mono-tabular h-8 border border-[var(--border)] bg-[var(--surface-elevated)] px-2 text-xs"
          />
          <span className="text-xs text-[var(--ink-muted)]">—</span>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="font-mono-tabular h-8 border border-[var(--border)] bg-[var(--surface-elevated)] px-2 text-xs"
          />
          <Button type="submit" variant="secondary" size="sm" loading={isPending}>
            Применить
          </Button>
        </form>
      </div>

      {error ? (
        <div role="alert" className="border border-[var(--loss)] px-4 py-3 text-xs text-[var(--loss)]">
          {error}
        </div>
      ) : null}
      {notice ? (
        <div role="status" className="border border-[var(--gain)] px-4 py-3 text-xs text-[var(--gain)]">
          {notice}
        </div>
      ) : null}

      {/* рыночный VWAP и риск инструмента */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="border border-[var(--border)] bg-[var(--surface)] p-5">
          <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
            <h2 className="text-sm font-semibold tracking-wider uppercase">
              Рыночный VWAP (Oracle pkg_analytics)
            </h2>
            <StatusBadge tone={vwap.calculationStatus === 'COMPLETE' ? 'gain' : 'warn'}>
              {vwapStatusLabel(vwap.calculationStatus)}
            </StatusBadge>
          </div>
          <div className="font-mono-tabular mt-4 grid grid-cols-2 gap-4 text-xs">
            <div>
              <div className="text-[var(--ink-muted)] uppercase">VWAP за период</div>
              <div className="mt-1 text-xl font-semibold">
                {vwap.vwap !== null ? formatMoney(vwap.vwap, vwap.currency, 4) : '—'}
              </div>
            </div>
            <div>
              <div className="text-[var(--ink-muted)] uppercase">Отклонение от VWAP</div>
              <div className="mt-1 text-xl font-semibold">
                {vwap.priceVsVwapPercent !== null
                  ? `${vwap.priceVsVwapPercent >= 0 ? '+' : ''}${formatNumber(vwap.priceVsVwapPercent, 2)}%`
                  : '—'}
              </div>
            </div>
            <div>
              <div className="text-[var(--ink-muted)] uppercase">Бары с объёмом</div>
              <div className="mt-1 font-semibold">
                {vwap.volumeBars} из {vwap.totalBars} ({vwap.priceBasis ?? '—'})
              </div>
            </div>
            <div>
              <div className="text-[var(--ink-muted)] uppercase">Суммарный объём</div>
              <div className="mt-1 font-semibold">
                {vwap.totalVolume !== null ? formatNumber(vwap.totalVolume, 2) : 'Нет'}
              </div>
            </div>
          </div>
        </section>

        <section className="border border-[var(--border)] bg-[var(--surface)] p-5">
          <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
            <h2 className="text-sm font-semibold tracking-wider uppercase">
              Риск инструмента (дневная серия)
            </h2>
            <span className="font-mono-tabular text-xs text-[var(--ink-muted)]">
              {risk ? `${risk.periodsPerYear} дн./год · ${risk.source}` : 'Нет источника'}
            </span>
          </div>
          {!risk || risk.calculationStatus !== 'OBSERVED_DAILY_SERIES' ? (
            <p className="mt-4 text-xs text-[var(--ink-muted)]">
              Недостаточно закрытых дневных котировок для расчёта риска (минимум 3 дневные цены за
              прошлые дни).
            </p>
          ) : (
            <div className="font-mono-tabular mt-4 grid grid-cols-2 gap-4 text-xs sm:grid-cols-4">
              <div>
                <div className="text-[var(--ink-muted)] uppercase">Волатильность</div>
                <div className="mt-1 text-lg font-semibold">
                  {risk.annualizedVolatility !== null
                    ? `${formatNumber(risk.annualizedVolatility * 100, 2)}%`
                    : '—'}
                </div>
              </div>
              <div>
                <div className="text-[var(--ink-muted)] uppercase">Шарп</div>
                <div className="mt-1 text-lg font-semibold">
                  {risk.sharpeRatio !== null ? formatNumber(risk.sharpeRatio, 3) : '—'}
                </div>
              </div>
              <div>
                <div className="text-[var(--ink-muted)] uppercase">MDD</div>
                <div className="mt-1 text-lg font-semibold text-[var(--loss)]">
                  {risk.maximumDrawdown !== null
                    ? `-${formatNumber(risk.maximumDrawdown * 100, 2)}%`
                    : '—'}
                </div>
              </div>
              <div>
                <div className="text-[var(--ink-muted)] uppercase">Макс. разрыв</div>
                <div className="mt-1 text-lg font-semibold">
                  {risk.maxCalendarGapDays !== null ? `${risk.maxCalendarGapDays} дн.` : '—'}
                </div>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* график цены и объёмов */}
      <PriceHistoryChart points={history} currency={instrument.currencyCode} vwap={vwap.vwap} />

      {/* таблица последних OHLCV-баров */}
      {history.length > 0 ? (
        <section className="border border-[var(--border)] bg-[var(--surface)]">
          <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3.5">
            <h2 className="text-sm font-semibold tracking-wider uppercase">
              Наблюдения OHLCV ({history.length})
            </h2>
            <span className="font-mono-tabular text-xs text-[var(--ink-muted)]">
              Показаны последние 30
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border)] bg-[var(--surface-elevated)] text-[var(--ink-muted)] uppercase">
                  <th className="px-4 py-2.5 font-medium">Время UTC</th>
                  <th className="px-4 py-2.5 text-right font-medium">Open</th>
                  <th className="px-4 py-2.5 text-right font-medium">High</th>
                  <th className="px-4 py-2.5 text-right font-medium">Low</th>
                  <th className="px-4 py-2.5 text-right font-medium">Close</th>
                  <th className="px-4 py-2.5 text-right font-medium">Объём</th>
                  <th className="px-4 py-2.5 font-medium">Источник</th>
                </tr>
              </thead>
              <tbody className="font-mono-tabular divide-y divide-[var(--border)]">
                {[...history]
                  .reverse()
                  .slice(0, 30)
                  .map((pt, idx) => (
                    <tr key={`${pt.priceTimeUtc}-${pt.source}-${idx}`}>
                      <td className="px-4 py-2">{formatDateTimeRu(pt.priceTimeUtc)}</td>
                      <td className="px-4 py-2 text-right">
                        {pt.openPrice !== null ? formatNumber(pt.openPrice, 4) : '—'}
                      </td>
                      <td className="px-4 py-2 text-right">
                        {pt.highPrice !== null ? formatNumber(pt.highPrice, 4) : '—'}
                      </td>
                      <td className="px-4 py-2 text-right">
                        {pt.lowPrice !== null ? formatNumber(pt.lowPrice, 4) : '—'}
                      </td>
                      <td className="px-4 py-2 text-right font-semibold">
                        {formatNumber(pt.price, 4)}
                      </td>
                      <td className="px-4 py-2 text-right">
                        {pt.volume !== null ? formatNumber(pt.volume, 2) : '—'}
                      </td>
                      <td className="px-4 py-2 text-[var(--ink-muted)]">{pt.source}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </div>
  );
}
