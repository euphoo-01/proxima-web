'use server';

import { revalidatePath } from 'next/cache';
import { requireActionSession } from '@/app/(workspace)/auth-guard';
import { container } from '@/composition/container';
import { DomainError } from '@/domain/errors';
import type { TradeSide } from '@/domain/trades/types';

export interface TradeActionFeedback {
  error?: string;
  success?: string;
}

function parseFiniteNumber(raw: FormDataEntryValue | null): number {
  const normalized = String(raw ?? '').trim().replace(',', '.');
  return normalized ? Number(normalized) : Number.NaN;
}

function revalidateTradePaths() {
  revalidatePath('/dashboard');
  revalidatePath('/portfolios');
  revalidatePath('/cash');
  revalidatePath('/trades');
}

export async function postTradeAction(
  _prev: TradeActionFeedback,
  formData: FormData
): Promise<TradeActionFeedback> {
  try {
    const session = await requireActionSession();
    const portfolioId = String(formData.get('portfolioId') ?? '');
    const instrumentId = String(formData.get('instrumentId') ?? '');
    const type = (String(formData.get('type') ?? 'Buy') === 'Sell' ? 'Sell' : 'Buy') as TradeSide;
    const tradeDateIso = String(formData.get('tradeDateIso') ?? '');
    const quantity = parseFiniteNumber(formData.get('quantity'));
    const price = parseFiniteNumber(formData.get('price'));
    const feeRaw = String(formData.get('feeAmount') ?? '').trim();
    const feeAmount = feeRaw === '' ? 0 : parseFiniteNumber(feeRaw);

    await container.tradeService.postTradeEntry(session.token, {
      portfolioId,
      instrumentId,
      type,
      tradeDateIso,
      quantity,
      price,
      feeAmount,
    });

    revalidateTradePaths();
    return {
      success:
        type === 'Buy'
          ? 'Покупка проведена, остаток и себестоимость FIFO пересчитаны.'
          : 'Продажа проведена, реализованный результат FIFO обновлён.',
    };
  } catch (error) {
    if (error instanceof DomainError) {
      return { error: error.message };
    }
    return { error: 'Не удалось провести сделку.' };
  }
}

export async function correctHistoryAction(
  _prev: TradeActionFeedback,
  formData: FormData
): Promise<TradeActionFeedback> {
  try {
    const session = await requireActionSession();
    const portfolioId = String(formData.get('portfolioId') ?? '');
    const transactionId = String(formData.get('transactionId') ?? '');
    const tradeDateIso = String(formData.get('tradeDateIso') ?? '');
    const operationOrder = Math.trunc(parseFiniteNumber(formData.get('operationOrder')));
    const kind = String(formData.get('kind') ?? '');
    const isTrade = kind === 'Buy' || kind === 'Sell';

    const quantity = isTrade ? parseFiniteNumber(formData.get('quantity')) : 0;
    const price = isTrade ? parseFiniteNumber(formData.get('price')) : 0;
    const cashAmount = isTrade ? 0 : parseFiniteNumber(formData.get('cashAmount'));
    const feeRaw = String(formData.get('feeAmount') ?? '').trim();
    const feeAmount = feeRaw === '' ? 0 : parseFiniteNumber(feeRaw);

    await container.tradeService.correctHistoryEntry(session.token, {
      portfolioId,
      transactionId,
      tradeDateIso,
      quantity,
      price,
      cashAmount,
      feeAmount,
      operationOrder,
    });

    revalidateTradePaths();
    return { success: 'Операция исправлена, вся история FIFO и остатки пересчитаны.' };
  } catch (error) {
    if (error instanceof DomainError) {
      return { error: error.message };
    }
    return { error: 'Не удалось сохранить исправление операции.' };
  }
}

export async function deleteHistoryAction(
  _prev: TradeActionFeedback,
  formData: FormData
): Promise<TradeActionFeedback> {
  try {
    const session = await requireActionSession();
    const portfolioId = String(formData.get('portfolioId') ?? '');
    const transactionId = String(formData.get('transactionId') ?? '');

    await container.tradeService.deleteHistoryEntry(session.token, portfolioId, transactionId);

    revalidateTradePaths();
    return { success: 'Операция удалена из активного журнала с пересчётом истории.' };
  } catch (error) {
    if (error instanceof DomainError) {
      return { error: error.message };
    }
    return { error: 'Не удалось удалить операцию.' };
  }
}
