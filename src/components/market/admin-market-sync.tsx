'use client';

import { useState, useTransition } from 'react';
import {
  adminSyncCatalogAction,
  refreshNbrbRatesAction,
} from '@/app/(workspace)/instruments/actions';
import { Button } from '@/components/ui/button';
import {
  formatInstrumentCategoryLabel,
  INSTRUMENT_CATEGORIES,
  type InstrumentCategory,
} from '@/domain/market/types';

export function AdminMarketSync() {
  const [category, setCategory] = useState<InstrumentCategory | ''>('');
  const [limit, setLimit] = useState(40);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleSyncCatalog() {
    setError(null);
    setMessage(null);
    startTransition(async () => {
      const res = await adminSyncCatalogAction({
        category: category === '' ? null : category,
        limit,
      });
      if (!res.report) {
        setError(res.error ?? 'Не удалось синхронизировать каталог.');
        return;
      }
      const warn = res.report.warnings.length > 0 ? ` Предупреждения: ${res.report.warnings.join('; ')}` : '';
      setMessage(
        `Синхронизация каталога завершена: обработано ${res.report.requested}, добавлено новых ${res.report.created}, уже в БД ${res.report.existing}.${warn}`
      );
    });
  }

  function handleSyncNbrb() {
    setError(null);
    setMessage(null);
    startTransition(async () => {
      const res = await refreshNbrbRatesAction(90);
      if (!res.report) {
        setError(res.error ?? 'Не удалось загрузить курсы НБРБ.');
        return;
      }
      const warn = res.report.warnings.length > 0 ? ` (${res.report.warnings.join('; ')})` : '';
      setMessage(
        `Загружено курсов НБРБ за 90 дней: ${res.report.syncedRates} (${res.report.currencies.join(', ') || 'пусто'})${warn}.`
      );
    });
  }

  return (
    <section className="border border-[var(--border)] bg-[var(--surface)] p-6">
      <h2 className="border-b border-[var(--border)] pb-3 text-sm font-semibold tracking-wider uppercase">
        Синхронизация каталога инструментов (Alpaca / Binance) и курсов НБРБ
      </h2>
      <p className="mt-2 text-xs text-[var(--ink-muted)]">
        Категории фиксированы: <span className="font-mono-tabular">Stock</span>,{' '}
        <span className="font-mono-tabular">ETF</span> (Alpaca) и{' '}
        <span className="font-mono-tabular">Cryptocurrency</span> (Binance). Количество
        инструментов не ограничено и расширяется из API.
      </p>

      <div className="mt-4 flex flex-wrap items-end gap-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="admin-sync-category" className="text-xs font-medium tracking-wider uppercase">
            Категория
          </label>
          <select
            id="admin-sync-category"
            value={category}
            onChange={(e) => setCategory(e.target.value as InstrumentCategory | '')}
            className="h-10 border border-[var(--border)] bg-[var(--surface-elevated)] px-3 text-xs text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
          >
            <option value="">Все 3 категории (Alpaca + Binance)</option>
            {INSTRUMENT_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {formatInstrumentCategoryLabel(cat)} ({cat})
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="admin-sync-limit" className="text-xs font-medium tracking-wider uppercase">
            Пакет (шт.)
          </label>
          <select
            id="admin-sync-limit"
            value={limit}
            onChange={(e) => setLimit(Number(e.target.value))}
            className="font-mono-tabular h-10 border border-[var(--border)] bg-[var(--surface-elevated)] px-3 text-xs text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
          >
            <option value={25}>25</option>
            <option value={50}>50</option>
            <option value={100}>100</option>
          </select>
        </div>

        <Button type="button" loading={isPending} onClick={handleSyncCatalog}>
          Синхронизировать каталог по API
        </Button>

        <Button type="button" variant="secondary" loading={isPending} onClick={handleSyncNbrb}>
          Загрузить курсы НБРБ (USD/EUR)
        </Button>
      </div>

      {error ? (
        <div
          role="alert"
          className="mt-4 border border-[var(--loss)] bg-[var(--surface-elevated)] px-4 py-3 text-xs text-[var(--loss)]"
        >
          {error}
        </div>
      ) : null}
      {message ? (
        <div
          role="status"
          className="mt-4 border border-[var(--gain)] bg-[var(--surface-elevated)] px-4 py-3 text-xs text-[var(--gain)]"
        >
          {message}
        </div>
      ) : null}
    </section>
  );
}
