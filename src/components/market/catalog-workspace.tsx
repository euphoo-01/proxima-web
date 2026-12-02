'use client';

import Link from 'next/link';
import { useState, useTransition } from 'react';
import {
  ensureInstrumentFromApiAction,
  refreshInstrumentQuotesAction,
  refreshNbrbRatesAction,
  searchExternalInstrumentsAction,
  searchLocalInstrumentsAction,
} from '@/app/(workspace)/instruments/actions';
import { formatDateTimeRu, formatMoney } from '@/application/formatters';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/ui/status-badge';
import {
  formatInstrumentCategoryLabel,
  INSTRUMENT_CATEGORIES,
  type ExternalInstrumentCandidate,
  type InstrumentCategory,
  type MarketInstrumentRecord,
  type SearchInstrumentsPage,
} from '@/domain/market/types';

interface CatalogWorkspaceProps {
  initialPage: SearchInstrumentsPage;
}

const PAGE_LIMIT = 50;

function categoryTone(category: InstrumentCategory): 'accent' | 'gain' | 'warn' {
  if (category === 'ETF') return 'accent';
  if (category === 'Cryptocurrency') return 'warn';
  return 'gain';
}

export function CatalogWorkspace({ initialPage }: CatalogWorkspaceProps) {
  const [page, setPage] = useState<SearchInstrumentsPage>(initialPage);
  const [localQuery, setLocalQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<InstrumentCategory | null>(null);

  const [apiQuery, setApiQuery] = useState('');
  const [apiResults, setApiResults] = useState<ExternalInstrumentCandidate[]>([]);
  const [apiWarnings, setApiWarnings] = useState<string[]>([]);
  const [apiSearched, setApiSearched] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function loadLocalPage(
    nextQuery: string,
    nextCategory: InstrumentCategory | null,
    nextOffset: number
  ) {
    setError(null);
    startTransition(async () => {
      const res = await searchLocalInstrumentsAction({
        query: nextQuery,
        category: nextCategory,
        offset: nextOffset,
        limit: PAGE_LIMIT,
      });
      if (res.page) {
        setPage(res.page);
      } else {
        setError(res.error ?? 'Не удалось загрузить каталог Oracle.');
      }
    });
  }

  function handleCategorySwitch(cat: InstrumentCategory | null) {
    setSelectedCategory(cat);
    loadLocalPage(localQuery, cat, 0);
  }

  function handleApiSearch(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusyKey('api-search');
    startTransition(async () => {
      const res = await searchExternalInstrumentsAction(apiQuery, selectedCategory, 24);
      setBusyKey(null);
      setApiSearched(true);
      if (res.result) {
        setApiResults(res.result.items);
        setApiWarnings(res.result.warnings);
      } else {
        setError(res.error ?? 'Поиск по внешним API завершился ошибкой.');
      }
    });
  }

  function handleAddFromApi(candidate: ExternalInstrumentCandidate) {
    setError(null);
    setNotice(null);
    const key = `${candidate.source}:${candidate.ticker}:${candidate.currencyCode}`;
    setBusyKey(key);
    startTransition(async () => {
      const res = await ensureInstrumentFromApiAction(candidate, 90);
      setBusyKey(null);
      if (!res.result) {
        setError(res.error ?? 'Не удалось добавить инструмент.');
        return;
      }

      const synced = res.result;
      setNotice(
        `${synced.created ? 'Добавлен' : 'Найден'} инструмент ${synced.instrument.ticker} (${synced.instrument.currencyCode}); загружено баров: ${synced.syncedBars}.${synced.warning ? ` ${synced.warning}` : ''}`
      );
      loadLocalPage(localQuery, selectedCategory, 0);
    });
  }

  function handleRefreshQuotes(inst: MarketInstrumentRecord) {
    setError(null);
    setNotice(null);
    setBusyKey(`quote:${inst.instrumentId}`);
    startTransition(async () => {
      const res = await refreshInstrumentQuotesAction(inst.instrumentId, 90);
      setBusyKey(null);
      if (!res.result) {
        setError(res.error ?? 'Не удалось обновить котировки.');
        return;
      }
      const updated = res.result;
      setPage((prev) => ({
        ...prev,
        items: prev.items.map((item) =>
          item.instrumentId === updated.instrument.instrumentId ? updated.instrument : item
        ),
      }));
      setNotice(
        `Обновлено котировок для ${updated.instrument.ticker}: ${updated.syncedBars}.${updated.warning ? ` ${updated.warning}` : ''}`
      );
    });
  }

  function handleRefreshNbrb() {
    setError(null);
    setNotice(null);
    setBusyKey('nbrb');
    startTransition(async () => {
      const res = await refreshNbrbRatesAction(90);
      setBusyKey(null);
      if (!res.report) {
        setError(res.error ?? 'Не удалось загрузить курсы НБРБ.');
        return;
      }
      const warn = res.report.warnings.length > 0 ? ` (${res.report.warnings.join('; ')})` : '';
      setNotice(
        `Сохранено курсов НБРБ: ${res.report.syncedRates} (${res.report.currencies.join(', ') || 'нет данных'})${warn}.`
      );
    });
  }

  const startIndex = page.totalCount === 0 ? 0 : page.offset + 1;
  const endIndex = Math.min(page.offset + page.items.length, page.totalCount);

  return (
    <div className="space-y-8">
      {/* фильтр фиксированных категорий + курсы НБРБ */}
      <div className="flex flex-wrap items-center justify-between gap-4 border border-[var(--border)] bg-[var(--surface)] p-4">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleCategorySwitch(null)}
            className={`cursor-pointer border px-3.5 py-2 text-xs font-semibold tracking-wider uppercase ${
              selectedCategory === null
                ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)]'
                : 'border-[var(--border)] text-[var(--ink-muted)] hover:border-[var(--ink)] hover:text-[var(--ink)]'
            }`}
          >
            Все категории
          </button>
          {INSTRUMENT_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => handleCategorySwitch(cat)}
              className={`cursor-pointer border px-3.5 py-2 text-xs font-semibold tracking-wider uppercase ${
                selectedCategory === cat
                  ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)]'
                  : 'border-[var(--border)] text-[var(--ink-muted)] hover:border-[var(--ink)] hover:text-[var(--ink)]'
              }`}
            >
              {formatInstrumentCategoryLabel(cat)}
            </button>
          ))}
        </div>

        <Button
          type="button"
          variant="secondary"
          size="sm"
          loading={isPending && busyKey === 'nbrb'}
          onClick={handleRefreshNbrb}
        >
          Обновить курсы НБРБ (90 дн.)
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

      {/* блок 1: живой поиск по API Alpaca / Binance и загрузка на лету */}
      <section className="border border-[var(--border)] bg-[var(--surface)] p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-3">
          <div>
            <h2 className="text-sm font-semibold tracking-wider uppercase">
              Подгрузка инструментов по API (Alpaca · Binance)
            </h2>
            <p className="mt-1 text-xs text-[var(--ink-muted)]">
              Введите тикер или название (например, NVDA, VOO, ETH, SOL). Выбранный инструмент
              регистрируется в Oracle и подтягивает дневные котировки OHLCV.
            </p>
          </div>
        </div>

        <form onSubmit={handleApiSearch} className="mt-4 flex flex-wrap gap-3">
          <input
            value={apiQuery}
            onChange={(e) => setApiQuery(e.target.value)}
            placeholder="Тикер или название (NVDA, VOO, ETH, Apple...)"
            className="font-mono-tabular h-11 min-w-[260px] flex-1 border border-[var(--border)] bg-[var(--surface-elevated)] px-3.5 text-sm text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
          />
          <Button type="submit" loading={isPending && busyKey === 'api-search'}>
            Найти в Alpaca / Binance
          </Button>
        </form>

        {apiWarnings.length > 0 ? (
          <div className="mt-4 border border-[var(--warn)] bg-[var(--surface-elevated)] px-4 py-2.5 text-xs text-[var(--warn)]">
            {apiWarnings.join(' ')}
          </div>
        ) : null}

        {apiSearched && apiResults.length === 0 && apiWarnings.length === 0 ? (
          <div className="mt-4 text-xs text-[var(--ink-muted)]">
            По вашему запросу во внешних API подходящих инструментов не найдено.
          </div>
        ) : null}

        {apiResults.length > 0 ? (
          <div className="mt-4 overflow-x-auto border border-[var(--border)]">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--border)] bg-[var(--surface-elevated)] text-xs text-[var(--ink-muted)] uppercase">
                  <th className="px-4 py-2.5 font-medium">Тикер</th>
                  <th className="px-4 py-2.5 font-medium">Наименование</th>
                  <th className="px-4 py-2.5 font-medium">Категория</th>
                  <th className="px-4 py-2.5 font-medium">Биржа / API</th>
                  <th className="px-4 py-2.5 font-medium">Валюта</th>
                  <th className="px-4 py-2.5 text-right font-medium">Действие</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {apiResults.map((cand) => {
                  const key = `${cand.source}:${cand.ticker}:${cand.currencyCode}`;
                  return (
                    <tr key={key} className="hover:bg-[var(--surface-elevated)]">
                      <td className="font-mono-tabular px-4 py-2.5 font-semibold">{cand.ticker}</td>
                      <td className="px-4 py-2.5">{cand.name}</td>
                      <td className="px-4 py-2.5">
                        <StatusBadge tone={categoryTone(cand.instrumentType)}>
                          {formatInstrumentCategoryLabel(cand.instrumentType)}
                        </StatusBadge>
                      </td>
                      <td className="font-mono-tabular px-4 py-2.5 text-xs text-[var(--ink-muted)]">
                        {cand.exchange ?? '—'} · {cand.source}
                      </td>
                      <td className="font-mono-tabular px-4 py-2.5">{cand.currencyCode}</td>
                      <td className="px-4 py-2.5 text-right">
                        <Button
                          type="button"
                          size="sm"
                          loading={isPending && busyKey === key}
                          onClick={() => handleAddFromApi(cand)}
                        >
                          Добавить в Oracle и котировки
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>

      {/* блок 2: текущий каталог Oracle с пагинацией и обновлением котировок */}
      <section className="border border-[var(--border)] bg-[var(--surface)]">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)] px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold tracking-wider uppercase">
              Каталог в Oracle · {page.totalCount} инстр.
            </h2>
            <p className="font-mono-tabular mt-0.5 text-xs text-[var(--ink-muted)]">
              Показаны {startIndex}–{endIndex} из {page.totalCount}
            </p>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              loadLocalPage(localQuery, selectedCategory, 0);
            }}
            className="flex flex-wrap gap-2"
          >
            <input
              value={localQuery}
              onChange={(e) => setLocalQuery(e.target.value)}
              placeholder="Фильтр по тикеру или названию"
              className="font-mono-tabular h-9 w-64 border border-[var(--border)] bg-[var(--surface-elevated)] px-3 text-xs text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
            />
            <Button type="submit" variant="secondary" size="sm" disabled={isPending}>
              Найти в БД
            </Button>
          </form>
        </div>

        {page.items.length === 0 ? (
          <div className="p-6 text-sm text-[var(--ink-muted)]">
            В каталоге Oracle по заданному фильтру инструментов не найдено. Подгрузите нужный
            тикер через блок API выше.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--border)] bg-[var(--surface-elevated)] text-xs text-[var(--ink-muted)] uppercase">
                  <th className="px-4 py-2.5 font-medium">Тикер</th>
                  <th className="px-4 py-2.5 font-medium">Наименование</th>
                  <th className="px-4 py-2.5 font-medium">Категория</th>
                  <th className="px-4 py-2.5 font-medium">Биржа</th>
                  <th className="px-4 py-2.5 text-right font-medium">Последняя котировка</th>
                  <th className="px-4 py-2.5 font-medium">Источник / время</th>
                  <th className="px-4 py-2.5 text-right font-medium">Котировки</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {page.items.map((inst) => (
                  <tr key={inst.instrumentId} className="hover:bg-[var(--surface-elevated)]">
                    <td className="font-mono-tabular px-4 py-3 font-semibold">
                      <Link
                        href={`/instruments/${inst.instrumentId}`}
                        className="underline decoration-[var(--border)] underline-offset-4 hover:decoration-[var(--accent)]"
                      >
                        {inst.ticker}
                      </Link>
                    </td>
                    <td className="px-4 py-3">{inst.name}</td>
                    <td className="px-4 py-3">
                      <StatusBadge tone={categoryTone(inst.instrumentType)}>
                        {formatInstrumentCategoryLabel(inst.instrumentType)}
                      </StatusBadge>
                    </td>
                    <td className="font-mono-tabular px-4 py-3 text-xs text-[var(--ink-muted)]">
                      {inst.exchange ?? '—'}
                    </td>
                    <td className="font-mono-tabular px-4 py-3 text-right font-semibold">
                      {inst.lastPrice !== null
                        ? formatMoney(inst.lastPrice, inst.currencyCode, 4)
                        : 'Нет котировок'}
                    </td>
                    <td className="font-mono-tabular px-4 py-3 text-xs text-[var(--ink-muted)]">
                      {inst.lastPriceSource
                        ? `${inst.lastPriceSource} · ${formatDateTimeRu(inst.lastPriceTime)}`
                        : '—'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        loading={isPending && busyKey === `quote:${inst.instrumentId}`}
                        onClick={() => handleRefreshQuotes(inst)}
                      >
                        Обновить 90 дн.
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {page.totalCount > PAGE_LIMIT ? (
          <div className="flex items-center justify-between border-t border-[var(--border)] px-5 py-3">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={page.offset === 0 || isPending}
              onClick={() =>
                loadLocalPage(localQuery, selectedCategory, Math.max(0, page.offset - PAGE_LIMIT))
              }
            >
              Назад
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={page.offset + PAGE_LIMIT >= page.totalCount || isPending}
              onClick={() => loadLocalPage(localQuery, selectedCategory, page.offset + PAGE_LIMIT)}
            >
              Вперёд
            </Button>
          </div>
        ) : null}
      </section>
    </div>
  );
}
