'use client';

import { useActionState, useState } from 'react';
import { selectPortfolioAction } from '@/app/(workspace)/actions';
import {
  archivePortfolioAction,
  createPortfolioAction,
  updatePortfolioAction,
  type ActionFeedback,
} from '@/app/(workspace)/portfolios/actions';
import { formatDateTimeRu, formatMoney, formatQty } from '@/application/formatters';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { StatusBadge } from '@/components/ui/status-badge';
import type { UserRole } from '@/domain/auth/types';
import type { CurrencyItem } from '@/domain/catalog/types';
import type { Portfolio, PortfolioAsset } from '@/domain/portfolios/types';

interface PortfolioPanelsProps {
  role: UserRole;
  portfolios: Portfolio[];
  activePortfolio: Portfolio | null;
  assets: PortfolioAsset[];
  currencies: CurrencyItem[];
}

const EMPTY_FEEDBACK: ActionFeedback = {};

function FeedbackBanner({ feedback }: { feedback: ActionFeedback }) {
  if (!feedback.error && !feedback.success) return null;
  return (
    <div
      role={feedback.error ? 'alert' : 'status'}
      className={`border px-4 py-3 text-xs ${
        feedback.error
          ? 'border-[var(--loss)] bg-[var(--surface-elevated)] text-[var(--loss)]'
          : 'border-[var(--gain)] bg-[var(--surface-elevated)] text-[var(--gain)]'
      }`}
    >
      {feedback.error ?? feedback.success}
    </div>
  );
}

function PortfolioRowCard({
  portfolio,
  isActive,
  isConsultant,
}: {
  portfolio: Portfolio;
  isActive: boolean;
  isConsultant: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [updateState, updateFormAction, isUpdating] = useActionState(
    updatePortfolioAction,
    EMPTY_FEEDBACK
  );
  const [archiveState, archiveFormAction, isArchiving] = useActionState(
    archivePortfolioAction,
    EMPTY_FEEDBACK
  );

  return (
    <div className="border-b border-[var(--border)] p-5 last:border-b-0">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h3 className="text-base font-semibold">{portfolio.name}</h3>
            <StatusBadge tone={isActive ? 'accent' : 'neutral'}>
              {portfolio.baseCurrency}
            </StatusBadge>
            {portfolio.clientLabel ? (
              <StatusBadge tone="neutral">Клиент: {portfolio.clientLabel}</StatusBadge>
            ) : null}
            {isActive ? <StatusBadge tone="gain">Активен</StatusBadge> : null}
          </div>
          {portfolio.description ? (
            <p className="mt-1.5 text-sm text-[var(--ink-muted)]">{portfolio.description}</p>
          ) : null}
          <div className="font-mono-tabular mt-2 text-[11px] text-[var(--ink-muted)]">
            Обновлён: {formatDateTimeRu(portfolio.updatedAt)}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isActive ? (
            <form action={selectPortfolioAction}>
              <input type="hidden" name="portfolioId" value={portfolio.portfolioId} />
              <Button type="submit" variant="secondary" size="sm">
                Выбрать
              </Button>
            </form>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setEditing((prev) => !prev);
              setConfirmArchive(false);
            }}
          >
            {editing ? 'Скрыть' : 'Изменить'}
          </Button>
          {!confirmArchive ? (
            <Button
              type="button"
              variant="danger"
              size="sm"
              onClick={() => {
                setConfirmArchive(true);
                setEditing(false);
              }}
            >
              Архивировать
            </Button>
          ) : null}
        </div>
      </div>

      {confirmArchive ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border border-[var(--loss)] bg-[var(--surface-elevated)] p-3">
          <span className="text-xs text-[var(--ink)]">
            Перенести портфель «{portfolio.name}» в архив? Он исчезнет из активного списка, но
            история и аудит сохранятся.
          </span>
          <div className="flex items-center gap-2">
            <form action={archiveFormAction}>
              <input type="hidden" name="portfolioId" value={portfolio.portfolioId} />
              <Button type="submit" variant="danger" size="sm" loading={isArchiving}>
                Подтвердить архивацию
              </Button>
            </form>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setConfirmArchive(false)}
            >
              Отмена
            </Button>
          </div>
        </div>
      ) : null}

      <div className="mt-3 space-y-2">
        <FeedbackBanner feedback={updateState} />
        <FeedbackBanner feedback={archiveState} />
      </div>

      {editing ? (
        <form
          action={updateFormAction}
          className="mt-4 grid grid-cols-1 gap-4 border border-[var(--border)] bg-[var(--surface-elevated)] p-4 md:grid-cols-2"
        >
          <input type="hidden" name="portfolioId" value={portfolio.portfolioId} />
          <Input
            name="name"
            label="Название"
            defaultValue={portfolio.name}
            required
            maxLength={255}
          />
          {isConsultant ? (
            <Input
              name="clientLabel"
              label="Клиентская метка"
              defaultValue={portfolio.clientLabel ?? ''}
              placeholder="Иванов И.И."
              maxLength={255}
            />
          ) : (
            <div className="flex items-end pb-2 text-xs text-[var(--ink-muted)]">
              Базовая валюта ({portfolio.baseCurrency}) задаётся один раз при создании.
            </div>
          )}
          <div className="md:col-span-2">
            <Input
              name="description"
              label="Описание"
              defaultValue={portfolio.description ?? ''}
              maxLength={2000}
            />
          </div>
          <div className="flex items-center gap-3 md:col-span-2">
            <Button type="submit" size="sm" loading={isUpdating}>
              Сохранить изменения
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(false)}>
              Отмена
            </Button>
          </div>
        </form>
      ) : null}
    </div>
  );
}

export function PortfolioPanels({
  role,
  portfolios,
  activePortfolio,
  assets,
  currencies,
}: PortfolioPanelsProps) {
  const isConsultant = role === 'FinancialConsultant';
  const [createState, createFormAction, isCreating] = useActionState(
    createPortfolioAction,
    EMPTY_FEEDBACK
  );

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* создание портфеля */}
        <section className="border border-[var(--border)] bg-[var(--surface)] p-6 xl:col-span-5">
          <h2 className="border-b border-[var(--border)] pb-3 text-sm font-semibold tracking-wider uppercase">
            Новый портфель
          </h2>

          <form action={createFormAction} className="mt-5 space-y-4">
            <FeedbackBanner feedback={createState} />

            <Input
              name="name"
              label="Название портфеля"
              placeholder={isConsultant ? 'Клиентский рост USD' : 'Долгосрочный портфель'}
              required
              maxLength={255}
            />

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="portfolio-base-currency"
                className="text-xs font-medium tracking-wider uppercase"
              >
                Базовая валюта оценки
              </label>
              <select
                id="portfolio-base-currency"
                name="baseCurrency"
                defaultValue="USD"
                className="font-mono-tabular h-11 border border-[var(--border)] bg-[var(--surface-elevated)] px-3 text-sm text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
              >
                {currencies.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} — {c.name} ({c.symbol})
                  </option>
                ))}
              </select>
            </div>

            {isConsultant ? (
              <Input
                name="clientLabel"
                label="Клиентская метка"
                placeholder="Например: Соколов Д.А."
                hint="Поле доступно только финансовому консультанту."
                maxLength={255}
              />
            ) : null}

            <Input
              name="description"
              label="Описание (необязательно)"
              placeholder="Стратегия, горизонт или заметки"
              maxLength={2000}
            />

            <Button type="submit" loading={isCreating} className="w-full">
              Создать портфель
            </Button>
          </form>
        </section>

        {/* список портфелей */}
        <section className="border border-[var(--border)] bg-[var(--surface)] xl:col-span-7">
          <div className="flex items-center justify-between border-b border-[var(--border)] px-6 py-4">
            <h2 className="text-sm font-semibold tracking-wider uppercase">
              Доступные портфели
            </h2>
            <span className="font-mono-tabular text-xs text-[var(--ink-muted)]">
              {portfolios.length} шт.
            </span>
          </div>

          {portfolios.length === 0 ? (
            <div className="p-8 text-sm text-[var(--ink-muted)]">
              Активных портфелей пока нет. Заполните форму слева, чтобы создать первый портфель и
              начать учёт.
            </div>
          ) : (
            <div>
              {portfolios.map((portfolio) => (
                <PortfolioRowCard
                  key={portfolio.portfolioId}
                  portfolio={portfolio}
                  isActive={activePortfolio?.portfolioId === portfolio.portfolioId}
                  isConsultant={isConsultant}
                />
              ))}
            </div>
          )}
        </section>
      </div>

      {/* состав активов активного портфеля */}
      {activePortfolio ? (
        <section className="border border-[var(--border)] bg-[var(--surface)]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-6 py-4">
            <h2 className="text-sm font-semibold tracking-wider uppercase">
              Активы портфеля «{activePortfolio.name}»
            </h2>
            <span className="font-mono-tabular text-xs text-[var(--ink-muted)]">
              Позиций: {assets.length}
            </span>
          </div>

          {assets.length === 0 ? (
            <div className="p-6 text-sm text-[var(--ink-muted)]">
              В этом портфеле пока нет купленных активов. Пополните счёт в разделе «Деньги и обмен»
              и оформите первую сделку в «Сделки и история».
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[var(--border)] bg-[var(--surface-elevated)] text-xs text-[var(--ink-muted)] uppercase">
                    <th className="px-5 py-3 font-medium">Тикер</th>
                    <th className="px-5 py-3 font-medium">Инструмент</th>
                    <th className="px-5 py-3 text-right font-medium">Количество</th>
                    <th className="px-5 py-3 text-right font-medium">Средняя себест. FIFO</th>
                    <th className="px-5 py-3 text-right font-medium">Текущая цена</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {assets.map((asset) => (
                    <tr key={asset.assetId} className="hover:bg-[var(--surface-elevated)]">
                      <td className="font-mono-tabular px-5 py-3 font-semibold">{asset.ticker}</td>
                      <td className="px-5 py-3">{asset.name}</td>
                      <td className="font-mono-tabular px-5 py-3 text-right">
                        {formatQty(asset.quantity)}
                      </td>
                      <td className="font-mono-tabular px-5 py-3 text-right">
                        {formatMoney(asset.averageBuyPrice, asset.currency, 4)}
                      </td>
                      <td className="font-mono-tabular px-5 py-3 text-right text-[var(--ink-muted)]">
                        {formatMoney(asset.currentPrice, asset.currency, 4)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}
    </div>
  );
}
