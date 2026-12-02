'use client';

import { useMemo, useState, useTransition } from 'react';
import {
  applyDuplicatesAction,
  previewDuplicatesAction,
  scanDuplicatesAction,
} from '@/app/(workspace)/csv/actions';
import { formatDateTimeRu, formatMoney, formatQty } from '@/application/formatters';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/ui/status-badge';
import type {
  DuplicateGroup,
  DuplicateGroupDecision,
  DuplicateResolutionSummary,
} from '@/domain/duplicates/types';

interface DuplicatesPanelProps {
  portfolioId: string;
  groups: DuplicateGroup[];
  onGroupsChange: (groups: DuplicateGroup[]) => void;
}

type GroupChoice =
  | { mode: 'skip' }
  | { mode: 'keep_all_distinct' }
  | { mode: 'keep_one'; keepTransactionId: string };

function opTypeLabel(kind: DuplicateGroup['type']): string {
  switch (kind) {
    case 'Buy':
      return 'Покупка';
    case 'Sell':
      return 'Продажа';
    case 'Deposit':
      return 'Пополнение';
    case 'Withdrawal':
      return 'Вывод';
  }
}

export function DuplicatesPanel({
  portfolioId,
  groups,
  onGroupsChange,
}: DuplicatesPanelProps) {
  const [choices, setChoices] = useState<Record<string, GroupChoice>>({});
  const [preview, setPreview] = useState<DuplicateResolutionSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  // считаем, сколько раз каждая транзакция попала в разные клики, чтобы подсветить пересечения
  const membershipCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const group of groups) {
      for (const member of group.members) {
        counts.set(member.transactionId, (counts.get(member.transactionId) ?? 0) + 1);
      }
    }
    return counts;
  }, [groups]);

  function updateChoice(groupKey: string, next: GroupChoice) {
    setChoices((prev) => ({ ...prev, [groupKey]: next }));
    // любое изменение выбора делает прежний предпросмотр устаревшим
    setPreview(null);
    setError(null);
    setStatusMessage(null);
  }

  function buildDecisions(): DuplicateGroupDecision[] {
    const list: DuplicateGroupDecision[] = [];
    for (const group of groups) {
      const choice = choices[group.groupKey] ?? { mode: 'skip' };
      if (choice.mode === 'skip') continue;

      const memberIds = group.members.map((m) => m.transactionId);
      if (choice.mode === 'keep_all_distinct') {
        list.push({ action: 'keep_all_distinct', memberIds });
      } else {
        list.push({
          action: 'keep_one',
          memberIds,
          keepTransactionId: choice.keepTransactionId,
        });
      }
    }
    return list;
  }

  const decisions = buildDecisions();

  function handleRescan() {
    setError(null);
    setStatusMessage(null);
    setPreview(null);
    startTransition(async () => {
      const res = await scanDuplicatesAction(portfolioId);
      if (res.groups) {
        onGroupsChange(res.groups);
        setChoices({});
        setStatusMessage(
          res.groups.length === 0
            ? 'Потенциальных дубликатов не найдено.'
            : `Обнаружено групп похожих операций: ${res.groups.length}.`
        );
        return;
      }
      setError(res.error ?? 'Не удалось обновить список групп дубликатов.');
    });
  }

  function handlePreview() {
    setError(null);
    setStatusMessage(null);
    startTransition(async () => {
      const res = await previewDuplicatesAction(portfolioId, decisions);
      if (res.summary) {
        setPreview(res.summary);
        if (!res.summary.canApply && res.summary.errorMessage) {
          setError(res.summary.errorMessage);
        }
        return;
      }
      setPreview(null);
      setError(res.error ?? 'Не удалось выполнить предпросмотр.');
    });
  }

  function handleApply() {
    if (!preview?.canApply) return;
    setError(null);
    setStatusMessage(null);
    startTransition(async () => {
      const res = await applyDuplicatesAction(portfolioId, decisions);
      if (res.summary && res.groups) {
        onGroupsChange(res.groups);
        setChoices({});
        setPreview(null);
        setStatusMessage(
          `Решения применены атомарно: удалено операций — ${res.summary.removedCount}, подтверждено разных пар — ${res.summary.confirmedDistinctCount}.`
        );
        return;
      }
      setPreview(null);
      setError(res.error ?? 'Не удалось применить решения по дубликатам.');
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border border-[var(--border)] bg-[var(--surface)] p-5">
        <div className="space-y-1">
          <h2 className="text-sm font-semibold tracking-wider uppercase">
            Межфайловый разбор возможных дубликатов (окно 24 часа UTC)
          </h2>
          <p className="text-xs text-[var(--ink-muted)]">
            Схожие по инструменту, объёму и цене операции никогда не удаляются автоматически — вы
            сами выбираете, оставить одну или подтвердить как разные сделки.
          </p>
        </div>

        <Button type="button" variant="secondary" size="sm" loading={isPending} onClick={handleRescan}>
          Проверить дубликаты заново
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

      {statusMessage ? (
        <div
          role="status"
          className="border border-[var(--gain)] bg-[var(--surface-elevated)] px-4 py-3 text-xs text-[var(--gain)]"
        >
          {statusMessage}
        </div>
      ) : null}

      {groups.length === 0 ? (
        <div className="border border-[var(--border)] bg-[var(--surface)] p-8 text-sm text-[var(--ink-muted)]">
          Групп возможных дубликатов в этом портфеле сейчас нет. Подтверждённые ранее пары
          разных операций скрываются автоматически.
        </div>
      ) : (
        <div className="space-y-4">
          {groups.map((group, idx) => {
            const currentChoice = choices[group.groupKey] ?? { mode: 'skip' };

            return (
              <section
                key={group.groupKey}
                className="border border-[var(--border)] bg-[var(--surface)]"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--surface-elevated)] px-5 py-3.5">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="font-mono-tabular text-xs text-[var(--ink-muted)]">
                      #{idx + 1}
                    </span>
                    <StatusBadge tone="accent">{opTypeLabel(group.type)}</StatusBadge>
                    {group.ticker ? (
                      <span className="font-mono-tabular text-sm font-semibold">
                        {group.ticker}
                      </span>
                    ) : null}
                    <span className="font-mono-tabular text-xs text-[var(--ink)]">
                      {group.type === 'Buy' || group.type === 'Sell'
                        ? `${formatQty(group.quantity)} × ${formatMoney(group.price, group.currency, 4)} = ${formatMoney(group.grossAmount, group.currency)}`
                        : formatMoney(group.grossAmount, group.currency)}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => updateChoice(group.groupKey, { mode: 'skip' })}
                      className={`border px-2.5 py-1 text-xs ${
                        currentChoice.mode === 'skip'
                          ? 'border-[var(--ink)] bg-[var(--surface)] font-semibold text-[var(--ink)]'
                          : 'border-[var(--border)] text-[var(--ink-muted)]'
                      }`}
                    >
                      Пропустить
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateChoice(group.groupKey, {
                          mode: 'keep_one',
                          keepTransactionId:
                            currentChoice.mode === 'keep_one'
                              ? currentChoice.keepTransactionId
                              : (group.members[0]?.transactionId ?? ''),
                        })
                      }
                      className={`border px-2.5 py-1 text-xs ${
                        currentChoice.mode === 'keep_one'
                          ? 'border-[var(--loss)] bg-[var(--surface)] font-semibold text-[var(--loss)]'
                          : 'border-[var(--border)] text-[var(--ink-muted)]'
                      }`}
                    >
                      Оставить одну
                    </button>
                    <button
                      type="button"
                      onClick={() => updateChoice(group.groupKey, { mode: 'keep_all_distinct' })}
                      className={`border px-2.5 py-1 text-xs ${
                        currentChoice.mode === 'keep_all_distinct'
                          ? 'border-[var(--gain)] bg-[var(--surface)] font-semibold text-[var(--gain)]'
                          : 'border-[var(--border)] text-[var(--ink-muted)]'
                      }`}
                    >
                      Это разные сделки
                    </button>
                  </div>
                </div>

                <div className="divide-y divide-[var(--border)]">
                  {group.members.map((member) => {
                    const overlapCount = membershipCounts.get(member.transactionId) ?? 1;
                    const isKept =
                      currentChoice.mode === 'keep_one' &&
                      currentChoice.keepTransactionId === member.transactionId;
                    const isMarkedRemove = currentChoice.mode === 'keep_one' && !isKept;

                    return (
                      <div
                        key={`${group.groupKey}-${member.transactionId}`}
                        className="flex flex-wrap items-center justify-between gap-4 px-5 py-3 text-xs"
                      >
                        <div className="flex flex-wrap items-center gap-3">
                          {currentChoice.mode === 'keep_one' ? (
                            <label className="inline-flex cursor-pointer items-center gap-2">
                              <input
                                type="radio"
                                name={`keep-${group.groupKey}`}
                                checked={isKept}
                                onChange={() =>
                                  updateChoice(group.groupKey, {
                                    mode: 'keep_one',
                                    keepTransactionId: member.transactionId,
                                  })
                                }
                              />
                              <span
                                className={
                                  isKept ? 'font-semibold text-[var(--gain)]' : 'text-[var(--loss)]'
                                }
                              >
                                {isKept ? 'Оставить' : 'Удалить'}
                              </span>
                            </label>
                          ) : null}

                          <span className="font-mono-tabular font-medium text-[var(--ink)]">
                            {formatDateTimeRu(member.tradeDate)}
                          </span>
                          <span className="font-mono-tabular text-[var(--ink-muted)]">
                            порядок #{member.operationOrder}
                          </span>
                          <span className="font-mono-tabular text-[var(--ink-muted)]">
                            ком. {formatMoney(member.feeAmount, group.currency, 4)}
                          </span>
                          {overlapCount > 1 ? (
                            <StatusBadge tone="warn">Пересечение в {overlapCount} группах</StatusBadge>
                          ) : null}
                          {isMarkedRemove ? (
                            <StatusBadge tone="loss">К удалению</StatusBadge>
                          ) : null}
                        </div>

                        <div className="font-mono-tabular flex flex-wrap items-center gap-3 text-[11px] text-[var(--ink-muted)]">
                          <span>
                            Источник: {member.sourceFile ? member.sourceFile : 'Ручной ввод'}
                          </span>
                          {member.broker ? <span>Брокер: {member.broker}</span> : null}
                          {member.externalId ? <span>Ext: {member.externalId}</span> : null}
                          <span>ID {member.transactionId.slice(0, 8)}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}

          <div className="space-y-4 border border-[var(--border)] bg-[var(--surface)] p-5">
            {preview ? (
              <div
                className={`border p-4 text-xs ${
                  preview.canApply
                    ? 'border-[var(--gain)] bg-[var(--surface-elevated)]'
                    : 'border-[var(--loss)] bg-[var(--surface-elevated)]'
                }`}
              >
                <div className="font-semibold text-[var(--ink)]">
                  Результат предпросмотра под SAVEPOINT:{' '}
                  {preview.canApply ? 'готов к применению' : 'применение заблокировано'}
                </div>
                <div className="font-mono-tabular mt-1 text-[var(--ink-muted)]">
                  К удалению операций: {preview.removedCount} · Подтверждается разных пар:{' '}
                  {preview.confirmedDistinctCount}
                </div>
                {preview.errorMessage ? (
                  <p className="mt-2 text-[var(--loss)]">{preview.errorMessage}</p>
                ) : null}
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="font-mono-tabular text-xs text-[var(--ink-muted)]">
                Выбрано групп для обработки: {decisions.length} из {groups.length}
              </div>

              <div className="flex flex-wrap gap-3">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={decisions.length === 0}
                  loading={isPending}
                  onClick={handlePreview}
                >
                  Предпросмотр под SAVEPOINT
                </Button>
                <Button
                  type="button"
                  disabled={!preview?.canApply || decisions.length === 0}
                  loading={isPending}
                  onClick={handleApply}
                >
                  Применить решения атомарно
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
