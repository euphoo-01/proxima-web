'use server';

import { revalidatePath } from 'next/cache';
import { requireActionSession } from '@/app/(workspace)/auth-guard';
import { container } from '@/composition/container';
import type { CashEntryType } from '@/domain/cash/types';
import type { PortfolioValuationSnapshot } from '@/domain/cash/types';
import { DomainError } from '@/domain/errors';

export interface CashActionFeedback {
  error?: string;
  success?: string;
}

export interface SnapshotActionState {
  error?: string;
  snapshot?: PortfolioValuationSnapshot;
}

function parseFiniteNumber(raw: FormDataEntryValue | null): number {
  const normalized = String(raw ?? '').trim().replace(',', '.');
  return normalized ? Number(normalized) : Number.NaN;
}

function revalidatePortfolioMoneyPaths() {
  revalidatePath('/dashboard');
  revalidatePath('/portfolios');
  revalidatePath('/cash');
  revalidatePath('/trades');
}

export async function postCashAction(
  _prev: CashActionFeedback,
  formData: FormData
): Promise<CashActionFeedback> {
  try {
    const session = await requireActionSession();
    const portfolioId = String(formData.get('portfolioId') ?? '');
    const type = (String(formData.get('type') ?? 'Deposit') === 'Withdrawal'
      ? 'Withdrawal'
      : 'Deposit') as CashEntryType;
    const currency = String(formData.get('currency') ?? 'USD');
    const amount = parseFiniteNumber(formData.get('amount'));
    const tradeDateIso = String(formData.get('tradeDateIso') ?? '');

    await container.cashService.postCashEntry(session.token, {
      portfolioId,
      type,
      currency,
      amount,
      tradeDateIso,
    });

    revalidatePortfolioMoneyPaths();
    return {
      success:
        type === 'Deposit'
          ? 'Пополнение зафиксировано в Oracle.'
          : 'Вывод средств проведён с контролем остатка.',
    };
  } catch (error) {
    if (error instanceof DomainError) {
      return { error: error.message };
    }
    return { error: 'Не удалось провести денежную операцию.' };
  }
}

export async function postExchangeAction(
  _prev: CashActionFeedback,
  formData: FormData
): Promise<CashActionFeedback> {
  try {
    const session = await requireActionSession();
    const portfolioId = String(formData.get('portfolioId') ?? '');
    const fromCurrency = String(formData.get('fromCurrency') ?? '');
    const toCurrency = String(formData.get('toCurrency') ?? '');
    const debitAmount = parseFiniteNumber(formData.get('debitAmount'));
    const creditAmount = parseFiniteNumber(formData.get('creditAmount'));
    const feeRaw = String(formData.get('feeAmount') ?? '').trim();
    const feeAmount = feeRaw === '' ? 0 : parseFiniteNumber(feeRaw);
    const tradeDateIso = String(formData.get('tradeDateIso') ?? '');

    await container.cashService.postExchange(session.token, {
      portfolioId,
      fromCurrency,
      toCurrency,
      debitAmount,
      creditAmount,
      feeAmount,
      tradeDateIso,
    });

    revalidatePortfolioMoneyPaths();
    return { success: 'Обмен валют атомарно проведён в журнале.' };
  } catch (error) {
    if (error instanceof DomainError) {
      return { error: error.message };
    }
    return { error: 'Не удалось провести обмен валют.' };
  }
}

export async function evaluateSnapshotAction(
  _prev: SnapshotActionState,
  formData: FormData
): Promise<SnapshotActionState> {
  try {
    const session = await requireActionSession();
    const portfolioId = String(formData.get('portfolioId') ?? '');
    const asOfIso = String(formData.get('asOfIso') ?? '');

    const snapshot = await container.cashService.getValuationSnapshot(
      session.token,
      portfolioId,
      asOfIso
    );
    return { snapshot };
  } catch (error) {
    if (error instanceof DomainError) {
      return { error: error.message };
    }
    return { error: 'Не удалось выполнить оценку портфеля на дату.' };
  }
}
