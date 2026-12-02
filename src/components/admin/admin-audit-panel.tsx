'use client';

import { useState, useTransition } from 'react';
import { loadAuditLogAction } from '@/app/(workspace)/admin/actions';
import { formatDateTimeRu } from '@/application/formatters';
import { StatusBadge } from '@/components/ui/status-badge';
import type { AdminAuditEntry, AdminUserRecord } from '@/domain/admin/types';

interface AdminAuditPanelProps {
  initialEntries: AdminAuditEntry[];
  users: AdminUserRecord[];
}

const PAGE_LIMIT = 20;

export function AdminAuditPanel({ initialEntries, users }: AdminAuditPanelProps) {
  const [entries, setEntries] = useState<AdminAuditEntry[]>(initialEntries);
  const [actorId, setActorId] = useState<string>('');
  const [actionFilter, setActionFilter] = useState<string>('');
  const [offset, setOffset] = useState<number>(0);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function fetchPage(nextActorId: string, nextAction: string, nextOffset: number) {
    setError(null);
    startTransition(async () => {
      const res = await loadAuditLogAction({
        actorId: nextActorId || null,
        action: nextAction || null,
        offset: nextOffset,
        limit: PAGE_LIMIT,
      });
      if (res.error) {
        setError(res.error);
        return;
      }
      if (res.entries) {
        setEntries(res.entries);
        setOffset(nextOffset);
      }
    });
  }

  function handleFilterSubmit(e: React.FormEvent) {
    e.preventDefault();
    fetchPage(actorId, actionFilter, 0);
  }

  return (
    <section id="audit" className="space-y-4 border border-[var(--border)] bg-[var(--surface)] p-5">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)] pb-4">
        <div>
          <h2 className="text-base font-semibold tracking-wider uppercase">
            Журнал аудита действий
          </h2>
          <p className="mt-1 text-xs text-[var(--ink-muted)]">
            Неизменяемый след операций пользователей и администратора в таблице{' '}
            <code className="font-mono-tabular">audit_log</code> с фильтрацией и пагинацией.
          </p>
        </div>
        <StatusBadge tone="accent">UC23</StatusBadge>
      </div>

      <form
        onSubmit={handleFilterSubmit}
        className="flex flex-wrap items-end gap-3 border border-[var(--border)] bg-[var(--surface-elevated)] p-4"
      >
        <div>
          <label
            htmlFor="audit-actor"
            className="block text-[11px] font-medium text-[var(--ink-muted)] uppercase"
          >
            Пользователь
          </label>
          <select
            id="audit-actor"
            value={actorId}
            onChange={(e) => setActorId(e.target.value)}
            className="font-mono-tabular mt-1 h-9 min-w-[200px] border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs"
          >
            <option value="">Все пользователи</option>
            {users.map((u) => (
              <option key={u.userId} value={u.userId}>
                @{u.login} ({u.role})
              </option>
            ))}
          </select>
        </div>

        <div className="min-w-[220px] flex-1">
          <label
            htmlFor="audit-action"
            className="block text-[11px] font-medium text-[var(--ink-muted)] uppercase"
          >
            Событие (подстрока)
          </label>
          <input
            id="audit-action"
            type="text"
            placeholder="Например: UserStatusChanged, Portfolio, MlForecast"
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="font-mono-tabular mt-1 h-9 w-full border border-[var(--border)] bg-[var(--bg)] px-3 text-xs"
          />
        </div>

        <button
          type="submit"
          disabled={isPending}
          className="cursor-pointer border border-[var(--ink)] bg-[var(--bg)] px-4 py-2 text-xs font-semibold uppercase hover:bg-[var(--ink)] hover:text-[var(--bg)] disabled:opacity-50"
        >
          Применить
        </button>

        <button
          type="button"
          disabled={isPending}
          onClick={() => {
            setActorId('');
            setActionFilter('');
            fetchPage('', '', 0);
          }}
          className="cursor-pointer border border-[var(--border)] px-3.5 py-2 text-xs text-[var(--ink-muted)] uppercase hover:border-[var(--ink)] hover:text-[var(--ink)] disabled:opacity-50"
        >
          Сбросить
        </button>
      </form>

      {error ? (
        <div
          role="alert"
          className="border border-[var(--loss)] bg-[var(--bg)] px-4 py-3 text-xs text-[var(--loss)]"
        >
          {error}
        </div>
      ) : null}

      <div className="overflow-x-auto border border-[var(--border)]">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-[var(--border)] bg-[var(--surface-elevated)] text-[11px] text-[var(--ink-muted)] uppercase">
              <th className="px-3 py-2.5">Время</th>
              <th className="px-3 py-2.5">Субъект</th>
              <th className="px-3 py-2.5">Действие</th>
              <th className="px-3 py-2.5">Метаданные (JSON)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {entries.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-3 py-4 text-center text-[var(--ink-muted)]">
                  Записи по выбранному фильтру не найдены.
                </td>
              </tr>
            ) : (
              entries.map((entry) => (
                <tr key={entry.auditId} className="hover:bg-[var(--surface-elevated)]">
                  <td className="font-mono-tabular whitespace-nowrap px-3 py-2 text-[var(--ink-muted)]">
                    {formatDateTimeRu(entry.timestamp)}
                  </td>
                  <td className="font-mono-tabular whitespace-nowrap px-3 py-2">
                    {entry.login ? `@${entry.login}` : entry.userId?.slice(0, 8) ?? '—'}
                  </td>
                  <td className="font-mono-tabular whitespace-nowrap px-3 py-2 font-semibold">
                    {entry.action}
                  </td>
                  <td className="font-mono-tabular max-w-[440px] truncate px-3 py-2 text-[11px] text-[var(--ink-muted)]">
                    {entry.metadataJson ?? '—'}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between text-xs">
        <span className="font-mono-tabular text-[var(--ink-muted)]">
          Смещение: {offset} · Показано: {entries.length}
        </span>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={isPending || offset === 0}
            onClick={() => fetchPage(actorId, actionFilter, Math.max(0, offset - PAGE_LIMIT))}
            className="cursor-pointer border border-[var(--border)] px-3 py-1.5 text-xs uppercase hover:border-[var(--ink)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            ← Новее
          </button>
          <button
            type="button"
            disabled={isPending || entries.length < PAGE_LIMIT}
            onClick={() => fetchPage(actorId, actionFilter, offset + PAGE_LIMIT)}
            className="cursor-pointer border border-[var(--border)] px-3 py-1.5 text-xs uppercase hover:border-[var(--ink)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            Старее →
          </button>
        </div>
      </div>
    </section>
  );
}
