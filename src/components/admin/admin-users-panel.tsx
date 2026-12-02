'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { setUserRoleAction, setUserStatusAction } from '@/app/(workspace)/admin/actions';
import { formatDateTimeRu } from '@/application/formatters';
import { StatusBadge } from '@/components/ui/status-badge';
import type { AccountStatus, AdminUserRecord } from '@/domain/admin/types';
import { formatRoleLabel, type UserRole } from '@/domain/auth/types';

interface AdminUsersPanelProps {
  initialUsers: AdminUserRecord[];
  currentAdminLogin: string;
}

const ROLES: UserRole[] = ['PrivateInvestor', 'FinancialConsultant', 'Admin'];

export function AdminUsersPanel({ initialUsers, currentAdminLogin }: AdminUsersPanelProps) {
  const router = useRouter();
  const [users, setUsers] = useState<AdminUserRecord[]>(initialUsers);
  const [roleDrafts, setRoleDrafts] = useState<Record<string, UserRole>>(() => {
    const map: Record<string, UserRole> = {};
    for (const u of initialUsers) {
      map[u.userId] = u.role;
    }
    return map;
  });
  const [confirmBlockId, setConfirmBlockId] = useState<string | null>(null);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function syncUsers(nextUsers: AdminUserRecord[]) {
    setUsers(nextUsers);
    const nextDrafts: Record<string, UserRole> = {};
    for (const u of nextUsers) {
      nextDrafts[u.userId] = u.role;
    }
    setRoleDrafts(nextDrafts);
  }

  function handleApplyRole(user: AdminUserRecord) {
    const nextRole = roleDrafts[user.userId] ?? user.role;
    if (nextRole === user.role) return;
    setError(null);
    setNotice(null);
    setBusyUserId(user.userId);
    startTransition(async () => {
      const res = await setUserRoleAction(user.userId, nextRole);
      setBusyUserId(null);
      if (res.error) {
        setError(res.error);
        return;
      }
      if (res.users) syncUsers(res.users);
      setNotice(
        `Роль пользователя @${user.login} изменена на «${formatRoleLabel(nextRole)}». Активные сессии отозваны.`
      );
      router.refresh();
    });
  }

  function handleChangeStatus(user: AdminUserRecord, nextStatus: AccountStatus) {
    setError(null);
    setNotice(null);
    setBusyUserId(user.userId);
    startTransition(async () => {
      const res = await setUserStatusAction(user.userId, nextStatus);
      setBusyUserId(null);
      setConfirmBlockId(null);
      if (res.error) {
        setError(res.error);
        return;
      }
      if (res.users) syncUsers(res.users);
      setNotice(
        nextStatus === 'Blocked'
          ? `Учётная запись @${user.login} заблокирована, все открытые сессии немедленно отозваны.`
          : `Учётная запись @${user.login} разблокирована.`
      );
      router.refresh();
    });
  }

  return (
    <section id="users" className="space-y-4 border border-[var(--border)] bg-[var(--surface)] p-5">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)] pb-4">
        <div>
          <h2 className="text-base font-semibold tracking-wider uppercase">
            Пользователи, роли и блокировки
          </h2>
          <p className="mt-1 text-xs text-[var(--ink-muted)]">
            Смена роли или блокировка в <code className="font-mono-tabular">pkg_admin</code>{' '}
            мгновенно отзывает все активные сессии пользователя в Oracle.
          </p>
        </div>
        <StatusBadge tone="accent">UC19 · UC20 · UC21</StatusBadge>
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

      <div className="overflow-x-auto border border-[var(--border)]">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-[var(--border)] bg-[var(--surface-elevated)] text-[11px] text-[var(--ink-muted)] uppercase">
              <th className="px-3 py-2.5">Пользователь</th>
              <th className="px-3 py-2.5">Статус</th>
              <th className="px-3 py-2.5">Назначенная роль</th>
              <th className="px-3 py-2.5">Создан</th>
              <th className="px-3 py-2.5 text-right">Доступ</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {users.map((user) => {
              const draftRole = roleDrafts[user.userId] ?? user.role;
              const roleDirty = draftRole !== user.role;
              const isSelf = user.login === currentAdminLogin;
              const isConfirming = confirmBlockId === user.userId;

              return (
                <tr key={user.userId} className="hover:bg-[var(--surface-elevated)]">
                  <td className="px-3 py-2.5">
                    <div className="font-semibold">
                      {user.displayName}{' '}
                      {isSelf ? (
                        <span className="font-mono-tabular border border-[var(--border)] px-1 py-0.5 text-[10px] font-normal">
                          вы
                        </span>
                      ) : null}
                    </div>
                    <div className="font-mono-tabular text-[11px] text-[var(--ink-muted)]">
                      @{user.login}
                    </div>
                  </td>

                  <td className="px-3 py-2.5">
                    <StatusBadge tone={user.accountStatus === 'Active' ? 'gain' : 'loss'}>
                      {user.accountStatus === 'Active' ? 'Active' : 'Blocked'}
                    </StatusBadge>
                  </td>

                  <td className="px-3 py-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={draftRole}
                        disabled={isPending}
                        onChange={(e) =>
                          setRoleDrafts((prev) => ({
                            ...prev,
                            [user.userId]: e.target.value as UserRole,
                          }))
                        }
                        className="h-8 border border-[var(--border)] bg-[var(--bg)] px-2 text-xs"
                      >
                        {ROLES.map((r) => (
                          <option key={r} value={r}>
                            {formatRoleLabel(r)}
                          </option>
                        ))}
                      </select>
                      {roleDirty ? (
                        <button
                          type="button"
                          disabled={isPending && busyUserId === user.userId}
                          onClick={() => handleApplyRole(user)}
                          className="cursor-pointer border border-[var(--accent)] bg-[var(--accent)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent-ink)] uppercase disabled:opacity-50"
                        >
                          Применить
                        </button>
                      ) : null}
                    </div>
                  </td>

                  <td className="font-mono-tabular px-3 py-2.5 text-[var(--ink-muted)]">
                    {formatDateTimeRu(user.createdAt)}
                  </td>

                  <td className="px-3 py-2.5 text-right">
                    {user.accountStatus === 'Active' ? (
                      isConfirming ? (
                        <div className="inline-flex flex-wrap items-center justify-end gap-2">
                          <span className="text-[11px] text-[var(--warn)]">
                            Отозвать сессии и заблокировать?
                          </span>
                          <button
                            type="button"
                            disabled={isPending && busyUserId === user.userId}
                            onClick={() => handleChangeStatus(user, 'Blocked')}
                            className="cursor-pointer border border-[var(--loss)] bg-[var(--loss)] px-2.5 py-1 text-[11px] font-semibold text-white uppercase disabled:opacity-50"
                          >
                            Подтвердить
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmBlockId(null)}
                            className="cursor-pointer border border-[var(--border)] px-2.5 py-1 text-[11px] uppercase"
                          >
                            Отмена
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={isPending}
                          onClick={() => setConfirmBlockId(user.userId)}
                          className="cursor-pointer border border-[var(--border)] px-3 py-1 text-[11px] font-medium uppercase hover:border-[var(--loss)] hover:text-[var(--loss)] disabled:opacity-50"
                        >
                          Заблокировать
                        </button>
                      )
                    ) : (
                      <button
                        type="button"
                        disabled={isPending && busyUserId === user.userId}
                        onClick={() => handleChangeStatus(user, 'Active')}
                        className="cursor-pointer border border-[var(--gain)] px-3 py-1 text-[11px] font-medium text-[var(--gain)] uppercase disabled:opacity-50"
                      >
                        Разблокировать
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
