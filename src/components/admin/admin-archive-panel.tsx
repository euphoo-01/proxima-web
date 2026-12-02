'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import {
  deleteArchivedPortfolioAction,
  restoreArchivedPortfolioAction,
} from '@/app/(workspace)/admin/actions';
import { formatDateTimeRu } from '@/application/formatters';
import { StatusBadge } from '@/components/ui/status-badge';
import type { ArchivedPortfolioRecord } from '@/domain/admin/types';

interface AdminArchivePanelProps {
  initialArchived: ArchivedPortfolioRecord[];
}

export function AdminArchivePanel({ initialArchived }: AdminArchivePanelProps) {
  const router = useRouter();
  const [items, setItems] = useState<ArchivedPortfolioRecord[]>(initialArchived);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleRestore(item: ArchivedPortfolioRecord) {
    setError(null);
    setNotice(null);
    setBusyId(item.portfolioId);
    startTransition(async () => {
      const res = await restoreArchivedPortfolioAction(item.portfolioId);
      setBusyId(null);
      if (res.error) {
        setError(res.error);
        return;
      }
      if (res.archivedPortfolios) setItems(res.archivedPortfolios);
      setNotice(`Портфель «${item.name}» (@${item.ownerLogin}) восстановлен из архива.`);
      router.refresh();
    });
  }

  function handlePermanentDelete(item: ArchivedPortfolioRecord) {
    setError(null);
    setNotice(null);
    setBusyId(item.portfolioId);
    startTransition(async () => {
      const res = await deleteArchivedPortfolioAction(item.portfolioId);
      setBusyId(null);
      setConfirmDeleteId(null);
      if (res.error) {
        setError(res.error);
        return;
      }
      if (res.archivedPortfolios) setItems(res.archivedPortfolios);
      setNotice(
        `Архивный портфель «${item.name}» удалён окончательно. Событие зафиксировано в журнале аудита.`
      );
      router.refresh();
    });
  }

  return (
    <section id="archive" className="space-y-4 border border-[var(--border)] bg-[var(--surface)] p-5">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)] pb-4">
        <div>
          <h2 className="text-base font-semibold tracking-wider uppercase">
            Архив портфелей ({items.length})
          </h2>
          <p className="mt-1 text-xs text-[var(--ink-muted)]">
            Восстановление перенесённых в архив портфелей или их окончательное удаление с сохранением
            записей в журнале аудита.
          </p>
        </div>
        <StatusBadge tone="neutral">АРХИВ БД</StatusBadge>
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

      {items.length === 0 ? (
        <div className="border border-[var(--border)] bg-[var(--bg)] p-4 text-xs text-[var(--ink-muted)]">
          В архиве сейчас нет портфелей.
        </div>
      ) : (
        <div className="overflow-x-auto border border-[var(--border)]">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--surface-elevated)] text-[11px] text-[var(--ink-muted)] uppercase">
                <th className="px-3 py-2.5">Портфель</th>
                <th className="px-3 py-2.5">Владелец</th>
                <th className="px-3 py-2.5">Валюта</th>
                <th className="px-3 py-2.5">Клиент</th>
                <th className="px-3 py-2.5">Обновлён</th>
                <th className="px-3 py-2.5 text-right">Действия</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {items.map((item) => {
                const isConfirming = confirmDeleteId === item.portfolioId;
                return (
                  <tr key={item.portfolioId} className="hover:bg-[var(--surface-elevated)]">
                    <td className="px-3 py-2.5">
                      <div className="font-semibold">{item.name}</div>
                      {item.description ? (
                        <div className="text-[11px] text-[var(--ink-muted)]">{item.description}</div>
                      ) : null}
                    </td>
                    <td className="font-mono-tabular px-3 py-2.5">@{item.ownerLogin}</td>
                    <td className="font-mono-tabular px-3 py-2.5">{item.baseCurrency}</td>
                    <td className="px-3 py-2.5 text-[var(--ink-muted)]">
                      {item.clientLabel ?? '—'}
                    </td>
                    <td className="font-mono-tabular px-3 py-2.5 text-[var(--ink-muted)]">
                      {formatDateTimeRu(item.updatedAt)}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      {isConfirming ? (
                        <div className="inline-flex flex-wrap items-center justify-end gap-2">
                          <span className="text-[11px] text-[var(--loss)]">
                            Удалить портфель и операции навсегда?
                          </span>
                          <button
                            type="button"
                            disabled={isPending && busyId === item.portfolioId}
                            onClick={() => handlePermanentDelete(item)}
                            className="cursor-pointer border border-[var(--loss)] bg-[var(--loss)] px-2.5 py-1 text-[11px] font-semibold text-white uppercase disabled:opacity-50"
                          >
                            Удалить
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="cursor-pointer border border-[var(--border)] px-2.5 py-1 text-[11px] uppercase"
                          >
                            Отмена
                          </button>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            disabled={isPending && busyId === item.portfolioId}
                            onClick={() => handleRestore(item)}
                            className="cursor-pointer border border-[var(--border)] px-3 py-1 text-[11px] font-medium uppercase hover:border-[var(--gain)] hover:text-[var(--gain)] disabled:opacity-50"
                          >
                            Восстановить
                          </button>
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => setConfirmDeleteId(item.portfolioId)}
                            className="cursor-pointer border border-[var(--border)] px-3 py-1 text-[11px] font-medium text-[var(--ink-muted)] uppercase hover:border-[var(--loss)] hover:text-[var(--loss)] disabled:opacity-50"
                          >
                            Удалить навсегда
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
