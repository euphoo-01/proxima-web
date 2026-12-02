'use client';

import { useActionState, useState } from 'react';
import {
  correctHistoryAction,
  deleteHistoryAction,
  postTradeAction,
  type TradeActionFeedback,
} from '@/app/(workspace)/trades/actions';
import {
  formatDateTimeRu,
  formatMoney,
  formatNumber,
  formatQty,
  toDateTimeLocalValue,
} from '@/application/formatters';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { StatusBadge } from '@/components/ui/status-badge';
import type { CashBalance } from '@/domain/cash/types';
import type { InstrumentItem } from '@/domain/catalog/types';
import type {
  LedgerTransaction,
  RealizedPnlEntry,
  TradePosition,
  TransactionKind,
} from '@/domain/trades/types';

interface TradePanelsProps {
  portfolioId: string;
  fifoComplete: boolean;
  positions: TradePosition[];
  balances: CashBalance[];
  realizedResults: RealizedPnlEntry[];
  transactions: LedgerTransaction[];
  instruments: InstrumentItem[];
}

const EMPTY_FEEDBACK: TradeActionFeedback = {};

function localToIso(value: string): string {
  if (!value) return '';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString();
}

function txTypeLabel(type: TransactionKind): string {
  switch (type) {
    case 'Buy':
      return 'Покупка';
    case 'Sell':
      return 'Продажа';
    case 'Deposit':
      return 'Пополнение';
    case 'Withdrawal':
      return 'Вывод';
    case 'FxDebit':
      return 'FX списание';
    case 'FxCredit':
      return 'FX зачисление';
  }
}

function txTone(type: TransactionKind): 'gain' | 'loss' | 'warn' | 'accent' | 'neutral' {
  if (type === 'Buy' || type === 'FxCredit') return 'accent';
  if (type === 'Sell' || type === 'Deposit') return 'gain';
  if (type === 'Withdrawal' || type === 'FxDebit') return 'warn';
  return 'neutral';
}

function HistoryRow({
  portfolioId,
  tx,
  ticker,
}: {
  portfolioId: string;
  tx: LedgerTransaction;
  ticker: string | null;
}) {
  const isTrade = tx.type === 'Buy' || tx.type === 'Sell';
  const isEditable = isTrade || tx.type === 'Deposit' || tx.type === 'Withdrawal';

  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // держим черновик в состоянии, чтобы при отказе oracle введённые числа не сбрасывались
  const [dateLocal, setDateLocal] = useState(() => toDateTimeLocalValue(tx.tradeDate));
  const [orderInput, setOrderInput] = useState(() => String(tx.operationOrder));
  const [qtyInput, setQtyInput] = useState(() => String(tx.quantity));
  const [priceInput, setPriceInput] = useState(() => String(tx.price));
  const [cashInput, setCashInput] = useState(() => String(tx.grossAmount));
  const [feeInput, setFeeInput] = useState(() => String(tx.feeAmount));

  const [editState, editFormAction, isSaving] = useActionState(
    correctHistoryAction,
    EMPTY_FEEDBACK
  );
  const [deleteState, deleteFormAction, isDeleting] = useActionState(
    deleteHistoryAction,
    EMPTY_FEEDBACK
  );

  return (
    <div className="border-b border-[var(--border)] px-5 py-4 last:border-b-0">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <StatusBadge tone={txTone(tx.type)}>{txTypeLabel(tx.type)}</StatusBadge>
          {ticker ? <span className="font-mono-tabular text-sm font-semibold">{ticker}</span> : null}
          <span className="font-mono-tabular text-xs text-[var(--ink-muted)]">
            {formatDateTimeRu(tx.tradeDate)} · шаг #{tx.operationOrder}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <div className="text-right text-xs">
            {isTrade ? (
              <div className="font-mono-tabular">
                {formatQty(tx.quantity)} × {formatMoney(tx.price, tx.currency, 4)} ={' '}
                <strong className="font-semibold text-[var(--ink)]">
                  {formatMoney(tx.grossAmount, tx.currency)}
                </strong>
                {tx.feeAmount > 0 ? ` · ком. ${formatMoney(tx.feeAmount, tx.currency, 4)}` : ''}
              </div>
            ) : (
              <div className="font-mono-tabular font-semibold">
                {formatMoney(tx.grossAmount, tx.currency)}
                {tx.feeAmount > 0 ? ` · ком. ${formatMoney(tx.feeAmount, tx.currency, 4)}` : ''}
              </div>
            )}
          </div>

          {isEditable ? (
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setEditing((prev) => !prev);
                  setConfirmDelete(false);
                }}
              >
                {editing ? 'Свернуть' : 'Исправить'}
              </Button>
              {!confirmDelete ? (
                <Button
                  type="button"
                  variant="danger"
                  size="sm"
                  onClick={() => {
                    setConfirmDelete(true);
                    setEditing(false);
                  }}
                >
                  Удалить
                </Button>
              ) : null}
            </div>
          ) : (
            <span className="text-xs text-[var(--ink-muted)]">Обмен (неделимая пара)</span>
          )}
        </div>
      </div>

      {editState.error ? (
        <div
          role="alert"
          className="mt-3 border border-[var(--loss)] bg-[var(--surface-elevated)] px-3.5 py-2.5 text-xs text-[var(--loss)]"
        >
          {editState.error}
        </div>
      ) : null}
      {editState.success ? (
        <div
          role="status"
          className="mt-3 border border-[var(--gain)] bg-[var(--surface-elevated)] px-3.5 py-2.5 text-xs text-[var(--gain)]"
        >
          {editState.success}
        </div>
      ) : null}
      {deleteState.error ? (
        <div
          role="alert"
          className="mt-3 border border-[var(--loss)] bg-[var(--surface-elevated)] px-3.5 py-2.5 text-xs text-[var(--loss)]"
        >
          {deleteState.error}
        </div>
      ) : null}

      {confirmDelete ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border border-[var(--loss)] bg-[var(--surface-elevated)] p-3">
          <span className="text-xs">
            Удалить операцию и перепроверить всю последующую историю FIFO в Oracle?
          </span>
          <div className="flex items-center gap-2">
            <form action={deleteFormAction}>
              <input type="hidden" name="portfolioId" value={portfolioId} />
              <input type="hidden" name="transactionId" value={tx.transactionId} />
              <Button type="submit" variant="danger" size="sm" loading={isDeleting}>
                Подтвердить удаление
              </Button>
            </form>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setConfirmDelete(false)}
            >
              Отмена
            </Button>
          </div>
        </div>
      ) : null}

      {editing ? (
        <form
          action={editFormAction}
          className="mt-3 grid grid-cols-1 gap-3 border border-[var(--border)] bg-[var(--surface-elevated)] p-4 sm:grid-cols-2 lg:grid-cols-5"
        >
          <input type="hidden" name="portfolioId" value={portfolioId} />
          <input type="hidden" name="transactionId" value={tx.transactionId} />
          <input type="hidden" name="kind" value={tx.type} />
          <input type="hidden" name="tradeDateIso" value={localToIso(dateLocal)} />

          <Input
            name="editDateLocal"
            type="datetime-local"
            label="Дата и время"
            value={dateLocal}
            onChange={(e) => setDateLocal(e.target.value)}
            required
          />

          <Input
            name="operationOrder"
            type="number"
            min={0}
            step={1}
            label="Порядок в дате"
            value={orderInput}
            onChange={(e) => setOrderInput(e.target.value)}
            required
          />

          {isTrade ? (
            <>
              <Input
                name="quantity"
                label="Количество"
                inputMode="decimal"
                value={qtyInput}
                onChange={(e) => setQtyInput(e.target.value)}
                required
              />
              <Input
                name="price"
                label={`Цена (${tx.currency})`}
                inputMode="decimal"
                value={priceInput}
                onChange={(e) => setPriceInput(e.target.value)}
                required
              />
            </>
          ) : (
            <Input
              name="cashAmount"
              label={`Сумма (${tx.currency})`}
              inputMode="decimal"
              value={cashInput}
              onChange={(e) => setCashInput(e.target.value)}
              required
            />
          )}

          <Input
            name="feeAmount"
            label={`Комиссия (${tx.currency})`}
            inputMode="decimal"
            value={feeInput}
            onChange={(e) => setFeeInput(e.target.value)}
          />

          <div className="flex items-center gap-3 sm:col-span-2 lg:col-span-5">
            <Button type="submit" size="sm" loading={isSaving}>
              Сохранить правку и пересчитать FIFO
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

export function TradePanels({
  portfolioId,
  fifoComplete,
  positions,
  balances,
  realizedResults,
  transactions,
  instruments,
}: TradePanelsProps) {
  const [tradeState, tradeFormAction, isPostingTrade] = useActionState(
    postTradeAction,
    EMPTY_FEEDBACK
  );

  const [tradeDateLocal, setTradeDateLocal] = useState(() => toDateTimeLocalValue());
  const [selectedInstrumentId, setSelectedInstrumentId] = useState(
    instruments[0]?.instrumentId ?? ''
  );
  const [side, setSide] = useState<'Buy' | 'Sell'>('Buy');
  const [qtyStr, setQtyStr] = useState('');
  const [priceStr, setPriceStr] = useState('');
  const [feeStr, setFeeStr] = useState('0');

  const selectedInstrument = instruments.find((i) => i.instrumentId === selectedInstrumentId);
  const activeCurrency = selectedInstrument?.currencyCode ?? 'USD';

  const qtyNum = Number(qtyStr.replace(',', '.'));
  const priceNum = Number(priceStr.replace(',', '.'));
  const feeNum = Number((feeStr || '0').replace(',', '.'));
  const grossPreview =
    Number.isFinite(qtyNum) && qtyNum > 0 && Number.isFinite(priceNum) && priceNum > 0
      ? qtyNum * priceNum
      : null;

  const tickerByAssetId = new Map(positions.map((p) => [p.assetId, p.ticker]));

  return (
    <div className="space-y-8">
      {!fifoComplete ? (
        <div
          role="alert"
          className="border border-[var(--warn)] bg-[var(--surface)] p-5 text-sm text-[var(--warn)]"
        >
          У этого портфеля неполная история начальных позиций: новые сделки и пересчёт FIFO
          заблокированы сервером Oracle до восстановления исходных покупок.
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* ввод новой сделки */}
        <section className="border border-[var(--border)] bg-[var(--surface)] p-6 xl:col-span-5">
          <h2 className="border-b border-[var(--border)] pb-3 text-sm font-semibold tracking-wider uppercase">
            Новая сделка
          </h2>

          <form action={tradeFormAction} className="mt-5 space-y-4">
            <input type="hidden" name="portfolioId" value={portfolioId} />
            <input type="hidden" name="tradeDateIso" value={localToIso(tradeDateLocal)} />

            {tradeState.error ? (
              <div
                role="alert"
                className="border border-[var(--loss)] bg-[var(--surface-elevated)] px-3.5 py-2.5 text-xs text-[var(--loss)]"
              >
                {tradeState.error}
              </div>
            ) : null}
            {tradeState.success ? (
              <div
                role="status"
                className="border border-[var(--gain)] bg-[var(--surface-elevated)] px-3.5 py-2.5 text-xs text-[var(--gain)]"
              >
                {tradeState.success}
              </div>
            ) : null}

            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="trade-instrument"
                  className="text-xs font-medium tracking-wider uppercase"
                >
                  Инструмент
                </label>
                <select
                  id="trade-instrument"
                  name="instrumentId"
                  value={selectedInstrumentId}
                  onChange={(e) => setSelectedInstrumentId(e.target.value)}
                  className="font-mono-tabular h-11 border border-[var(--border)] bg-[var(--surface-elevated)] px-3 text-sm text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
                >
                  {instruments.map((inst) => (
                    <option key={inst.instrumentId} value={inst.instrumentId}>
                      {inst.ticker} ({inst.currencyCode}) · {inst.instrumentType}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="trade-side"
                  className="text-xs font-medium tracking-wider uppercase"
                >
                  Направление
                </label>
                <select
                  id="trade-side"
                  name="type"
                  value={side}
                  onChange={(e) => setSide(e.target.value === 'Sell' ? 'Sell' : 'Buy')}
                  className="h-11 border border-[var(--border)] bg-[var(--surface-elevated)] px-3 text-sm text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
                >
                  <option value="Buy">Покупка (Buy)</option>
                  <option value="Sell">Продажа (Sell)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <Input
                name="quantity"
                label="Количество"
                inputMode="decimal"
                placeholder="10"
                value={qtyStr}
                onChange={(e) => setQtyStr(e.target.value)}
                required
              />
              <Input
                name="price"
                label={`Цена (${activeCurrency})`}
                inputMode="decimal"
                placeholder="150.00"
                value={priceStr}
                onChange={(e) => setPriceStr(e.target.value)}
                required
              />
              <Input
                name="feeAmount"
                label={`Комиссия (${activeCurrency})`}
                inputMode="decimal"
                value={feeStr}
                onChange={(e) => setFeeStr(e.target.value)}
              />
            </div>

            <Input
              name="tradeDateLocal"
              type="datetime-local"
              label="Дата и время сделки"
              value={tradeDateLocal}
              onChange={(e) => setTradeDateLocal(e.target.value)}
              required
            />

            {grossPreview !== null ? (
              <div className="font-mono-tabular flex items-center justify-between border border-[var(--border)] bg-[var(--surface-elevated)] px-3.5 py-2.5 text-xs">
                <span className="text-[var(--ink-muted)]">
                  {side === 'Buy' ? 'Списание с учётом комиссии' : 'Чистая выручка'}
                </span>
                <span className="font-semibold">
                  {formatMoney(
                    side === 'Buy'
                      ? grossPreview + (Number.isFinite(feeNum) ? feeNum : 0)
                      : grossPreview - (Number.isFinite(feeNum) ? feeNum : 0),
                    activeCurrency
                  )}
                </span>
              </div>
            ) : null}

            <Button type="submit" disabled={!fifoComplete} loading={isPostingTrade} className="w-full">
              {side === 'Buy' ? 'Оформить покупку' : 'Оформить продажу'}
            </Button>
          </form>
        </section>

        {/* позиции и остатки */}
        <section className="space-y-6 xl:col-span-7">
          <div className="border border-[var(--border)] bg-[var(--surface)]">
            <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3.5">
              <h2 className="text-sm font-semibold tracking-wider uppercase">
                Позиции и себестоимость FIFO
              </h2>
              <div className="font-mono-tabular flex flex-wrap gap-3 text-xs">
                {balances.map((b) => (
                  <span key={b.currency} className="border border-[var(--border)] px-2 py-0.5">
                    {formatMoney(b.balance, b.currency)}
                  </span>
                ))}
              </div>
            </div>

            {positions.length === 0 ? (
              <div className="p-6 text-sm text-[var(--ink-muted)]">Позиций пока нет.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-[var(--border)] bg-[var(--surface-elevated)] text-xs text-[var(--ink-muted)] uppercase">
                      <th className="px-4 py-2.5 font-medium">Тикер</th>
                      <th className="px-4 py-2.5 text-right font-medium">Количество</th>
                      <th className="px-4 py-2.5 text-right font-medium">Средняя FIFO</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {positions.map((pos) => (
                      <tr key={pos.assetId}>
                        <td className="px-4 py-2.5">
                          <span className="font-mono-tabular font-semibold">{pos.ticker}</span>
                          <span className="ml-2 text-xs text-[var(--ink-muted)]">{pos.name}</span>
                        </td>
                        <td className="font-mono-tabular px-4 py-2.5 text-right">
                          {formatQty(pos.quantity)}
                        </td>
                        <td className="font-mono-tabular px-4 py-2.5 text-right">
                          {formatMoney(pos.averageBuyPrice, pos.currency, 4)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="border border-[var(--border)] bg-[var(--surface)]">
            <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3.5">
              <h2 className="text-sm font-semibold tracking-wider uppercase">
                Реализованный результат FIFO
              </h2>
              <span className="font-mono-tabular text-xs text-[var(--ink-muted)]">
                {realizedResults.length}
              </span>
            </div>

            {realizedResults.length === 0 ? (
              <div className="p-6 text-sm text-[var(--ink-muted)]">
                Продаж пока не было — зафиксированная прибыль появится после первой продажи.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-[var(--border)] bg-[var(--surface-elevated)] text-xs text-[var(--ink-muted)] uppercase">
                      <th className="px-4 py-2.5 font-medium">Дата</th>
                      <th className="px-4 py-2.5 font-medium">Тикер</th>
                      <th className="px-4 py-2.5 text-right font-medium">Выручка</th>
                      <th className="px-4 py-2.5 text-right font-medium">Себест. FIFO</th>
                      <th className="px-4 py-2.5 text-right font-medium">P&amp;L</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {realizedResults.map((res) => (
                      <tr key={res.transactionId}>
                        <td className="font-mono-tabular px-4 py-2.5 text-xs">
                          {formatDateTimeRu(res.tradeDate)}
                        </td>
                        <td className="font-mono-tabular px-4 py-2.5 font-semibold">
                          {tickerByAssetId.get(res.assetId) ?? '—'}
                        </td>
                        <td className="font-mono-tabular px-4 py-2.5 text-right">
                          {formatMoney(res.netProceeds, res.currency)}
                        </td>
                        <td className="font-mono-tabular px-4 py-2.5 text-right text-[var(--ink-muted)]">
                          {formatMoney(res.fifoCost, res.currency)}
                        </td>
                        <td
                          className={`font-mono-tabular px-4 py-2.5 text-right font-semibold ${
                            res.realizedPnl >= 0 ? 'text-[var(--gain)]' : 'text-[var(--loss)]'
                          }`}
                        >
                          {res.realizedPnl >= 0 ? '+' : ''}
                          {formatNumber(res.realizedPnl, 2)} {res.currency}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* полный журнал операций с исправлением и удалением в истории */}
      <section className="border border-[var(--border)] bg-[var(--surface)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold tracking-wider uppercase">
              Журнал операций и исправление истории
            </h2>
            <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
              При правке или удалении Oracle пересчитывает всю цепочку остатков и FIFO атомарно.
            </p>
          </div>
          <span className="font-mono-tabular text-xs text-[var(--ink-muted)]">
            Записей: {transactions.length}
          </span>
        </div>

        {transactions.length === 0 ? (
          <div className="p-6 text-sm text-[var(--ink-muted)]">Журнал операций пуст.</div>
        ) : (
          <div>
            {transactions.map((tx) => (
              <HistoryRow
                key={tx.transactionId}
                portfolioId={portfolioId}
                tx={tx}
                ticker={tx.assetId ? (tickerByAssetId.get(tx.assetId) ?? null) : null}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
