'use client';

import { useMemo, useState, useTransition } from 'react';
import {
  ensureInstrumentFromApiAction,
  searchExternalInstrumentsAction,
} from '@/app/(workspace)/instruments/actions';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/ui/status-badge';
import type { InstrumentItem } from '@/domain/catalog/types';
import {
  formatInstrumentCategoryLabel,
  INSTRUMENT_CATEGORIES,
  type ExternalInstrumentCandidate,
  type InstrumentCategory,
} from '@/domain/market/types';

interface InstrumentPickerProps {
  instruments: InstrumentItem[];
  selectedInstrumentId: string;
  onSelect: (instrument: InstrumentItem) => void;
}

export function InstrumentPicker({
  instruments,
  selectedInstrumentId,
  onSelect,
}: InstrumentPickerProps) {
  const [categoryFilter, setCategoryFilter] = useState<InstrumentCategory | null>(null);
  const [searchText, setSearchText] = useState('');
  const [apiCandidates, setApiCandidates] = useState<ExternalInstrumentCandidate[]>([]);
  const [apiWarnings, setApiWarnings] = useState<string[]>([]);
  const [apiError, setApiError] = useState<string | null>(null);
  const [apiOpen, setApiOpen] = useState(false);
  const [isPending, startTransition] = useTransition();

  const filteredLocal = useMemo(() => {
    const q = searchText.trim().toUpperCase();
    return instruments.filter((inst) => {
      if (categoryFilter && inst.instrumentType !== categoryFilter) return false;
      if (!q) return true;
      return inst.ticker.toUpperCase().includes(q) || inst.name.toUpperCase().includes(q);
    });
  }, [instruments, categoryFilter, searchText]);

  const effectiveValue = filteredLocal.some((i) => i.instrumentId === selectedInstrumentId)
    ? selectedInstrumentId
    : (filteredLocal[0]?.instrumentId ?? selectedInstrumentId);

  function handleSearchApi() {
    setApiError(null);
    setApiWarnings([]);
    setApiOpen(true);
    startTransition(async () => {
      const res = await searchExternalInstrumentsAction(searchText, categoryFilter, 12);
      if (!res.result) {
        setApiError(res.error ?? 'Ошибка обращения к внешним API.');
        return;
      }
      setApiCandidates(res.result.items);
      setApiWarnings(res.result.warnings);
    });
  }

  function handlePickCandidate(candidate: ExternalInstrumentCandidate) {
    setApiError(null);
    startTransition(async () => {
      const res = await ensureInstrumentFromApiAction(candidate, 90);
      if (!res.result) {
        setApiError(res.error ?? 'Не удалось подгрузить инструмент.');
        return;
      }
      const rec = res.result.instrument;
      onSelect({
        instrumentId: rec.instrumentId,
        ticker: rec.ticker,
        name: rec.name,
        currencyCode: rec.currencyCode,
        instrumentType: rec.instrumentType,
      });
      setApiOpen(false);
      setSearchText('');
    });
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium tracking-wider uppercase">Инструмент и категория</span>
        <div className="flex flex-wrap gap-1">
          <button
            type="button"
            onClick={() => setCategoryFilter(null)}
            className={`cursor-pointer border px-2 py-0.5 text-[11px] uppercase ${
              categoryFilter === null
                ? 'border-[var(--accent)] bg-[var(--accent)] font-semibold text-[var(--accent-ink)]'
                : 'border-[var(--border)] text-[var(--ink-muted)]'
            }`}
          >
            Все
          </button>
          {INSTRUMENT_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`cursor-pointer border px-2 py-0.5 text-[11px] uppercase ${
                categoryFilter === cat
                  ? 'border-[var(--accent)] bg-[var(--accent)] font-semibold text-[var(--accent-ink)]'
                  : 'border-[var(--border)] text-[var(--ink-muted)]'
              }`}
            >
              {formatInstrumentCategoryLabel(cat)}
            </button>
          ))}
        </div>
      </div>

      <div className="flex gap-2">
        <input
          type="text"
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
          placeholder="Фильтр или тикер для API (NVDA, VOO, ETH)..."
          className="font-mono-tabular h-10 flex-1 border border-[var(--border)] bg-[var(--surface-elevated)] px-3 text-xs text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
        />
        <Button
          type="button"
          variant="secondary"
          size="sm"
          loading={isPending}
          onClick={handleSearchApi}
        >
          Искать в API
        </Button>
      </div>

      <select
        id="trade-instrument"
        name="instrumentId"
        value={effectiveValue}
        onChange={(e) => {
          const picked = instruments.find((i) => i.instrumentId === e.target.value);
          if (picked) onSelect(picked);
        }}
        className="font-mono-tabular h-11 w-full border border-[var(--border)] bg-[var(--surface-elevated)] px-3 text-sm text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
      >
        {filteredLocal.length === 0 ? (
          <option value={selectedInstrumentId}>Нет совпадений в БД — нажмите «Искать в API»</option>
        ) : (
          filteredLocal.map((inst) => (
            <option key={inst.instrumentId} value={inst.instrumentId}>
              {inst.ticker} ({inst.currencyCode}) · {formatInstrumentCategoryLabel(inst.instrumentType)} ·{' '}
              {inst.name}
            </option>
          ))
        )}
      </select>

      {apiError ? (
        <div role="alert" className="border border-[var(--loss)] px-3 py-2 text-xs text-[var(--loss)]">
          {apiError}
        </div>
      ) : null}

      {apiOpen ? (
        <div className="border border-[var(--border)] bg-[var(--surface-elevated)] p-3">
          <div className="mb-2 flex items-center justify-between text-[11px] font-medium tracking-wider text-[var(--ink-muted)] uppercase">
            <span>Результаты Alpaca / Binance ({apiCandidates.length})</span>
            <button
              type="button"
              onClick={() => setApiOpen(false)}
              className="cursor-pointer underline underline-offset-4 hover:text-[var(--ink)]"
            >
              Скрыть
            </button>
          </div>

          {apiWarnings.length > 0 ? (
            <p className="mb-2 text-xs text-[var(--warn)]">{apiWarnings.join(' ')}</p>
          ) : null}

          {apiCandidates.length === 0 ? (
            <p className="text-xs text-[var(--ink-muted)]">
              Подходящих тикеров во внешних API не найдено.
            </p>
          ) : (
            <div className="max-h-56 divide-y divide-[var(--border)] overflow-y-auto border border-[var(--border)] bg-[var(--surface)]">
              {apiCandidates.map((cand) => (
                <div
                  key={`${cand.source}:${cand.ticker}:${cand.currencyCode}`}
                  className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-mono-tabular flex items-center gap-2 font-semibold">
                      <span>{cand.ticker}</span>
                      <StatusBadge tone="neutral">
                        {formatInstrumentCategoryLabel(cand.instrumentType)}
                      </StatusBadge>
                      <span className="text-[var(--ink-muted)]">{cand.currencyCode}</span>
                    </div>
                    <div className="truncate text-[var(--ink-muted)]">{cand.name}</div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    loading={isPending}
                    onClick={() => handlePickCandidate(cand)}
                  >
                    Выбрать
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
