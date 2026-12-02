'use client';

import Link from 'next/link';
import { useState, useTransition } from 'react';
import {
  commitCsvBatchAction,
  correctCsvRowAction,
  previewCsvAction,
  validateCsvBatchAction,
} from '@/app/(workspace)/csv/actions';
import { formatDateTimeRu, formatMoney, formatQty } from '@/application/formatters';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/ui/status-badge';
import type { InstrumentItem } from '@/domain/catalog/types';
import type { CsvBatchSnapshot, CsvImportRow } from '@/domain/csv/types';

interface CsvImportPanelProps {
  portfolioId: string;
  instruments: InstrumentItem[];
  onImported: () => void;
  onOpenDuplicates: () => void;
}

const CANONICAL_HEADER =
  'trade_date,ticker,name,type,quantity,price,currency,fee,amount,operation_order';

const SAMPLE_TEMPLATE = [
  CANONICAL_HEADER,
  '2026-11-01T10:00:00Z,,,Deposit,0,0,USD,0,10000,0',
  '2026-11-02T14:30:00Z,AAPL,"Apple Inc.",Buy,5,180.50,USD,1.50,902.50,0',
].join('\r\n');

function batchStatusLabel(status: CsvBatchSnapshot['status']): string {
  switch (status) {
    case 'Preview':
      return 'Черновик';
    case 'Validated':
      return 'Проверен';
    case 'Imported':
      return 'Импортирован';
  }
}

function batchStatusTone(status: CsvBatchSnapshot['status']): 'warn' | 'accent' | 'gain' {
  if (status === 'Validated') return 'accent';
  if (status === 'Imported') return 'gain';
  return 'warn';
}

function CsvRowEditor({
  row,
  batchLocked,
  disabled,
  onSave,
}: {
  row: CsvImportRow;
  batchLocked: boolean;
  disabled: boolean;
  onSave: (rowNumber: number, rawData: string) => Promise<boolean>;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(row.rawData);

  return (
    <tr className="align-top hover:bg-[var(--surface-elevated)]">
      <td className="font-mono-tabular px-4 py-3 text-xs">#{row.rowNumber}</td>
      <td className="font-mono-tabular px-4 py-3 text-xs text-[var(--ink-muted)]">
        {row.executionOrder !== null ? `#${row.executionOrder}` : '—'}
      </td>
      <td className="px-4 py-3">
        <StatusBadge tone={row.validationStatus === 'Valid' ? 'gain' : 'loss'}>
          {row.validationStatus === 'Valid' ? 'Valid' : 'Invalid'}
        </StatusBadge>
      </td>
      <td className="px-4 py-3 text-xs">
        {row.parsed ? (
          <div className="space-y-1">
            <div className="font-mono-tabular flex flex-wrap items-center gap-2">
              <span className="font-semibold text-[var(--ink)]">{row.parsed.type}</span>
              {row.parsed.ticker ? <span>{row.parsed.ticker}</span> : null}
              <span>{formatDateTimeRu(row.parsed.tradeDate)}</span>
              <span className="text-[var(--ink-muted)]">порядок {row.parsed.operationOrder}</span>
            </div>
            <div className="font-mono-tabular text-[var(--ink-muted)]">
              {row.parsed.type === 'Buy' || row.parsed.type === 'Sell' ? (
                <>
                  {formatQty(row.parsed.quantity)} ×{' '}
                  {formatMoney(row.parsed.price, row.parsed.currency, 4)} ={' '}
                  <span className="text-[var(--ink)]">
                    {formatMoney(row.parsed.amount, row.parsed.currency)}
                  </span>
                </>
              ) : (
                <span className="text-[var(--ink)]">
                  {formatMoney(row.parsed.amount, row.parsed.currency)}
                </span>
              )}
              {row.parsed.fee > 0
                ? ` · ком. ${formatMoney(row.parsed.fee, row.parsed.currency, 4)}`
                : ''}
            </div>
          </div>
        ) : (
          <span className="font-mono-tabular text-[var(--ink-muted)] break-all">{row.rawData}</span>
        )}

        {row.errorMessage ? (
          <div className="mt-2 border border-[var(--loss)] bg-[var(--surface-elevated)] px-2.5 py-1.5 text-xs text-[var(--loss)]">
            {row.errorMessage}
          </div>
        ) : null}

        {editing ? (
          <div className="mt-3 space-y-2 border border-[var(--border)] bg-[var(--surface-elevated)] p-3">
            <label
              htmlFor={`csv-row-edit-${row.rowNumber}`}
              className="block text-[11px] font-medium tracking-wider text-[var(--ink-muted)] uppercase"
            >
              Исходная CSV-запись (поддерживаются кавычки и переносы строк)
            </label>
            <textarea
              id={`csv-row-edit-${row.rowNumber}`}
              rows={2}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              className="font-mono-tabular w-full border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
            />
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                disabled={disabled}
                onClick={async () => {
                  const ok = await onSave(row.rowNumber, draft);
                  if (ok) setEditing(false);
                }}
              >
                Сохранить строку
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setDraft(row.rawData);
                  setEditing(false);
                }}
              >
                Отмена
              </Button>
            </div>
          </div>
        ) : null}
      </td>
      <td className="px-4 py-3 text-right">
        {!batchLocked ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={disabled}
            onClick={() => {
              setDraft(row.rawData);
              setEditing((prev) => !prev);
            }}
          >
            {editing ? 'Свернуть' : 'Исправить'}
          </Button>
        ) : (
          <span className="font-mono-tabular text-xs text-[var(--ink-muted)]">Зафиксировано</span>
        )}
      </td>
    </tr>
  );
}

export function CsvImportPanel({
  portfolioId,
  instruments,
  onImported,
  onOpenDuplicates,
}: CsvImportPanelProps) {
  const [fileName, setFileName] = useState('operations.csv');
  const [content, setContent] = useState('');
  const [snapshot, setSnapshot] = useState<CsvBatchSnapshot | null>(null);
  const [sortBy, setSortBy] = useState<'row' | 'chrono'>('row');
  const [error, setError] = useState<string | null>(null);
  const [canResumeDraft, setCanResumeDraft] = useState(false);
  const [alreadyImportedNotice, setAlreadyImportedNotice] = useState(false);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  async function handleFileSelect(file: File | undefined) {
    if (!file) return;
    // читаем байты без удаления bom, чтобы sha-256 в oracle совпадал с исходным файлом
    const buffer = await file.arrayBuffer();
    const decoded = new TextDecoder('utf-8', { ignoreBOM: true }).decode(buffer);
    setFileName(file.name);
    setContent(decoded);
    setError(null);
    setCanResumeDraft(false);
    setAlreadyImportedNotice(false);
    setInfoMessage(null);
  }

  function runPreview(resume: boolean) {
    setError(null);
    setInfoMessage(null);
    startTransition(async () => {
      const res = await previewCsvAction({ portfolioId, fileName, content, resume });
      if (res.snapshot) {
        setSnapshot(res.snapshot);
        setCanResumeDraft(false);
        setAlreadyImportedNotice(false);
        setInfoMessage(
          resume
            ? `Восстановлен сохранённый черновик пакета (${res.snapshot.totalRows} строк).`
            : `Файл разобран в Oracle: ${res.snapshot.validCount} корректных, ${res.snapshot.invalidCount} с ошибками.`
        );
        return;
      }

      if (res.errorCode === 'CSV_FILE_ALREADY_EXISTS') {
        if (resume) {
          setCanResumeDraft(false);
          setAlreadyImportedNotice(true);
          setError(
            'Этот CSV-файл уже полностью импортирован в данный портфель — повторный импорт заблокирован Oracle (-20601).'
          );
        } else {
          setCanResumeDraft(true);
          setAlreadyImportedNotice(false);
          setError(
            'Файл с таким содержимым уже загружался в этот портфель. Вы можете восстановить незавершённый черновик.'
          );
        }
        return;
      }

      setCanResumeDraft(false);
      setAlreadyImportedNotice(false);
      setError(res.error ?? 'Не удалось загрузить CSV.');
    });
  }

  async function handleSaveRow(rowNumber: number, rawData: string): Promise<boolean> {
    if (!snapshot) return false;
    setError(null);
    setInfoMessage(null);

    return new Promise((resolve) => {
      startTransition(async () => {
        const res = await correctCsvRowAction({
          batchId: snapshot.batchId,
          rowNumber,
          rawData,
        });
        if (res.snapshot) {
          setSnapshot(res.snapshot);
          setInfoMessage(
            `Строка #${rowNumber} обновлена и перепроверена. Нажмите «Проверить весь пакет» перед импортом.`
          );
          resolve(true);
          return;
        }
        setError(res.error ?? 'Не удалось сохранить исправление строки.');
        resolve(false);
      });
    });
  }

  function handleValidateBatch() {
    if (!snapshot) return;
    setError(null);
    setInfoMessage(null);
    startTransition(async () => {
      const res = await validateCsvBatchAction(snapshot.batchId);
      if (res.snapshot) {
        setSnapshot(res.snapshot);
        if (res.snapshot.status === 'Validated') {
          setInfoMessage(
            'Симуляция всей истории FIFO и денежных остатков в Oracle пройдена. Пакет готов к импорту.'
          );
        } else {
          setError(
            res.snapshot.historyError ??
              'Симуляция истории выявила ошибку. Проверьте сообщения в строках.'
          );
        }
        return;
      }
      setError(res.error ?? 'Проверка пакета не пройдена.');
    });
  }

  function handleCommitBatch() {
    if (!snapshot) return;
    setError(null);
    setInfoMessage(null);
    startTransition(async () => {
      const res = await commitCsvBatchAction(snapshot.batchId);
      if (res.snapshot) {
        setSnapshot(res.snapshot);
        setInfoMessage(
          `Атомарно импортировано операций: ${res.snapshot.totalRows}. Журнал и FIFO обновлены.`
        );
        onImported();
        return;
      }
      setError(res.error ?? 'Не удалось применить пакет CSV.');
    });
  }

  function downloadTemplate() {
    const blob = new Blob([SAMPLE_TEMPLATE + '\r\n'], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'proxima-import-template.csv';
    link.click();
    URL.revokeObjectURL(url);
  }

  const displayedRows = snapshot
    ? [...snapshot.rows].sort((a, b) => {
        if (sortBy === 'chrono') {
          const ao = a.executionOrder ?? Number.MAX_SAFE_INTEGER;
          const bo = b.executionOrder ?? Number.MAX_SAFE_INTEGER;
          if (ao !== bo) return ao - bo;
        }
        return a.rowNumber - b.rowNumber;
      })
    : [];

  return (
    <div className="space-y-6">
      <section className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="border border-[var(--border)] bg-[var(--surface)] p-6 xl:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-3">
            <h2 className="text-sm font-semibold tracking-wider uppercase">
              Загрузка файла на серверную проверку
            </h2>
            <Button type="button" variant="secondary" size="sm" onClick={downloadTemplate}>
              Скачать шаблон CSV
            </Button>
          </div>

          <div className="mt-5 space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="csv-file-input"
                  className="text-xs font-medium tracking-wider uppercase"
                >
                  Файл CSV (UTF-8)
                </label>
                <input
                  id="csv-file-input"
                  type="file"
                  accept=".csv,text/csv"
                  onChange={(e) => void handleFileSelect(e.target.files?.[0])}
                  className="font-mono-tabular flex h-11 w-full items-center border border-[var(--border)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)] file:mr-3 file:border file:border-[var(--border)] file:bg-[var(--surface)] file:px-2.5 file:py-1 file:text-xs file:text-[var(--ink)]"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="csv-file-name"
                  className="text-xs font-medium tracking-wider uppercase"
                >
                  Имя пакета в журнале
                </label>
                <input
                  id="csv-file-name"
                  value={fileName}
                  onChange={(e) => setFileName(e.target.value)}
                  className="font-mono-tabular h-11 border border-[var(--border)] bg-[var(--surface-elevated)] px-3 text-sm text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="csv-raw-content"
                  className="text-xs font-medium tracking-wider uppercase"
                >
                  Содержимое CSV (до 1000 строк / 262 144 символов)
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setFileName('sample-operations.csv');
                    setContent(SAMPLE_TEMPLATE);
                    setError(null);
                    setCanResumeDraft(false);
                    setAlreadyImportedNotice(false);
                  }}
                  className="text-xs text-[var(--ink-muted)] underline underline-offset-4 hover:text-[var(--ink)]"
                >
                  Вставить пример
                </button>
              </div>
              <textarea
                id="csv-raw-content"
                rows={7}
                value={content}
                onChange={(e) => {
                  setContent(e.target.value);
                  setCanResumeDraft(false);
                  setAlreadyImportedNotice(false);
                }}
                placeholder={CANONICAL_HEADER}
                className="font-mono-tabular w-full border border-[var(--border)] bg-[var(--surface-elevated)] p-3 text-xs leading-relaxed text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>

            {error ? (
              <div
                role="alert"
                className="space-y-3 border border-[var(--loss)] bg-[var(--surface-elevated)] p-4 text-xs text-[var(--loss)]"
              >
                <p>{error}</p>
                {canResumeDraft ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    loading={isPending}
                    onClick={() => runPreview(true)}
                  >
                    Открыть незавершённый черновик
                  </Button>
                ) : null}
                {alreadyImportedNotice ? (
                  <p className="text-[var(--ink-muted)]">
                    Если загружались похожие сделки из другого файла, проверьте вкладку «Разбор
                    дубликатов».
                  </p>
                ) : null}
              </div>
            ) : null}

            {infoMessage ? (
              <div
                role="status"
                className="border border-[var(--gain)] bg-[var(--surface-elevated)] px-4 py-3 text-xs text-[var(--gain)]"
              >
                {infoMessage}
              </div>
            ) : null}

            <div className="flex flex-wrap gap-3">
              <Button
                type="button"
                disabled={!content.trim()}
                loading={isPending}
                onClick={() => runPreview(false)}
              >
                Загрузить на предпросмотр в Oracle
              </Button>
              {snapshot ? (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={isPending}
                  onClick={() => {
                    setSnapshot(null);
                    setInfoMessage(null);
                    setError(null);
                  }}
                >
                  Сбросить текущий предпросмотр
                </Button>
              ) : null}
            </div>
          </div>
        </div>

        {/* краткая памятка по каноническому формату */}
        <aside className="border border-[var(--border)] bg-[var(--surface)] p-6 xl:col-span-5">
          <h2 className="border-b border-[var(--border)] pb-3 text-sm font-semibold tracking-wider uppercase">
            Требования формата RFC-4180
          </h2>
          <div className="mt-4 space-y-3 text-xs leading-relaxed text-[var(--ink-muted)]">
            <p>
              Канонический заголовок из 10 колонок (или прежний 8-колоночный вариант для{' '}
              <span className="font-mono-tabular text-[var(--ink)]">Buy/Sell</span>):
            </p>
            <div className="font-mono-tabular overflow-x-auto border border-[var(--border)] bg-[var(--surface-elevated)] p-2.5 text-[11px] text-[var(--ink)]">
              {CANONICAL_HEADER}
            </div>
            <ul className="list-disc space-y-1.5 pl-4">
              <li>
                Дата в ISO-8601 с поясом:{' '}
                <span className="font-mono-tabular text-[var(--ink)]">2026-11-10T12:00:00Z</span>{' '}
                или <span className="font-mono-tabular text-[var(--ink)]">+03:00</span>.
              </li>
              <li>
                Типы: <span className="font-mono-tabular text-[var(--ink)]">Deposit</span>,{' '}
                <span className="font-mono-tabular text-[var(--ink)]">Withdrawal</span>,{' '}
                <span className="font-mono-tabular text-[var(--ink)]">Buy</span>,{' '}
                <span className="font-mono-tabular text-[var(--ink)]">Sell</span>. Для денежных
                операций тикер пустой, <span className="font-mono-tabular">quantity=0</span>,{' '}
                <span className="font-mono-tabular">price=0</span>.
              </li>
              <li>
                <span className="font-mono-tabular text-[var(--ink)]">operation_order</span> — целое
                число ≥ 0 для точного порядка событий в одну дату.
              </li>
              <li>
                Десятичный разделитель — точка; для{' '}
                <span className="font-mono-tabular">Buy/Sell</span> проверяется пара{' '}
                <span className="font-mono-tabular">ticker + currency</span> из каталога Oracle.
              </li>
            </ul>

            <div className="border-t border-[var(--border)] pt-3">
              <div className="mb-1.5 text-[11px] font-medium tracking-wider text-[var(--ink)] uppercase">
                Доступные инструменты каталога
              </div>
              <div className="font-mono-tabular flex flex-wrap gap-1.5">
                {instruments.map((inst) => (
                  <span
                    key={inst.instrumentId}
                    className="border border-[var(--border)] bg-[var(--surface-elevated)] px-2 py-0.5 text-[11px] text-[var(--ink)]"
                  >
                    {inst.ticker}/{inst.currencyCode}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </aside>
      </section>

      {/* таблица staged-строк пакета */}
      {snapshot ? (
        <section className="border border-[var(--border)] bg-[var(--surface)]">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)] px-5 py-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="text-sm font-semibold tracking-wider uppercase">
                  Пакет CSV · {snapshot.batchId.slice(0, 8)}
                </h2>
                <StatusBadge tone={batchStatusTone(snapshot.status)}>
                  {batchStatusLabel(snapshot.status)}
                </StatusBadge>
              </div>
              <div className="font-mono-tabular text-xs text-[var(--ink-muted)]">
                Строк: {snapshot.totalRows} · Корректных: {snapshot.validCount} · С ошибками:{' '}
                {snapshot.invalidCount}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setSortBy('row')}
                className={`border px-3 py-1.5 text-xs ${
                  sortBy === 'row'
                    ? 'border-[var(--ink)] bg-[var(--surface-elevated)] font-semibold text-[var(--ink)]'
                    : 'border-[var(--border)] text-[var(--ink-muted)]'
                }`}
              >
                По номеру строки
              </button>
              <button
                type="button"
                onClick={() => setSortBy('chrono')}
                className={`border px-3 py-1.5 text-xs ${
                  sortBy === 'chrono'
                    ? 'border-[var(--ink)] bg-[var(--surface-elevated)] font-semibold text-[var(--ink)]'
                    : 'border-[var(--border)] text-[var(--ink-muted)]'
                }`}
              >
                По хронологии пакета
              </button>
            </div>
          </div>

          {snapshot.historyError ? (
            <div
              role="alert"
              className="border-b border-[var(--loss)] bg-[var(--surface-elevated)] px-5 py-3 text-xs text-[var(--loss)]"
            >
              {snapshot.historyError}
            </div>
          ) : null}

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--border)] bg-[var(--surface-elevated)] text-xs text-[var(--ink-muted)] uppercase">
                  <th className="px-4 py-2.5 font-medium">Строка</th>
                  <th className="px-4 py-2.5 font-medium">Порядок</th>
                  <th className="px-4 py-2.5 font-medium">Статус</th>
                  <th className="px-4 py-2.5 font-medium">Разобранные поля и ошибки</th>
                  <th className="px-4 py-2.5 text-right font-medium">Правка</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {displayedRows.map((row) => (
                  <CsvRowEditor
                    key={`${snapshot.batchId}-${row.rowNumber}`}
                    row={row}
                    batchLocked={snapshot.status === 'Imported'}
                    disabled={isPending}
                    onSave={handleSaveRow}
                  />
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--border)] bg-[var(--surface-elevated)] px-5 py-4">
            <div className="text-xs text-[var(--ink-muted)]">
              {snapshot.status === 'Imported'
                ? 'Пакет применён в активный журнал. Повторное редактирование заблокировано.'
                : snapshot.invalidCount > 0
                  ? 'Исправьте все строки со статусом Invalid перед проверкой истории.'
                  : snapshot.status === 'Validated'
                    ? 'Симуляция истории пройдена — можно импортировать операции в портфель.'
                    : 'Все строки разобраны. Выполните симуляцию истории FIFO и остатков в Oracle.'}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {snapshot.status === 'Imported' ? (
                <>
                  <Button type="button" variant="secondary" size="sm" onClick={onOpenDuplicates}>
                    Перейти к разбору дубликатов
                  </Button>
                  <Link
                    href="/trades"
                    className="inline-flex h-9 items-center border border-[var(--accent)] bg-[var(--accent)] px-3 text-xs font-semibold text-[var(--accent-ink)]"
                  >
                    Открыть журнал сделок
                  </Link>
                </>
              ) : (
                <>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={snapshot.invalidCount > 0}
                    loading={isPending}
                    onClick={handleValidateBatch}
                  >
                    Проверить пакет (симуляция истории)
                  </Button>
                  <Button
                    type="button"
                    disabled={snapshot.status !== 'Validated' || snapshot.invalidCount > 0}
                    loading={isPending}
                    onClick={handleCommitBatch}
                  >
                    Импортировать атомарно
                  </Button>
                </>
              )}
            </div>
          </div>
        </section>
      ) : null}
    </div>
  );
}
