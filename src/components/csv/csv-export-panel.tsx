'use client';

import { useState, useTransition } from 'react';
import { inspectCsvExportAction, type InspectExportResult } from '@/app/(workspace)/csv/actions';
import { toDateTimeLocalValue } from '@/application/formatters';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

interface CsvExportPanelProps {
  portfolioId: string;
}

function localToIso(value: string): string | null {
  if (!value.trim()) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function CsvExportPanel({ portfolioId }: CsvExportPanelProps) {
  const [fromLocal, setFromLocal] = useState('');
  const [toLocal, setToLocal] = useState('');
  const [inspectResult, setInspectResult] = useState<InspectExportResult | null>(null);
  const [isPending, startTransition] = useTransition();

  const fromIso = localToIso(fromLocal);
  const toIso = localToIso(toLocal);

  function buildDownloadUrl(): string {
    const params = new URLSearchParams({ portfolioId });
    if (fromIso) params.set('from', fromIso);
    if (toIso) params.set('to', toIso);
    return `/api/csv/export?${params.toString()}`;
  }

  function applyPresetDays(days: number | null) {
    setInspectResult(null);
    if (days === null) {
      setFromLocal('');
      setToLocal('');
      return;
    }
    const now = new Date();
    const start = new Date(now.getTime() - days * 86_400_000);
    setFromLocal(toDateTimeLocalValue(start.toISOString()));
    setToLocal(toDateTimeLocalValue(now.toISOString()));
  }

  function applyCurrentYear() {
    setInspectResult(null);
    const now = new Date();
    const start = new Date(Date.UTC(now.getUTCFullYear(), 0, 1, 0, 0, 0));
    setFromLocal(toDateTimeLocalValue(start.toISOString()));
    setToLocal(toDateTimeLocalValue(now.toISOString()));
  }

  function handleInspect() {
    startTransition(async () => {
      const res = await inspectCsvExportAction({
        portfolioId,
        fromDateIso: fromIso,
        toDateIso: toIso,
      });
      setInspectResult(res);
    });
  }

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
      <section className="border border-[var(--border)] bg-[var(--surface)] p-6 xl:col-span-7">
        <h2 className="border-b border-[var(--border)] pb-3 text-sm font-semibold tracking-wider uppercase">
          Экспорт операций за период
        </h2>

        <div className="mt-5 space-y-5">
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={() => applyPresetDays(null)}>
              Весь период
            </Button>
            <Button type="button" variant="secondary" size="sm" onClick={() => applyPresetDays(30)}>
              Последние 30 дней
            </Button>
            <Button type="button" variant="secondary" size="sm" onClick={applyCurrentYear}>
              С начала года
            </Button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              name="exportFrom"
              type="datetime-local"
              label="С даты (опционально)"
              value={fromLocal}
              onChange={(e) => {
                setFromLocal(e.target.value);
                setInspectResult(null);
              }}
            />
            <Input
              name="exportTo"
              type="datetime-local"
              label="По дату (опционально)"
              value={toLocal}
              onChange={(e) => {
                setToLocal(e.target.value);
                setInspectResult(null);
              }}
            />
          </div>

          {inspectResult?.error ? (
            <div
              role="alert"
              className="border border-[var(--loss)] bg-[var(--surface-elevated)] px-4 py-3 text-xs text-[var(--loss)]"
            >
              {inspectResult.error}
            </div>
          ) : null}

          {inspectResult && !inspectResult.error ? (
            <div className="space-y-3 border border-[var(--border)] bg-[var(--surface-elevated)] p-4">
              <div className="font-mono-tabular flex flex-wrap gap-4 text-xs">
                <span>
                  Выгружаемых операций: <strong>{inspectResult.rowCount ?? 0}</strong>
                </span>
                <span className="text-[var(--ink-muted)]">
                  Пропущено ног FX-обмена: {inspectResult.fxSkippedCount ?? 0}
                </span>
                <span className="text-[var(--ink-muted)]">
                  Размер: {inspectResult.charLength ?? 0} симв.
                </span>
              </div>

              {inspectResult.previewLines && inspectResult.previewLines.length > 0 ? (
                <pre className="font-mono-tabular overflow-x-auto border border-[var(--border)] bg-[var(--surface)] p-3 text-[11px] leading-relaxed text-[var(--ink)]">
                  {inspectResult.previewLines.join('\n')}
                </pre>
              ) : null}
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" variant="secondary" loading={isPending} onClick={handleInspect}>
              Проверить выгрузку
            </Button>
            <a
              href={buildDownloadUrl()}
              download
              className="inline-flex h-11 items-center justify-center border border-[var(--accent)] bg-[var(--accent)] px-5 text-sm font-semibold text-[var(--accent-ink)] transition-opacity duration-150 hover:opacity-90"
            >
              Скачать CSV (UTF-8 без BOM)
            </a>
          </div>
        </div>
      </section>

      <aside className="border border-[var(--border)] bg-[var(--surface)] p-6 xl:col-span-5">
        <h2 className="border-b border-[var(--border)] pb-3 text-sm font-semibold tracking-wider uppercase">
          Спецификация файла выгрузки
        </h2>
        <div className="mt-4 space-y-3 text-xs leading-relaxed text-[var(--ink-muted)]">
          <p>
            Oracle <span className="font-mono-tabular text-[var(--ink)]">pkg_csv.export_transactions</span>{' '}
            формирует канонический 10-колоночный CSV без BOM в кодировке UTF-8 с окончаниями строк
            CRLF и точностью чисел до 10 знаков — файл подходит для точного обратного импорта в
            новый портфель.
          </p>
          <p>
            Неделимые ноги валютного обмена (<span className="font-mono-tabular">FxDebit</span> /{' '}
            <span className="font-mono-tabular">FxCredit</span>) не экспортируются как обычные
            строки CSV; их количество честно отображается в счётчике пропущенных FX-операций.
          </p>
          <div className="border border-[var(--warn)] bg-[var(--surface-elevated)] p-3 text-[var(--warn)]">
            Открывая файл в Excel или Calc, импортируйте строковые колонки как текст: значения с
            начальными символами формул не модифицируются ради точности обратного импорта.
          </div>
        </div>
      </aside>
    </div>
  );
}
