'use client';

import { useState, useTransition } from 'react';
import {
  deleteTagAction,
  dismissAllNotificationsAction,
  dismissNotificationAction,
  saveTagAction,
  saveUserSettingsAction,
  toggleAssetTagAction,
} from '@/app/(workspace)/settings/actions';
import { formatDateTimeRu, formatQty } from '@/application/formatters';
import { StatusBadge } from '@/components/ui/status-badge';
import { formatRoleLabel, type UserRole } from '@/domain/auth/types';
import type { UserSettings } from '@/domain/settings/types';
import type {
  AssetTag,
  NotificationSeverity,
  TaggedPortfolioAsset,
  WorkspaceNotification,
} from '@/domain/workspace/types';

interface SettingsWorkspaceProps {
  identity: {
    login: string;
    displayName: string;
    role: UserRole;
  };
  currencies: string[];
  initialSettings: UserSettings | null;
  initialTags: AssetTag[];
  initialNotifications: WorkspaceNotification[];
  activePortfolioId: string | null;
  activePortfolioName: string | null;
  initialAssets: TaggedPortfolioAsset[];
}

function severityTone(severity: NotificationSeverity) {
  switch (severity) {
    case 'Success':
      return 'gain' as const;
    case 'Warning':
      return 'warn' as const;
    case 'Error':
      return 'loss' as const;
    default:
      return 'accent' as const;
  }
}

export function SettingsWorkspace({
  identity,
  currencies,
  initialSettings,
  initialTags,
  initialNotifications,
  activePortfolioId,
  activePortfolioName,
  initialAssets,
}: SettingsWorkspaceProps) {
  const [quoteProvider, setQuoteProvider] = useState(
    initialSettings?.quoteProviderKind ?? 'Alpaca'
  );
  const [fxProvider, setFxProvider] = useState(
    initialSettings?.exchangeRateProviderKind ?? 'NBRB'
  );
  const [rfRateInput, setRfRateInput] = useState(
    initialSettings?.riskFreeRatePercent !== null &&
      initialSettings?.riskFreeRatePercent !== undefined
      ? String(initialSettings.riskFreeRatePercent)
      : ''
  );
  const [rfCurrencyInput, setRfCurrencyInput] = useState(
    initialSettings?.riskFreeCurrency ?? currencies[0] ?? 'USD'
  );
  const [settingsNotice, setSettingsNotice] = useState<string | null>(null);
  const [settingsError, setSettingsError] = useState<string | null>(null);

  const [tags, setTags] = useState<AssetTag[]>(initialTags);
  const [assets, setAssets] = useState<TaggedPortfolioAsset[]>(initialAssets);
  const [tagNameInput, setTagNameInput] = useState('');
  const [editingTagId, setEditingTagId] = useState<string | null>(null);
  const [confirmDeleteTagId, setConfirmDeleteTagId] = useState<string | null>(null);
  const [tagsNotice, setTagsNotice] = useState<string | null>(null);
  const [tagsError, setTagsError] = useState<string | null>(null);

  const [notifications, setNotifications] =
    useState<WorkspaceNotification[]>(initialNotifications);
  const [notifError, setNotifError] = useState<string | null>(null);

  const [isPending, startTransition] = useTransition();

  function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setSettingsError(null);
    setSettingsNotice(null);

    const hasRate = rfRateInput.trim() !== '';
    const parsedRate = hasRate ? Number(rfRateInput) : null;
    if (hasRate && (parsedRate === null || Number.isNaN(parsedRate))) {
      setSettingsError('Укажите корректную безрисковую ставку или оставьте поле пустым.');
      return;
    }

    startTransition(async () => {
      const res = await saveUserSettingsAction({
        quoteProviderKind: quoteProvider,
        exchangeRateProviderKind: fxProvider,
        riskFreeRatePercent: parsedRate,
        riskFreeCurrency: hasRate ? rfCurrencyInput : null,
      });
      if (res.error) {
        setSettingsError(res.error);
        return;
      }
      setSettingsNotice('Настройки источников и безрисковой ставки сохранены в Oracle.');
    });
  }

  function handleSaveTag(e: React.FormEvent) {
    e.preventDefault();
    setTagsError(null);
    setTagsNotice(null);
    startTransition(async () => {
      const res = await saveTagAction(tagNameInput, editingTagId, activePortfolioId);
      if (res.error) {
        setTagsError(res.error);
        return;
      }
      if (res.tags) setTags(res.tags);
      if (res.assets) setAssets(res.assets);
      setTagsNotice(editingTagId ? 'Тег переименован.' : 'Тег создан.');
      setTagNameInput('');
      setEditingTagId(null);
    });
  }

  function handleDeleteTag(tagId: string) {
    setTagsError(null);
    setTagsNotice(null);
    startTransition(async () => {
      const res = await deleteTagAction(tagId, activePortfolioId);
      setConfirmDeleteTagId(null);
      if (res.error) {
        setTagsError(res.error);
        return;
      }
      if (res.tags) setTags(res.tags);
      if (res.assets) setAssets(res.assets);
      if (editingTagId === tagId) {
        setEditingTagId(null);
        setTagNameInput('');
      }
      setTagsNotice('Тег удалён.');
    });
  }

  function handleToggleAssetTag(assetId: string, tagId: string, enabled: boolean) {
    if (!activePortfolioId) return;
    setTagsError(null);
    startTransition(async () => {
      const res = await toggleAssetTagAction(activePortfolioId, assetId, tagId, enabled);
      if (res.error) {
        setTagsError(res.error);
        return;
      }
      if (res.assets) setAssets(res.assets);
    });
  }

  function handleDismissNotification(id: string) {
    setNotifError(null);
    startTransition(async () => {
      const res = await dismissNotificationAction(id);
      if (res.error) {
        setNotifError(res.error);
        return;
      }
      if (res.notifications) setNotifications(res.notifications);
    });
  }

  function handleDismissAll() {
    setNotifError(null);
    startTransition(async () => {
      const res = await dismissAllNotificationsAction();
      if (res.error) {
        setNotifError(res.error);
        return;
      }
      setNotifications(res.notifications ?? []);
    });
  }

  return (
    <div className="space-y-8">
      {/* профиль и настройки аналитики */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="border border-[var(--border)] bg-[var(--surface)] p-5 lg:col-span-4">
          <h2 className="text-sm font-semibold tracking-wider uppercase">Профиль аккаунта</h2>
          <dl className="mt-4 space-y-3 text-xs">
            <div>
              <dt className="text-[11px] text-[var(--ink-muted)] uppercase">Имя</dt>
              <dd className="mt-0.5 text-sm font-semibold">{identity.displayName}</dd>
            </div>
            <div>
              <dt className="text-[11px] text-[var(--ink-muted)] uppercase">Логин</dt>
              <dd className="font-mono-tabular mt-0.5 text-sm">@{identity.login}</dd>
            </div>
            <div>
              <dt className="text-[11px] text-[var(--ink-muted)] uppercase">Роль</dt>
              <dd className="mt-1">
                <StatusBadge tone="accent">{formatRoleLabel(identity.role)}</StatusBadge>
              </dd>
            </div>
          </dl>
        </section>

        <section className="border border-[var(--border)] bg-[var(--surface)] p-5 lg:col-span-8">
          <h2 className="text-sm font-semibold tracking-wider uppercase">
            Источники рыночных данных и безрисковая ставка (`Rf`)
          </h2>
          <form onSubmit={handleSaveSettings} className="mt-4 space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="settings-quote-provider"
                  className="block text-[11px] font-medium text-[var(--ink-muted)] uppercase"
                >
                  Провайдер котировок активов
                </label>
                <select
                  id="settings-quote-provider"
                  value={quoteProvider}
                  onChange={(e) => setQuoteProvider(e.target.value)}
                  className="mt-1 h-10 w-full border border-[var(--border)] bg-[var(--bg)] px-3 text-xs"
                >
                  <option value="Alpaca">Alpaca (акции США и ETF)</option>
                  <option value="Binance">Binance (криптовалюты)</option>
                  <option value="Composite">Composite (Alpaca + Binance)</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="settings-fx-provider"
                  className="block text-[11px] font-medium text-[var(--ink-muted)] uppercase"
                >
                  Провайдер курсов валют
                </label>
                <select
                  id="settings-fx-provider"
                  value={fxProvider}
                  onChange={(e) => setFxProvider(e.target.value)}
                  className="mt-1 h-10 w-full border border-[var(--border)] bg-[var(--bg)] px-3 text-xs"
                >
                  <option value="NBRB">НБРБ (Официальные курсы)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="settings-rf-rate"
                  className="block text-[11px] font-medium text-[var(--ink-muted)] uppercase"
                >
                  Годовая безрисковая ставка (% год., опционально)
                </label>
                <input
                  id="settings-rf-rate"
                  type="number"
                  step="any"
                  min="-99.99"
                  placeholder="Не задана (Шарп откл.)"
                  value={rfRateInput}
                  onChange={(e) => setRfRateInput(e.target.value)}
                  className="font-mono-tabular mt-1 h-10 w-full border border-[var(--border)] bg-[var(--bg)] px-3 text-xs"
                />
              </div>

              <div>
                <label
                  htmlFor="settings-rf-currency"
                  className="block text-[11px] font-medium text-[var(--ink-muted)] uppercase"
                >
                  Валюта безрисковой ставки
                </label>
                <select
                  id="settings-rf-currency"
                  value={rfCurrencyInput}
                  onChange={(e) => setRfCurrencyInput(e.target.value)}
                  disabled={rfRateInput.trim() === ''}
                  className="font-mono-tabular mt-1 h-10 w-full border border-[var(--border)] bg-[var(--bg)] px-3 text-xs disabled:opacity-50"
                >
                  {currencies.map((code) => (
                    <option key={code} value={code}>
                      {code}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {settingsError ? (
              <div
                role="alert"
                className="border border-[var(--loss)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--loss)]"
              >
                {settingsError}
              </div>
            ) : null}

            {settingsNotice ? (
              <div className="border border-[var(--gain)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--gain)]">
                {settingsNotice}
              </div>
            ) : null}

            <div className="flex flex-wrap gap-3">
              <button
                type="submit"
                disabled={isPending}
                className="cursor-pointer border border-[var(--accent)] bg-[var(--accent)] px-5 py-2.5 text-xs font-semibold tracking-wider text-[var(--accent-ink)] uppercase disabled:opacity-50"
              >
                Сохранить настройки
              </button>
              {rfRateInput.trim() !== '' ? (
                <button
                  type="button"
                  onClick={() => setRfRateInput('')}
                  className="cursor-pointer border border-[var(--border)] px-4 py-2.5 text-xs uppercase hover:border-[var(--ink)]"
                >
                  Сбросить ставку Rf
                </button>
              ) : null}
            </div>
          </form>
        </section>
      </div>

      {/* теги и разметка позиций портфеля */}
      <section className="space-y-4 border border-[var(--border)] bg-[var(--surface)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)] pb-4">
          <div>
            <h2 className="text-sm font-semibold tracking-wider uppercase">
              Пользовательские теги активов ({tags.length})
            </h2>
            <p className="mt-1 text-xs text-[var(--ink-muted)]">
              Теги хранятся в <code className="font-mono-tabular">pkg_workspace</code> и связываются
              с позициями портфеля для фильтрации и группировки.
            </p>
          </div>
        </div>

        <form onSubmit={handleSaveTag} className="flex flex-wrap items-center gap-3">
          <input
            type="text"
            required
            maxLength={255}
            placeholder="Название тега (напр.: Долгосрок, Дивиденды, AI)"
            value={tagNameInput}
            onChange={(e) => setTagNameInput(e.target.value)}
            className="h-10 min-w-[260px] flex-1 border border-[var(--border)] bg-[var(--bg)] px-3 text-xs"
          />
          <button
            type="submit"
            disabled={isPending}
            className="cursor-pointer border border-[var(--ink)] bg-[var(--surface-elevated)] px-4 py-2.5 text-xs font-semibold uppercase hover:bg-[var(--ink)] hover:text-[var(--bg)] disabled:opacity-50"
          >
            {editingTagId ? 'Переименовать тег' : 'Добавить тег'}
          </button>
          {editingTagId ? (
            <button
              type="button"
              onClick={() => {
                setEditingTagId(null);
                setTagNameInput('');
              }}
              className="cursor-pointer border border-[var(--border)] px-3.5 py-2.5 text-xs uppercase"
            >
              Отмена
            </button>
          ) : null}
        </form>

        {tagsError ? (
          <div
            role="alert"
            className="border border-[var(--loss)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--loss)]"
          >
            {tagsError}
          </div>
        ) : null}

        {tagsNotice ? (
          <div className="border border-[var(--gain)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--gain)]">
            {tagsNotice}
          </div>
        ) : null}

        {tags.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {tags.map((tag) => (
              <div
                key={tag.tagId}
                className="flex items-center gap-2 border border-[var(--border)] bg-[var(--surface-elevated)] px-3 py-1.5 text-xs"
              >
                <span className="font-medium">{tag.name}</span>
                <button
                  type="button"
                  onClick={() => {
                    setEditingTagId(tag.tagId);
                    setTagNameInput(tag.name);
                  }}
                  className="cursor-pointer text-[11px] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                >
                  Изм.
                </button>
                {confirmDeleteTagId === tag.tagId ? (
                  <>
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => handleDeleteTag(tag.tagId)}
                      className="cursor-pointer text-[11px] font-semibold text-[var(--loss)]"
                    >
                      Удалить?
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteTagId(null)}
                      className="cursor-pointer text-[11px] text-[var(--ink-muted)]"
                    >
                      Нет
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteTagId(tag.tagId)}
                    className="cursor-pointer text-[11px] text-[var(--ink-muted)] hover:text-[var(--loss)]"
                  >
                    ×
                  </button>
                )}
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-[var(--ink-muted)]">Тегов пока не создано.</p>
        )}

        {activePortfolioId && activePortfolioName ? (
          <div className="space-y-2 pt-2">
            <h3 className="text-xs font-semibold tracking-wider text-[var(--ink-muted)] uppercase">
              Назначение тегов активам портфеля «{activePortfolioName}»
            </h3>
            {assets.length === 0 || tags.length === 0 ? (
              <p className="text-xs text-[var(--ink-muted)]">
                {assets.length === 0
                  ? 'В активном портфеле пока нет активов для разметки тегами.'
                  : 'Создайте хотя бы один тег выше, чтобы привязывать его к позициям.'}
              </p>
            ) : (
              <div className="overflow-x-auto border border-[var(--border)]">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border)] bg-[var(--surface-elevated)] text-[11px] text-[var(--ink-muted)] uppercase">
                      <th className="px-3 py-2">Актив</th>
                      <th className="px-3 py-2 text-right">Количество</th>
                      <th className="px-3 py-2">Привязанные теги</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {assets.map((asset) => {
                      const assigned = new Set(asset.tags);
                      return (
                        <tr key={asset.assetId}>
                          <td className="px-3 py-2">
                            <span className="font-mono-tabular font-semibold">{asset.ticker}</span>
                            <span className="ml-2 text-[var(--ink-muted)]">{asset.name}</span>
                          </td>
                          <td className="font-mono-tabular px-3 py-2 text-right">
                            {formatQty(asset.quantity)}
                          </td>
                          <td className="px-3 py-2">
                            <div className="flex flex-wrap gap-1.5">
                              {tags.map((tag) => {
                                const isOn = assigned.has(tag.name);
                                return (
                                  <button
                                    key={tag.tagId}
                                    type="button"
                                    disabled={isPending}
                                    onClick={() =>
                                      handleToggleAssetTag(asset.assetId, tag.tagId, !isOn)
                                    }
                                    className={`cursor-pointer border px-2 py-1 text-[11px] ${
                                      isOn
                                        ? 'border-[var(--accent)] bg-[var(--accent-surface)] font-semibold text-[var(--ink)]'
                                        : 'border-[var(--border)] text-[var(--ink-muted)] hover:border-[var(--ink)]'
                                    }`}
                                  >
                                    {isOn ? `✓ ${tag.name}` : `+ ${tag.name}`}
                                  </button>
                                );
                              })}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : null}
      </section>

      {/* уведомления */}
      <section className="space-y-4 border border-[var(--border)] bg-[var(--surface)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)] pb-4">
          <h2 className="text-sm font-semibold tracking-wider uppercase">
            Центр уведомлений ({notifications.length})
          </h2>
          {notifications.length > 0 ? (
            <button
              type="button"
              disabled={isPending}
              onClick={handleDismissAll}
              className="cursor-pointer border border-[var(--border)] px-3 py-1.5 text-[11px] uppercase hover:border-[var(--ink)] disabled:opacity-50"
            >
              Очистить все
            </button>
          ) : null}
        </div>

        {notifError ? (
          <div
            role="alert"
            className="border border-[var(--loss)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--loss)]"
          >
            {notifError}
          </div>
        ) : null}

        {notifications.length === 0 ? (
          <p className="text-xs text-[var(--ink-muted)]">Активных уведомлений нет.</p>
        ) : (
          <div className="divide-y divide-[var(--border)] border border-[var(--border)]">
            {notifications.map((n) => (
              <div
                key={n.notificationId}
                className="flex flex-wrap items-start justify-between gap-4 p-4 text-xs"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge tone={severityTone(n.severity)}>{n.severity}</StatusBadge>
                    <span className="font-semibold">{n.title}</span>
                    <span className="font-mono-tabular text-[11px] text-[var(--ink-muted)]">
                      {n.source} · {formatDateTimeRu(n.createdAtUtc)}
                    </span>
                  </div>
                  <p className="text-[var(--ink-muted)]">{n.message}</p>
                </div>
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => handleDismissNotification(n.notificationId)}
                  className="cursor-pointer border border-[var(--border)] px-2.5 py-1 text-[11px] uppercase hover:border-[var(--ink)] disabled:opacity-50"
                >
                  Скрыть
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
