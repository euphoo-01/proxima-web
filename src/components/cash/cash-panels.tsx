'use client';

import { useActionState, useState } from 'react';
import {
  evaluateSnapshotAction,
  postCashAction,
  postExchangeAction,
  type CashActionFeedback,
  type SnapshotActionState,
} from '@/app/(workspace)/cash/actions';
import {
  formatDateTimeRu,
  formatMoney,
  formatNumber,
  toDateTimeLocalValue,
} from '@/application/formatters';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { StatusBadge } from '@/components/ui/status-badge';
import type {
  CashBalance,
  CashOperation,
  ExchangeOperation,
} from '@/domain/cash/types';
import type { CurrencyItem } from '@/domain/catalog/types';

interface CashPanelsProps {
  portfolioId: string;
  baseCurrency: string;
  balances: CashBalance[];
  operations: CashOperation[];
  exchanges: ExchangeOperation[];
  currencies: CurrencyItem[];
}

const EMPTY_FEEDBACK: CashActionFeedback = {};
const EMPTY_SNAPSHOT: SnapshotActionState = {};

function localToIso(value: string): string {
  if (!value) return '';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? '' : parsed.toISOString();
}

function issueLabel(kind: string): string {
  switch (kind) {
    case 'cash_fx':
      return 'Нет курса валюты для денежного остатка';
    case 'price':
      return 'Нет котировки инструмента на дату';
    case 'asset_fx':
      return 'Нет курса валюты для актива';
    case 'external_flow_fx':
      return 'Нет курса валюты для внешнего пополнения/вывода';
    case 'opening_position':
      return 'Начальная позиция без истории покупок';
    default:
      return kind;
  }
}

export function CashPanels({
  portfolioId,
  baseCurrency,
  balances,
  operations,
  exchanges,
  currencies,
}: CashPanelsProps) {
  const [cashState, cashFormAction, isPostingCash] = useActionState(
    postCashAction,
    EMPTY_FEEDBACK
  );
  const [fxState, fxFormAction, isPostingFx] = useActionState(
    postExchangeAction,
    EMPTY_FEEDBACK
  );
  const [snapshotState, snapshotFormAction, isEvaluating] = useActionState(
    evaluateSnapshotAction,
    EMPTY_SNAPSHOT
  );

  const [cashDateLocal, setCashDateLocal] = useState(() => toDateTimeLocalValue());
  const [fxDateLocal, setFxDateLocal] = useState(() => toDateTimeLocalValue());
  const [asOfDateLocal, setAsOfDateLocal] = useState(() => toDateTimeLocalValue());
  const [debitInput, setDebitInput] = useState('');
  const [creditInput, setCreditInput] = useState('');

  const debitNum = Number(debitInput.replace(',', '.'));
  const creditNum = Number(creditInput.replace(',', '.'));
  const impliedRate =
    Number.isFinite(debitNum) && debitNum > 0 && Number.isFinite(creditNum) && creditNum > 0
      ? creditNum / debitNum
      : null;

  return (
    <div className="space-y-8">
      {/* остатки по валютам */}
      <section className="grid grid-cols-1 border border-[var(--border)] bg-[var(--surface)] sm:grid-cols-3">
        {currencies.map((currency, idx) => {
          const matched = balances.find((b) => b.currency === currency.code);
          const value = matched ? matched.balance : 0;
          return (
            <div
              key={currency.code}
              className={`p-5 ${
                idx < currencies.length - 1
                  ? 'border-b border-[var(--border)] sm:border-r sm:border-b-0'
                  : ''
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs text-[var(--ink-muted)] uppercase">
                  Остаток {currency.code}
                </span>
                <span className="font-mono-tabular text-xs text-[var(--ink-muted)]">
                  {currency.symbol}
                </span>
              </div>
              <div className="font-mono-tabular mt-2 text-2xl font-semibold">
                {formatMoney(value, currency.code)}
              </div>
            </div>
          );
        })}
      </section>

      {/* три рабочих модуля: пополнение/вывод, фактический обмен, историческая оценка */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        {/* пополнение / вывод */}
        <section className="border border-[var(--border)] bg-[var(--surface)] p-6">
          <h2 className="border-b border-[var(--border)] pb-3 text-sm font-semibold tracking-wider uppercase">
            Пополнение и вывод
          </h2>
          <form action={cashFormAction} className="mt-5 space-y-4">
            <input type="hidden" name="portfolioId" value={portfolioId} />
            <input type="hidden" name="tradeDateIso" value={localToIso(cashDateLocal)} />

            {cashState.error ? (
              <div
                role="alert"
                className="border border-[var(--loss)] bg-[var(--surface-elevated)] px-3.5 py-2.5 text-xs text-[var(--loss)]"
              >
                {cashState.error}
              </div>
            ) : null}
            {cashState.success ? (
              <div
                role="status"
                className="border border-[var(--gain)] bg-[var(--surface-elevated)] px-3.5 py-2.5 text-xs text-[var(--gain)]"
              >
                {cashState.success}
              </div>
            ) : null}

            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="cash-type"
                  className="text-xs font-medium tracking-wider uppercase"
                >
                  Операция
                </label>
                <select
                  id="cash-type"
                  name="type"
                  defaultValue="Deposit"
                  className="h-11 border border-[var(--border)] bg-[var(--surface-elevated)] px-3 text-sm text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
                >
                  <option value="Deposit">Пополнение</option>
                  <option value="Withdrawal">Вывод</option>
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="cash-currency"
                  className="text-xs font-medium tracking-wider uppercase"
                >
                  Валюта
                </label>
                <select
                  id="cash-currency"
                  name="currency"
                  defaultValue={baseCurrency}
                  className="font-mono-tabular h-11 border border-[var(--border)] bg-[var(--surface-elevated)] px-3 text-sm text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
                >
                  {currencies.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <Input
              name="amount"
              label="Сумма"
              inputMode="decimal"
              placeholder="1000.00"
              required
            />

            <Input
              name="cashDateLocal"
              type="datetime-local"
              label="Дата и время"
              value={cashDateLocal}
              onChange={(e) => setCashDateLocal(e.target.value)}
              required
            />

            <Button type="submit" loading={isPostingCash} className="w-full">
              Провести операцию
            </Button>
          </form>
        </section>

        {/* обмен валют */}
        <section className="border border-[var(--border)] bg-[var(--surface)] p-6">
          <h2 className="border-b border-[var(--border)] pb-3 text-sm font-semibold tracking-wider uppercase">
            Фактический обмен валют
          </h2>
          <form action={fxFormAction} className="mt-5 space-y-4">
            <input type="hidden" name="portfolioId" value={portfolioId} />
            <input type="hidden" name="tradeDateIso" value={localToIso(fxDateLocal)} />

            {fxState.error ? (
              <div
                role="alert"
                className="border border-[var(--loss)] bg-[var(--surface-elevated)] px-3.5 py-2.5 text-xs text-[var(--loss)]"
              >
                {fxState.error}
              </div>
            ) : null}
            {fxState.success ? (
              <div
                role="status"
                className="border border-[var(--gain)] bg-[var(--surface-elevated)] px-3.5 py-2.5 text-xs text-[var(--gain)]"
              >
                {fxState.success}
              </div>
            ) : null}

            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="fx-from"
                  className="text-xs font-medium tracking-wider uppercase"
                >
                  Списать из
                </label>
                <select
                  id="fx-from"
                  name="fromCurrency"
                  defaultValue="USD"
                  className="font-mono-tabular h-11 border border-[var(--border)] bg-[var(--surface-elevated)] px-3 text-sm text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
                >
                  {currencies.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="fx-to"
                  className="text-xs font-medium tracking-wider uppercase"
                >
                  Зачислить в
                </label>
                <select
                  id="fx-to"
                  name="toCurrency"
                  defaultValue="EUR"
                  className="font-mono-tabular h-11 border border-[var(--border)] bg-[var(--surface-elevated)] px-3 text-sm text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
                >
                  {currencies.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Input
                name="debitAmount"
                label="Сумма списания"
                inputMode="decimal"
                placeholder="500"
                value={debitInput}
                onChange={(e) => setDebitInput(e.target.value)}
                required
              />
              <Input
                name="creditAmount"
                label="Сумма зачисления"
                inputMode="decimal"
                placeholder="460"
                value={creditInput}
                onChange={(e) => setCreditInput(e.target.value)}
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Input
                name="feeAmount"
                label="Комиссия (вал. списания)"
                inputMode="decimal"
                defaultValue="0"
              />
              <Input
                name="fxDateLocal"
                type="datetime-local"
                label="Дата обмена"
                value={fxDateLocal}
                onChange={(e) => setFxDateLocal(e.target.value)}
                required
              />
            </div>

            {impliedRate !== null ? (
              <div className="font-mono-tabular border border-[var(--border)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink-muted)]">
                Фактический курс сделки: {formatNumber(impliedRate, 6)}
              </div>
            ) : null}

            <Button type="submit" variant="secondary" loading={isPostingFx} className="w-full">
              Провести обмен
            </Button>
          </form>
        </section>

        {/* историческая оценка портфеля */}
        <section className="border border-[var(--border)] bg-[var(--surface)] p-6">
          <h2 className="border-b border-[var(--border)] pb-3 text-sm font-semibold tracking-wider uppercase">
            Оценка на дату (FX без записи)
          </h2>

          <form action={snapshotFormAction} className="mt-5 space-y-4">
            <input type="hidden" name="portfolioId" value={portfolioId} />
            <input type="hidden" name="asOfIso" value={localToIso(asOfDateLocal)} />

            {snapshotState.error ? (
              <div
                role="alert"
                className="border border-[var(--loss)] bg-[var(--surface-elevated)] px-3.5 py-2.5 text-xs text-[var(--loss)]"
              >
                {snapshotState.error}
              </div>
            ) : null}

            <Input
              name="asOfLocal"
              type="datetime-local"
              label="Момент оценки"
              value={asOfDateLocal}
              onChange={(e) => setAsOfDateLocal(e.target.value)}
              required
            />

            <Button type="submit" variant="secondary" loading={isEvaluating} className="w-full">
              Рассчитать оценку в Oracle
            </Button>
          </form>

          {snapshotState.snapshot ? (
            <div className="mt-5 space-y-3 border-t border-[var(--border)] pt-4 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-[var(--ink-muted)]">Базовая валюта</span>
                <span className="font-mono-tabular font-semibold">
                  {snapshotState.snapshot.baseCurrency}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[var(--ink-muted)]">Итого стоимость</span>
                <span className="font-mono-tabular font-semibold">
                  {formatMoney(
                    snapshotState.snapshot.totalValue,
                    snapshotState.snapshot.baseCurrency
                  )}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[var(--ink-muted)]">Деньги / Активы</span>
                <span className="font-mono-tabular">
                  {formatMoney(
                    snapshotState.snapshot.cashValue,
                    snapshotState.snapshot.baseCurrency
                  )}{' '}
                  /{' '}
                  {formatMoney(
                    snapshotState.snapshot.assetValue,
                    snapshotState.snapshot.baseCurrency
                  )}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[var(--ink-muted)]">Чистые внешние потоки</span>
                <span className="font-mono-tabular">
                  {formatMoney(
                    snapshotState.snapshot.netExternalFlows,
                    snapshotState.snapshot.baseCurrency
                  )}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[var(--ink-muted)]">P&amp;L / ROI</span>
                <span className="font-mono-tabular">
                  {formatMoney(snapshotState.snapshot.pnl, snapshotState.snapshot.baseCurrency)} (
                  {snapshotState.snapshot.roiPercent !== null
                    ? `${formatNumber(snapshotState.snapshot.roiPercent, 2)}%`
                    : '—'}
                  )
                </span>
              </div>

              {snapshotState.snapshot.missingCount > 0 ? (
                <div className="border border-[var(--warn)] bg-[var(--surface-elevated)] p-3">
                  <div className="font-semibold text-[var(--warn)]">
                    Неполные данные ({snapshotState.snapshot.missingCount})
                  </div>
                  <ul className="mt-2 space-y-1 text-[var(--ink-muted)]">
                    {snapshotState.snapshot.issues.map((issue, idx) => (
                      <li key={`${issue.kind}-${idx}`}>
                        · {issueLabel(issue.kind)}
                        {issue.label ? ` (${issue.label})` : ''}
                        {issue.currency ? ` [${issue.currency}]` : ''}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <StatusBadge tone="gain">Данные на дату полные</StatusBadge>
              )}
            </div>
          ) : null}
        </section>
      </div>

      {/* таблицы историй */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <section className="border border-[var(--border)] bg-[var(--surface)]">
          <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3.5">
            <h2 className="text-sm font-semibold tracking-wider uppercase">
              Пополнения и выводы
            </h2>
            <span className="font-mono-tabular text-xs text-[var(--ink-muted)]">
              {operations.length}
            </span>
          </div>
          {operations.length === 0 ? (
            <div className="p-6 text-sm text-[var(--ink-muted)]">Денежных операций пока нет.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[var(--border)] bg-[var(--surface-elevated)] text-xs text-[var(--ink-muted)] uppercase">
                    <th className="px-4 py-2.5 font-medium">Дата</th>
                    <th className="px-4 py-2.5 font-medium">Тип</th>
                    <th className="px-4 py-2.5 text-right font-medium">Сумма</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {operations.map((op) => (
                    <tr key={op.transactionId}>
                      <td className="font-mono-tabular px-4 py-2.5 text-xs">
                        {formatDateTimeRu(op.tradeDate)}
                      </td>
                      <td className="px-4 py-2.5">
                        <StatusBadge tone={op.type === 'Deposit' ? 'gain' : 'warn'}>
                          {op.type === 'Deposit' ? 'Пополнение' : 'Вывод'}
                        </StatusBadge>
                      </td>
                      <td className="font-mono-tabular px-4 py-2.5 text-right font-medium">
                        {op.type === 'Deposit' ? '+' : '−'}
                        {formatMoney(op.amount, op.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="border border-[var(--border)] bg-[var(--surface)]">
          <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3.5">
            <h2 className="text-sm font-semibold tracking-wider uppercase">
              История обменов валют
            </h2>
            <span className="font-mono-tabular text-xs text-[var(--ink-muted)]">
              {exchanges.length}
            </span>
          </div>
          {exchanges.length === 0 ? (
            <div className="p-6 text-sm text-[var(--ink-muted)]">Обменов валют пока нет.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[var(--border)] bg-[var(--surface-elevated)] text-xs text-[var(--ink-muted)] uppercase">
                    <th className="px-4 py-2.5 font-medium">Дата</th>
                    <th className="px-4 py-2.5 text-right font-medium">Списано</th>
                    <th className="px-4 py-2.5 text-right font-medium">Зачислено</th>
                    <th className="px-4 py-2.5 text-right font-medium">Комиссия</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {exchanges.map((fx, idx) => (
                    <tr key={`${fx.tradeDate}-${idx}`}>
                      <td className="font-mono-tabular px-4 py-2.5 text-xs">
                        {formatDateTimeRu(fx.tradeDate)}
                      </td>
                      <td className="font-mono-tabular px-4 py-2.5 text-right text-[var(--loss)]">
                        −{formatMoney(fx.debitAmount, fx.fromCurrency)}
                      </td>
                      <td className="font-mono-tabular px-4 py-2.5 text-right text-[var(--gain)]">
                        +{formatMoney(fx.creditAmount, fx.toCurrency)}
                      </td>
                      <td className="font-mono-tabular px-4 py-2.5 text-right text-[var(--ink-muted)]">
                        {formatMoney(fx.feeAmount, fx.fromCurrency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
